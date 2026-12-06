import type { Readable } from "node:stream";
import type { DockerStatus, LogStream } from "@aiodeploy/shared";
import type { App } from "../db/schema.ts";

export type ContainerState = {
  running: boolean;
  restarting: boolean;
  exitCode: number | null;
  startedAt: number | null;
  stoppedAt: number | null;
  restartCount: number;
  error: string | null;
};

export type RawUsage = {
  cpuTotal: number;
  systemTotal: number;
  onlineCpus: number;
  memoryBytes: number;
  memoryLimitBytes: number;
};

export type LogLine = { stream: LogStream; time: number; text: string };

export type StdinHandle = { write: (data: string) => void; close: () => void };

export type DeployOptions = {
  app: App;
  imageRef: string;
  env: Record<string, string>;
  dataDir: string | null;
  log: (line: string) => void;
};

export type BuildOptions = {
  app: App;
  context: Readable;
  tag: string;
  dockerfile: string;
  log: (line: string) => void;
  signal: AbortSignal;
};

export interface RuntimeDriver {
  status(): Promise<DockerStatus>;
  pullImage(image: string, log: (line: string) => void): Promise<string>;
  buildImage(options: BuildOptions): Promise<string>;
  imageExists(ref: string): Promise<boolean>;
  removeImage(ref: string): Promise<boolean>;
  removeAppImages(app: App): Promise<void>;
  deploy(options: DeployOptions): Promise<void>;
  start(app: App): Promise<void>;
  stop(app: App): Promise<void>;
  restart(app: App): Promise<void>;
  remove(app: App): Promise<void>;
  inspect(app: App): Promise<ContainerState | null>;
  inspectAll(apps: App[]): Promise<Map<string, ContainerState>>;
  usage(app: App): Promise<RawUsage | null>;
  logs(
    app: App,
    options: { tail: number; since?: number; follow: boolean; signal: AbortSignal },
    onLine: (line: LogLine) => void,
  ): Promise<void>;
  attach(app: App): Promise<StdinHandle>;
  containerName(app: App): string;
}
