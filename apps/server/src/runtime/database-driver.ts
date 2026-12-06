import type { Readable, Writable } from "node:stream";
import { DockerApiError, type DockerClient, type ExecResult } from "../docker/client.ts";
import { singleFileTar } from "../lib/tar.ts";
import { APP_NETWORK, MANAGED_LABEL } from "./docker-driver.ts";
import type { ContainerState } from "./types.ts";

const DATABASE_LABEL = "dev.aiodeploy.database";
const SECOND_NS = 1_000_000_000;

export type DatabaseHealth = "starting" | "healthy" | "unhealthy" | null;

export type DatabaseState = ContainerState & { health: DatabaseHealth };

export type DatabaseContainerSpec = {
  databaseId: string;
  container: string;
  volume: string;
  image: string;
  env: Record<string, string>;
  command: string[] | null;
  healthcheck: string[];
  internalPort: number;
  hostPort: number;
  dataPath: string;
  memoryMb: number | null;
};

export type StreamedExec = { exitCode: number; stderr: string };

export type UploadFile = { name: string; source: Readable; size: number };

export type VolumeTask = {
  databaseId: string;
  image: string;
  volume: string;
  dataPath: string;
  file: UploadFile;
  script: string;
};

export interface DatabaseDriver {
  create(spec: DatabaseContainerSpec): Promise<void>;
  start(container: string): Promise<void>;
  stop(container: string): Promise<void>;
  restart(container: string): Promise<void>;
  remove(container: string, volume: string | null): Promise<void>;
  inspect(container: string): Promise<DatabaseState | null>;
  exec(container: string, cmd: string[], env?: string[]): Promise<ExecResult>;
  volumeSizes(): Promise<Map<string, number>>;
  execToStream(
    container: string,
    cmd: string[],
    env: string[],
    output: Writable,
  ): Promise<StreamedExec>;
  upload(container: string, directory: string, file: UploadFile): Promise<void>;
  runVolumeTask(task: VolumeTask): Promise<StreamedExec>;
}

function parseDockerTime(value: string | undefined): number | null {
  if (!value || value.startsWith("0001-")) {
    return null;
  }
  const time = Date.parse(value);
  return Number.isNaN(time) ? null : time;
}

function healthOf(status: string | undefined): DatabaseHealth {
  if (status === "starting" || status === "healthy" || status === "unhealthy") {
    return status;
  }
  return null;
}

function ignoreStatus(error: unknown, ...codes: number[]) {
  if (!(error instanceof DockerApiError && codes.includes(error.statusCode))) {
    throw error;
  }
}

export function createDockerDatabaseDriver(client: DockerClient): DatabaseDriver {
  const labels = (databaseId: string) => ({
    [DATABASE_LABEL]: databaseId,
    [MANAGED_LABEL]: "true",
  });

  return {
    async create(spec) {
      await client.ensureNetwork(APP_NETWORK, { [MANAGED_LABEL]: "true" });
      await client.createVolume(spec.volume, labels(spec.databaseId));
      try {
        await client.removeContainer(spec.container);
      } catch (error) {
        ignoreStatus(error, 404);
      }
      const portKey = `${spec.internalPort}/tcp`;
      await client.createContainer(spec.container, {
        Image: spec.image,
        Env: Object.entries(spec.env).map(([key, value]) => `${key}=${value}`),
        ...(spec.command ? { Cmd: spec.command } : {}),
        Labels: labels(spec.databaseId),
        ExposedPorts: { [portKey]: {} },
        Healthcheck: {
          Test: spec.healthcheck,
          Interval: 5 * SECOND_NS,
          Timeout: 5 * SECOND_NS,
          Retries: 5,
          StartPeriod: 120 * SECOND_NS,
        },
        HostConfig: {
          NetworkMode: APP_NETWORK,
          Binds: [`${spec.volume}:${spec.dataPath}`],
          PortBindings: {
            [portKey]: [{ HostIp: "127.0.0.1", HostPort: String(spec.hostPort) }],
          },
          RestartPolicy: { Name: "unless-stopped" },
          ...(spec.memoryMb ? { Memory: spec.memoryMb * 1024 * 1024 } : {}),
          LogConfig: { Type: "json-file", Config: { "max-size": "10m", "max-file": "3" } },
        },
      });
      await client.startContainer(spec.container);
    },

    async start(container) {
      await client.startContainer(container);
    },

    async stop(container) {
      try {
        await client.stopContainer(container, 30);
      } catch (error) {
        ignoreStatus(error, 304, 404);
      }
    },

    async restart(container) {
      await client.restartContainer(container, 30);
    },

    async remove(container, volume) {
      try {
        await client.removeContainer(container);
      } catch (error) {
        ignoreStatus(error, 404);
      }
      if (volume) {
        await client.removeVolume(volume);
      }
    },

    async inspect(container) {
      const inspect = await client.inspectContainer(container);
      if (!inspect) {
        return null;
      }
      const state = inspect.State;
      return {
        running: state.Running,
        restarting: state.Restarting,
        exitCode: state.Running ? null : state.ExitCode,
        startedAt: parseDockerTime(state.StartedAt),
        stoppedAt: state.Running ? null : parseDockerTime(state.FinishedAt),
        restartCount: inspect.RestartCount,
        error: state.Error || (state.OOMKilled ? "Killed: out of memory" : null),
        health: healthOf(state.Health?.Status),
      };
    },

    exec(container, cmd, env) {
      return client.exec(container, cmd, { env });
    },

    volumeSizes() {
      return client.volumeSizes();
    },

    execToStream(container, cmd, env, output) {
      return client.execToStream(container, cmd, output, { env });
    },

    upload(container, directory, file) {
      return client.putArchive(
        container,
        directory,
        singleFileTar(file.name, file.source, file.size),
      );
    },

    async runVolumeTask(task) {
      const name = `aio-db-task-${task.databaseId.slice(0, 8)}-${Date.now().toString(36)}`;
      await client.createContainer(name, {
        Image: task.image,
        Entrypoint: ["sh", "-c"],
        Cmd: [task.script],
        User: "0:0",
        Labels: labels(task.databaseId),
        HostConfig: {
          NetworkMode: "none",
          Binds: [`${task.volume}:${task.dataPath}`],
        },
      });
      try {
        await client.putArchive(
          name,
          task.dataPath,
          singleFileTar(task.file.name, task.file.source, task.file.size),
        );
        await client.startContainer(name);
        const exitCode = await client.waitContainer(name);
        const stderr = exitCode === 0 ? "" : await client.containerLogs(name);
        return { exitCode, stderr };
      } finally {
        await client.removeContainer(name).catch(() => undefined);
      }
    },
  };
}
