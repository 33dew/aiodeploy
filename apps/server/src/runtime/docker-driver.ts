import { type DockerStatus, splitCommand } from "@aiodeploy/shared";
import type { App } from "../db/schema.ts";
import { DockerApiError, type DockerClient } from "../docker/client.ts";
import { DockerStreamDemuxer, LineSplitter, parseTimestampedLine } from "../docker/demux.ts";
import type {
  BuildOptions,
  ContainerState,
  DeployOptions,
  RawUsage,
  RuntimeDriver,
} from "./types.ts";

const APP_LABEL = "dev.aiodeploy.app";
export const MANAGED_LABEL = "dev.aiodeploy.managed";
export const APP_NETWORK = "aiodeploy";

function parseDockerTime(value: string | undefined): number | null {
  if (!value || value.startsWith("0001-")) {
    return null;
  }
  const time = Date.parse(value);
  return Number.isNaN(time) ? null : time;
}

export function createDockerDriver(client: DockerClient): RuntimeDriver {
  const containerName = (app: App) => `aio-${app.name}`;

  async function removeIfExists(app: App) {
    try {
      await client.removeContainer(containerName(app));
    } catch (error) {
      if (!(error instanceof DockerApiError && error.statusCode === 404)) {
        throw error;
      }
    }
  }

  function containerSpec(
    app: App,
    imageRef: string,
    env: Record<string, string>,
    dataDir: string | null,
  ) {
    const environment = { ...env };
    if (app.internalPort) {
      environment.PORT = String(app.internalPort);
    }
    const portKey = app.internalPort ? `${app.internalPort}/tcp` : null;
    return {
      Image: imageRef,
      ...(app.command ? { Cmd: splitCommand(app.command) } : {}),
      Env: Object.entries(environment).map(([key, value]) => `${key}=${value}`),
      Labels: { [APP_LABEL]: app.id, [MANAGED_LABEL]: "true" },
      OpenStdin: true,
      StdinOnce: false,
      AttachStdin: false,
      Tty: false,
      ...(portKey ? { ExposedPorts: { [portKey]: {} } } : {}),
      HostConfig: {
        Init: true,
        NetworkMode: APP_NETWORK,
        ...(dataDir ? { Binds: [`${dataDir}:/data`] } : {}),
        RestartPolicy: app.autoRestart
          ? { Name: "on-failure", MaximumRetryCount: 5 }
          : { Name: "no" },
        ...(portKey && app.hostPort
          ? {
              PortBindings: {
                [portKey]: [{ HostIp: "127.0.0.1", HostPort: String(app.hostPort) }],
              },
            }
          : {}),
        ...(app.memoryMb ? { Memory: app.memoryMb * 1024 * 1024 } : {}),
        ...(app.cpus ? { NanoCpus: Math.round(app.cpus * 1e9) } : {}),
        LogConfig: { Type: "json-file", Config: { "max-size": "10m", "max-file": "3" } },
      },
    };
  }

  function toState(
    inspect: NonNullable<Awaited<ReturnType<DockerClient["inspectContainer"]>>>,
  ): ContainerState {
    const state = inspect.State;
    return {
      running: state.Running,
      restarting: state.Restarting,
      exitCode: state.Running ? null : state.ExitCode,
      startedAt: parseDockerTime(state.StartedAt),
      stoppedAt: state.Running ? null : parseDockerTime(state.FinishedAt),
      restartCount: inspect.RestartCount,
      error: state.Error || (state.OOMKilled ? "Killed: out of memory" : null),
    };
  }

  return {
    containerName,

    async status(): Promise<DockerStatus> {
      try {
        const version = await client.version();
        return { available: true, version: version.Version, error: null };
      } catch (error) {
        return {
          available: false,
          version: null,
          error: error instanceof Error ? error.message : "Docker is not reachable",
        };
      }
    },

    async pullImage(image, log) {
      log(`Pulling image ${image}`);
      const seen = new Map<string, string>();
      await client.pullImage(image, (event) => {
        if (!event.status) {
          return;
        }
        if (event.id) {
          const key = event.id;
          const status = event.status.split(" ")[0] ?? event.status;
          if (seen.get(key) === status || status === "Downloading" || status === "Extracting") {
            return;
          }
          seen.set(key, status);
          log(`  ${event.id}: ${event.status}`);
        } else {
          log(`  ${event.status}`);
        }
      });
      const inspect = await client.inspectImage(image);
      if (!inspect) {
        throw new DockerApiError(404, `Image ${image} not found after pull`);
      }
      return inspect.Id;
    },

    async buildImage({ app, context, tag, dockerfile, log, signal }: BuildOptions) {
      let pending = "";
      const imageId = await client.buildImage(
        context,
        { tag, dockerfile, labels: { [APP_LABEL]: app.id, [MANAGED_LABEL]: "true" }, signal },
        (event) => {
          const text = event.stream ?? (event.status ? `${event.status}\n` : "");
          if (!text) {
            return;
          }
          pending += text;
          const lines = pending.split("\n");
          pending = lines.pop() ?? "";
          for (const line of lines) {
            const trimmed = line.replace(/\s+$/, "");
            if (
              trimmed &&
              !trimmed.startsWith(" ---> ") &&
              !/^Removing intermediate/.test(trimmed)
            ) {
              log(`  ${trimmed}`);
            }
          }
        },
      );
      if (pending.trim()) {
        log(`  ${pending.trim()}`);
      }
      const inspect = await client.inspectImage(imageId ?? tag);
      if (!inspect) {
        throw new DockerApiError(500, "Build finished but the image was not found");
      }
      return inspect.Id;
    },

    async imageExists(ref) {
      return (await client.inspectImage(ref)) !== null;
    },

    async removeImage(ref) {
      try {
        await client.removeImage(ref);
        return true;
      } catch (error) {
        if (
          error instanceof DockerApiError &&
          (error.statusCode === 404 || error.statusCode === 409)
        ) {
          return error.statusCode === 404;
        }
        throw error;
      }
    },

    async removeAppImages(app) {
      const images = await client.listImages([`${APP_LABEL}=${app.id}`]);
      for (const image of images) {
        try {
          await client.removeImage(image.Id, true);
        } catch (error) {
          if (
            !(
              error instanceof DockerApiError &&
              (error.statusCode === 404 || error.statusCode === 409)
            )
          ) {
            throw error;
          }
        }
      }
    },

    async deploy({ app, imageRef, env, dataDir, log }: DeployOptions) {
      log(`Replacing container ${containerName(app)}`);
      await client.ensureNetwork(APP_NETWORK, { [MANAGED_LABEL]: "true" });
      await removeIfExists(app);
      await client.createContainer(containerName(app), containerSpec(app, imageRef, env, dataDir));
      if (app.desiredState === "running") {
        await client.startContainer(containerName(app));
        log(
          app.hostPort && app.internalPort
            ? `Started, mapping 127.0.0.1:${app.hostPort} → ${app.internalPort}`
            : "Started",
        );
      } else {
        log("Container created; app is stopped, not starting");
      }
    },

    async start(app) {
      await client.startContainer(containerName(app));
    },

    async stop(app) {
      try {
        await client.stopContainer(containerName(app));
      } catch (error) {
        if (
          !(
            error instanceof DockerApiError &&
            (error.statusCode === 304 || error.statusCode === 404)
          )
        ) {
          throw error;
        }
      }
    },

    async restart(app) {
      await client.restartContainer(containerName(app));
    },

    async remove(app) {
      await removeIfExists(app);
    },

    async inspect(app) {
      const inspect = await client.inspectContainer(containerName(app));
      return inspect ? toState(inspect) : null;
    },

    async inspectAll(apps) {
      const result = new Map<string, ContainerState>();
      const summaries = await client.listContainers([`${MANAGED_LABEL}=true`]);
      const byId = new Map(summaries.map((summary) => [summary.Labels[APP_LABEL], summary]));
      await Promise.all(
        apps.map(async (app) => {
          const summary = byId.get(app.id);
          if (!summary) {
            return;
          }
          const inspect = await client.inspectContainer(summary.Id);
          if (inspect) {
            result.set(app.id, toState(inspect));
          }
        }),
      );
      return result;
    },

    async usage(app): Promise<RawUsage | null> {
      try {
        const stats = await client.statsOnce(containerName(app));
        const cpu = stats.cpu_stats;
        const memory = stats.memory_stats;
        if (!cpu?.cpu_usage?.total_usage || !memory?.usage) {
          return null;
        }
        const cache = memory.stats?.inactive_file ?? memory.stats?.total_inactive_file ?? 0;
        return {
          cpuTotal: cpu.cpu_usage.total_usage,
          systemTotal: cpu.system_cpu_usage ?? 0,
          onlineCpus: cpu.online_cpus ?? 1,
          memoryBytes: Math.max(0, memory.usage - cache),
          memoryLimitBytes: memory.limit ?? 0,
        };
      } catch {
        return null;
      }
    },

    async logs(app, options, onLine) {
      const response = await client.logs(containerName(app), {
        follow: options.follow,
        tail: options.tail,
        since: options.since,
        signal: options.signal,
      });
      const demuxer = new DockerStreamDemuxer();
      const splitters = { stdout: new LineSplitter(), stderr: new LineSplitter() };
      const emit = (stream: "stdout" | "stderr", raw: string) => {
        const { time, text } = parseTimestampedLine(raw);
        onLine({ stream, time, text });
      };
      try {
        for await (const chunk of response) {
          for (const frame of demuxer.push(chunk as Buffer)) {
            for (const line of splitters[frame.stream].push(frame.data.toString("utf8"))) {
              emit(frame.stream, line);
            }
          }
        }
      } catch (error) {
        if (!options.signal.aborted) {
          throw error;
        }
      }
      for (const stream of ["stdout", "stderr"] as const) {
        for (const line of splitters[stream].flush()) {
          emit(stream, line);
        }
      }
    },

    async attach(app) {
      const socket = await client.attachStdin(containerName(app));
      socket.on("error", () => socket.destroy());
      return {
        write: (data) => {
          socket.write(data);
        },
        close: () => socket.destroy(),
      };
    },
  };
}
