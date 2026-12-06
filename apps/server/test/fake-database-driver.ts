import type { Readable } from "node:stream";
import type { ExecResult } from "../src/docker/client.ts";
import type {
  DatabaseContainerSpec,
  DatabaseDriver,
  DatabaseState,
  StreamedExec,
  VolumeTask,
} from "../src/runtime/database-driver.ts";

export type FakeDatabaseDriver = DatabaseDriver & {
  calls: string[];
  specs: Map<string, DatabaseContainerSpec>;
  containers: Map<string, DatabaseState>;
  volumes: Set<string>;
  execs: { container: string; cmd: string[]; env: string[] }[];
  nextExec: ExecResult | null;
  failNextCreate: string | null;
  dumpOutput: Buffer;
  dumpResult: StreamedExec;
  restoreResult: StreamedExec;
  dumpGate: Promise<void> | null;
  streamed: { container: string; cmd: string[]; env: string[] }[];
  uploads: { container: string; directory: string; name: string; content: Buffer }[];
  volumeTasks: (Omit<VolumeTask, "file"> & { fileName: string; content: Buffer })[];
  createGate: Promise<void> | null;
};

export function createFakeDatabaseDriver(): FakeDatabaseDriver {
  const healthy = (): DatabaseState => ({
    running: true,
    restarting: false,
    exitCode: null,
    startedAt: Date.now(),
    stoppedAt: null,
    restartCount: 0,
    error: null,
    health: "healthy",
  });

  const driver: FakeDatabaseDriver = {
    calls: [],
    specs: new Map(),
    containers: new Map(),
    volumes: new Set(),
    execs: [],
    nextExec: null,
    failNextCreate: null,
    createGate: null,
    dumpOutput: Buffer.from("dump-bytes"),
    dumpResult: { exitCode: 0, stderr: "" },
    restoreResult: { exitCode: 0, stderr: "" },
    dumpGate: null,
    streamed: [],
    uploads: [],
    volumeTasks: [],

    async create(spec) {
      driver.calls.push(`create:${spec.container}`);
      await driver.createGate;
      if (driver.failNextCreate) {
        const message = driver.failNextCreate;
        driver.failNextCreate = null;
        throw new Error(message);
      }
      driver.specs.set(spec.container, spec);
      driver.volumes.add(spec.volume);
      driver.containers.set(spec.container, healthy());
    },
    async start(container) {
      driver.calls.push(`start:${container}`);
      driver.containers.set(container, healthy());
    },
    async stop(container) {
      driver.calls.push(`stop:${container}`);
      const state = driver.containers.get(container);
      if (state) {
        driver.containers.set(container, {
          ...state,
          running: false,
          exitCode: 0,
          stoppedAt: Date.now(),
          health: null,
        });
      }
    },
    async restart(container) {
      driver.calls.push(`restart:${container}`);
      driver.containers.set(container, healthy());
    },
    async remove(container, volume) {
      driver.calls.push(`remove:${container}`);
      driver.containers.delete(container);
      driver.specs.delete(container);
      if (volume) {
        driver.volumes.delete(volume);
      }
    },
    async inspect(container) {
      return driver.containers.get(container) ?? null;
    },
    async exec(container, cmd, env = []) {
      driver.execs.push({ container, cmd, env });
      const result = driver.nextExec ?? { exitCode: 0, stdout: "", stderr: "" };
      driver.nextExec = null;
      return result;
    },
    async execToStream(container, cmd, env, output) {
      driver.streamed.push({ container, cmd, env });
      const isRestore = cmd.some((part) => part.includes("/tmp/aio-restore"));
      if (isRestore) {
        return driver.restoreResult;
      }
      await driver.dumpGate;
      output.write(driver.dumpOutput);
      return driver.dumpResult;
    },
    async upload(container, directory, file) {
      driver.uploads.push({
        container,
        directory,
        name: file.name,
        content: await read(file.source),
      });
    },
    async runVolumeTask(task) {
      const { file, ...rest } = task;
      driver.volumeTasks.push({ ...rest, fileName: file.name, content: await read(file.source) });
      return driver.restoreResult;
    },
    async volumeSizes() {
      return new Map([...driver.volumes].map((volume) => [volume, 1024 * 1024] as const));
    },
  };
  return driver;
}

async function read(source: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of source) {
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}
