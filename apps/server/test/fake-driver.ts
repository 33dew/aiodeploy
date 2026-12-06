import type { Readable } from "node:stream";
import type { DockerStatus } from "@aiodeploy/shared";
import type { App } from "../src/db/schema.ts";
import type { ContainerState, DeployOptions, RuntimeDriver } from "../src/runtime/types.ts";

export type FakeBuild = { tag: string; dockerfile: string; files: Map<string, string> };

export type FakeDriver = RuntimeDriver & {
  calls: string[];
  builds: FakeBuild[];
  images: Set<string>;
  deployedImages: Map<string, string>;
  failNextBuild: string | null;
  containers: Map<string, ContainerState>;
  deployedEnv: Map<string, Record<string, string>>;
  available: boolean;
  failNextDeploy: string | null;
  deployGate: Promise<void> | null;
  crash: (appId: string, exitCode: number) => void;
};

export function createFakeDriver(): FakeDriver {
  const containers = new Map<string, ContainerState>();
  const deployedEnv = new Map<string, Record<string, string>>();
  const calls: string[] = [];
  const builds: FakeBuild[] = [];
  const images = new Set<string>();
  const deployedImages = new Map<string, string>();
  let counter = 0;

  const running = (): ContainerState => ({
    running: true,
    restarting: false,
    exitCode: null,
    startedAt: Date.now(),
    stoppedAt: null,
    restartCount: 0,
    error: null,
  });

  const driver: FakeDriver = {
    calls,
    builds,
    images,
    deployedImages,
    failNextBuild: null,
    containers,
    deployedEnv,
    available: true,
    failNextDeploy: null,
    deployGate: null,
    crash(appId, exitCode) {
      const state = containers.get(appId);
      if (state) {
        containers.set(appId, { ...state, running: false, exitCode, stoppedAt: Date.now() });
      }
    },
    containerName: (app: App) => `aio-${app.name}`,
    async status(): Promise<DockerStatus> {
      return driver.available
        ? { available: true, version: "fake", error: null }
        : { available: false, version: null, error: "fake docker down" };
    },
    async pullImage(image, log) {
      calls.push(`pull:${image}`);
      log(`Pulling image ${image}`);
      await driver.deployGate;
      counter += 1;
      const id = `sha256:pulled-${counter}`;
      images.add(id);
      return id;
    },
    async buildImage({ tag, dockerfile, context, log }) {
      calls.push(`build:${tag}`);
      const files = await readTar(context);
      builds.push({ tag, dockerfile, files });
      log(`Step 1/1 : FROM fake`);
      await driver.deployGate;
      if (driver.failNextBuild) {
        const message = driver.failNextBuild;
        driver.failNextBuild = null;
        throw new Error(message);
      }
      counter += 1;
      const id = `sha256:built-${counter}`;
      images.add(id);
      images.add(tag);
      return id;
    },
    async imageExists(ref) {
      return images.has(ref);
    },
    async removeImage(ref) {
      calls.push(`rmi:${ref}`);
      return images.delete(ref);
    },
    async removeAppImages(app) {
      calls.push(`rmi-all:${app.name}`);
    },
    async deploy({ app, imageRef, env }: DeployOptions) {
      calls.push(`deploy:${app.name}`);
      await driver.deployGate;
      if (driver.failNextDeploy) {
        const message = driver.failNextDeploy;
        driver.failNextDeploy = null;
        throw new Error(message);
      }
      deployedEnv.set(app.id, env);
      deployedImages.set(app.id, imageRef);
      containers.set(
        app.id,
        app.desiredState === "running"
          ? running()
          : { ...running(), running: false, exitCode: 0, stoppedAt: Date.now() },
      );
    },
    async start(app) {
      calls.push(`start:${app.name}`);
      containers.set(app.id, running());
    },
    async stop(app) {
      calls.push(`stop:${app.name}`);
      const state = containers.get(app.id);
      if (state) {
        containers.set(app.id, { ...state, running: false, exitCode: 0, stoppedAt: Date.now() });
      }
    },
    async restart(app) {
      calls.push(`restart:${app.name}`);
      containers.set(app.id, running());
    },
    async remove(app) {
      calls.push(`remove:${app.name}`);
      containers.delete(app.id);
    },
    async inspect(app) {
      return containers.get(app.id) ?? null;
    },
    async inspectAll(apps) {
      return new Map(
        apps.flatMap((app) => {
          const state = containers.get(app.id);
          return state ? [[app.id, state] as const] : [];
        }),
      );
    },
    async usage(app) {
      return containers.get(app.id)?.running
        ? {
            cpuTotal: Date.now() * 1000,
            systemTotal: Date.now() * 100_000,
            onlineCpus: 2,
            memoryBytes: 64 * 1024 * 1024,
            memoryLimitBytes: 512 * 1024 * 1024,
          }
        : null;
    },
    async logs() {
      return;
    },
    async attach() {
      return { write: () => undefined, close: () => undefined };
    },
  };
  return driver;
}

export async function readTar(stream: Readable): Promise<Map<string, string>> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(chunk as Buffer);
  }
  const buffer = Buffer.concat(chunks);
  const files = new Map<string, string>();
  let offset = 0;
  let paxPath: string | null = null;
  while (offset + 512 <= buffer.length) {
    const header = buffer.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) {
      break;
    }
    const name = header.toString("utf8", 0, 100).replace(/\0.*$/s, "");
    const size = Number.parseInt(header.toString("utf8", 124, 136).replace(/\0.*$/s, "").trim(), 8);
    const type = String.fromCharCode(header[156] ?? 48);
    const body = buffer.subarray(offset + 512, offset + 512 + size);
    if (type === "x") {
      paxPath = body.toString("utf8").match(/\d+ path=(.*)\n/)?.[1] ?? null;
    } else {
      const path = paxPath ?? name;
      paxPath = null;
      if (type === "0") {
        files.set(path, body.toString("utf8"));
      } else if (type === "5") {
        files.set(path, "<dir>");
      } else if (type === "2") {
        files.set(path, `<link:${header.toString("utf8", 157, 257).replace(/\0.*$/s, "")}>`);
      }
    }
    offset += 512 + Math.ceil(size / 512) * 512;
  }
  return files;
}
