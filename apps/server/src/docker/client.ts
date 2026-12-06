import { once } from "node:events";
import http from "node:http";
import type { Duplex, Readable, Writable } from "node:stream";
import { DockerStreamDemuxer } from "./demux.ts";

export class DockerApiError extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = "DockerApiError";
  }
}

type Query = Record<string, string | number | boolean | undefined>;

type RequestOptions = {
  query?: Query;
  body?: unknown;
  signal?: AbortSignal;
  timeoutMs?: number;
};

export type ContainerSummary = {
  Id: string;
  Names: string[];
  State: string;
  Labels: Record<string, string>;
};

export type ContainerInspect = {
  Id: string;
  Name: string;
  RestartCount: number;
  State: {
    Status: string;
    Running: boolean;
    Restarting: boolean;
    ExitCode: number;
    StartedAt: string;
    FinishedAt: string;
    Error: string;
    OOMKilled: boolean;
    Health?: { Status: string };
  };
};

export type ExecResult = { exitCode: number; stdout: string; stderr: string };

export type ContainerStats = {
  cpu_stats?: {
    cpu_usage?: { total_usage?: number };
    system_cpu_usage?: number;
    online_cpus?: number;
  };
  memory_stats?: {
    usage?: number;
    limit?: number;
    stats?: Record<string, number>;
  };
};

export type PullProgress = { status?: string; id?: string; error?: string };

export type BuildEvent = {
  stream?: string;
  status?: string;
  error?: string;
  errorDetail?: { message?: string };
  aux?: { ID?: string };
};

export type ImageSummary = {
  Id: string;
  RepoTags: string[] | null;
  Labels: Record<string, string> | null;
};

function buildPath(path: string, query?: Query): string {
  if (!query) {
    return path;
  }
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) {
      params.set(key, String(value));
    }
  }
  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}

export class DockerClient {
  private readonly agent = new http.Agent({ keepAlive: false });

  constructor(private readonly socketPath: string) {}

  private open(method: string, path: string, options: RequestOptions = {}) {
    return new Promise<http.IncomingMessage>((resolve, reject) => {
      const payload = options.body === undefined ? undefined : JSON.stringify(options.body);
      const request = http.request({
        agent: this.agent,
        socketPath: this.socketPath,
        method,
        path: buildPath(path, options.query),
        signal: options.signal,
        timeout: options.timeoutMs,
        headers: payload
          ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) }
          : undefined,
      });
      request.on("response", resolve);
      request.on("error", reject);
      if (options.timeoutMs) {
        request.on("timeout", () => request.destroy(new Error("Docker request timed out")));
      }
      request.end(payload);
    });
  }

  private async readBody(response: http.IncomingMessage): Promise<string> {
    const chunks: Buffer[] = [];
    for await (const chunk of response) {
      chunks.push(chunk as Buffer);
    }
    return Buffer.concat(chunks).toString("utf8");
  }

  private async fail(response: http.IncomingMessage): Promise<never> {
    const body = await this.readBody(response);
    let message = body.trim() || `Docker API error ${response.statusCode}`;
    try {
      const parsed = JSON.parse(body) as { message?: string };
      if (parsed.message) {
        message = parsed.message;
      }
    } catch {
      message = body.trim() || message;
    }
    throw new DockerApiError(response.statusCode ?? 500, message);
  }

  async request<T>(method: string, path: string, options: RequestOptions = {}): Promise<T> {
    const response = await this.open(method, path, { timeoutMs: 30_000, ...options });
    if ((response.statusCode ?? 500) >= 400) {
      return this.fail(response);
    }
    const body = await this.readBody(response);
    return (body ? JSON.parse(body) : undefined) as T;
  }

  async stream(method: string, path: string, options: RequestOptions = {}) {
    const response = await this.open(method, path, options);
    if ((response.statusCode ?? 500) >= 400) {
      return this.fail(response);
    }
    return response;
  }

  version() {
    return this.request<{ Version: string; ApiVersion: string }>("GET", "/version", {
      timeoutMs: 3000,
    });
  }

  private async readJsonLines<T extends { error?: string; errorDetail?: { message?: string } }>(
    response: http.IncomingMessage,
    onEvent: (event: T) => void,
  ): Promise<void> {
    let pending = "";
    const handle = (line: string) => {
      if (!line.trim()) {
        return;
      }
      const event = JSON.parse(line) as T;
      if (event.error) {
        throw new DockerApiError(500, event.errorDetail?.message ?? event.error);
      }
      onEvent(event);
    };
    for await (const chunk of response) {
      pending += (chunk as Buffer).toString("utf8");
      const lines = pending.split("\n");
      pending = lines.pop() ?? "";
      for (const line of lines) {
        handle(line);
      }
    }
    handle(pending);
  }

  async pullImage(image: string, onProgress: (event: PullProgress) => void): Promise<void> {
    const response = await this.stream("POST", "/images/create", {
      query: { fromImage: image },
    });
    await this.readJsonLines<PullProgress & { errorDetail?: { message?: string } }>(
      response,
      onProgress,
    );
  }

  buildImage(
    context: Readable,
    options: {
      tag: string;
      dockerfile: string;
      labels: Record<string, string>;
      signal?: AbortSignal;
    },
    onEvent: (event: BuildEvent) => void,
  ): Promise<string | null> {
    return new Promise((resolve, reject) => {
      let imageId: string | null = null;
      const request = http.request({
        agent: this.agent,
        socketPath: this.socketPath,
        method: "POST",
        path: buildPath("/build", {
          t: options.tag,
          dockerfile: options.dockerfile,
          labels: JSON.stringify(options.labels),
          rm: true,
          forcerm: true,
          version: "1",
        }),
        signal: options.signal,
        headers: { "Content-Type": "application/x-tar" },
      });
      request.on("error", reject);
      request.on("response", (response) => {
        if ((response.statusCode ?? 500) >= 400) {
          this.fail(response).catch(reject);
          return;
        }
        this.readJsonLines<BuildEvent>(response, (event) => {
          if (event.aux?.ID) {
            imageId = event.aux.ID;
          }
          onEvent(event);
        }).then(() => resolve(imageId), reject);
      });
      context.on("error", (error) => request.destroy(error));
      context.pipe(request);
    });
  }

  async inspectImage(ref: string): Promise<{ Id: string } | null> {
    try {
      return await this.request<{ Id: string }>("GET", `/images/${encodeURIComponent(ref)}/json`);
    } catch (error) {
      if (error instanceof DockerApiError && error.statusCode === 404) {
        return null;
      }
      throw error;
    }
  }

  async removeImage(ref: string, force = false): Promise<void> {
    await this.request("DELETE", `/images/${encodeURIComponent(ref)}`, { query: { force } });
  }

  listImages(labels: string[]): Promise<ImageSummary[]> {
    return this.request<ImageSummary[]>("GET", "/images/json", {
      query: { filters: JSON.stringify({ label: labels }) },
    });
  }

  async createContainer(name: string, spec: Record<string, unknown>): Promise<string> {
    const result = await this.request<{ Id: string }>("POST", "/containers/create", {
      query: { name },
      body: spec,
    });
    return result.Id;
  }

  async startContainer(id: string): Promise<void> {
    await this.request("POST", `/containers/${encodeURIComponent(id)}/start`);
  }

  async stopContainer(id: string, timeoutSeconds = 10): Promise<void> {
    await this.request("POST", `/containers/${encodeURIComponent(id)}/stop`, {
      query: { t: timeoutSeconds },
      timeoutMs: (timeoutSeconds + 15) * 1000,
    });
  }

  async restartContainer(id: string, timeoutSeconds = 10): Promise<void> {
    await this.request("POST", `/containers/${encodeURIComponent(id)}/restart`, {
      query: { t: timeoutSeconds },
      timeoutMs: (timeoutSeconds + 15) * 1000,
    });
  }

  async removeContainer(id: string): Promise<void> {
    await this.request("DELETE", `/containers/${encodeURIComponent(id)}`, {
      query: { force: true, v: true },
    });
  }

  async inspectContainer(id: string): Promise<ContainerInspect | null> {
    try {
      return await this.request<ContainerInspect>(
        "GET",
        `/containers/${encodeURIComponent(id)}/json`,
      );
    } catch (error) {
      if (error instanceof DockerApiError && error.statusCode === 404) {
        return null;
      }
      throw error;
    }
  }

  listContainers(labels: string[]): Promise<ContainerSummary[]> {
    return this.request<ContainerSummary[]>("GET", "/containers/json", {
      query: { all: true, filters: JSON.stringify({ label: labels }) },
    });
  }

  statsOnce(id: string): Promise<ContainerStats> {
    return this.request<ContainerStats>("GET", `/containers/${encodeURIComponent(id)}/stats`, {
      query: { stream: false, "one-shot": true },
      timeoutMs: 10_000,
    });
  }

  logs(
    id: string,
    options: { follow: boolean; tail?: number; since?: number; signal?: AbortSignal },
  ) {
    return this.stream("GET", `/containers/${encodeURIComponent(id)}/logs`, {
      query: {
        follow: options.follow,
        stdout: true,
        stderr: true,
        timestamps: true,
        tail: options.tail ?? "all",
        since: options.since,
      } as Query,
      signal: options.signal,
    });
  }

  async ensureNetwork(name: string, labels: Record<string, string>): Promise<void> {
    try {
      await this.request("GET", `/networks/${encodeURIComponent(name)}`);
      return;
    } catch (error) {
      if (!(error instanceof DockerApiError && error.statusCode === 404)) {
        throw error;
      }
    }
    try {
      await this.request("POST", "/networks/create", {
        body: { Name: name, Driver: "bridge", Labels: labels },
      });
    } catch (error) {
      if (!(error instanceof DockerApiError && error.statusCode === 409)) {
        throw error;
      }
    }
  }

  async createVolume(name: string, labels: Record<string, string>): Promise<void> {
    await this.request("POST", "/volumes/create", { body: { Name: name, Labels: labels } });
  }

  async removeVolume(name: string): Promise<void> {
    try {
      await this.request("DELETE", `/volumes/${encodeURIComponent(name)}`, {
        query: { force: true },
      });
    } catch (error) {
      if (!(error instanceof DockerApiError && error.statusCode === 404)) {
        throw error;
      }
    }
  }

  async volumeSizes(): Promise<Map<string, number>> {
    const result = await this.request<{
      Volumes?: { Name: string; UsageData?: { Size?: number } }[] | null;
    }>("GET", "/system/df", { query: { type: "volume" }, timeoutMs: 20_000 });
    const sizes = new Map<string, number>();
    for (const volume of result.Volumes ?? []) {
      const size = volume.UsageData?.Size;
      if (typeof size === "number" && size >= 0) {
        sizes.set(volume.Name, size);
      }
    }
    return sizes;
  }

  async exec(
    id: string,
    cmd: string[],
    options: { env?: string[]; timeoutMs?: number } = {},
  ): Promise<ExecResult> {
    const created = await this.request<{ Id: string }>(
      "POST",
      `/containers/${encodeURIComponent(id)}/exec`,
      {
        body: {
          AttachStdout: true,
          AttachStderr: true,
          Cmd: cmd,
          ...(options.env ? { Env: options.env } : {}),
        },
      },
    );
    const response = await this.stream("POST", `/exec/${created.Id}/start`, {
      body: { Detach: false, Tty: false },
      timeoutMs: options.timeoutMs ?? 60_000,
    });
    const demuxer = new DockerStreamDemuxer();
    const output = { stdout: [] as Buffer[], stderr: [] as Buffer[] };
    for await (const chunk of response) {
      for (const frame of demuxer.push(chunk as Buffer)) {
        output[frame.stream].push(frame.data);
      }
    }
    const inspect = await this.request<{ ExitCode: number | null }>(
      "GET",
      `/exec/${created.Id}/json`,
    );
    return {
      exitCode: inspect.ExitCode ?? -1,
      stdout: Buffer.concat(output.stdout).toString("utf8"),
      stderr: Buffer.concat(output.stderr).toString("utf8"),
    };
  }

  async execToStream(
    id: string,
    cmd: string[],
    output: Writable,
    options: { env?: string[] } = {},
  ): Promise<{ exitCode: number; stderr: string }> {
    const created = await this.request<{ Id: string }>(
      "POST",
      `/containers/${encodeURIComponent(id)}/exec`,
      {
        body: {
          AttachStdout: true,
          AttachStderr: true,
          Cmd: cmd,
          ...(options.env ? { Env: options.env } : {}),
        },
      },
    );
    const response = await this.stream("POST", `/exec/${created.Id}/start`, {
      body: { Detach: false, Tty: false },
    });
    const demuxer = new DockerStreamDemuxer();
    let stderr = "";
    for await (const chunk of response) {
      for (const frame of demuxer.push(chunk as Buffer)) {
        if (frame.stream === "stderr") {
          stderr = (stderr + frame.data.toString("utf8")).slice(-8192);
        } else if (!output.write(frame.data)) {
          await once(output, "drain");
        }
      }
    }
    const inspect = await this.request<{ ExitCode: number | null }>(
      "GET",
      `/exec/${created.Id}/json`,
    );
    return { exitCode: inspect.ExitCode ?? -1, stderr };
  }

  putArchive(id: string, path: string, archive: Readable): Promise<void> {
    return new Promise((resolve, reject) => {
      const request = http.request({
        agent: this.agent,
        socketPath: this.socketPath,
        method: "PUT",
        path: buildPath(`/containers/${encodeURIComponent(id)}/archive`, { path }),
        headers: { "Content-Type": "application/x-tar" },
      });
      request.on("error", reject);
      request.on("response", (response) => {
        if ((response.statusCode ?? 500) >= 400) {
          this.fail(response).catch(reject);
          return;
        }
        response.resume();
        response.on("end", () => resolve());
      });
      archive.on("error", (error) => request.destroy(error));
      archive.pipe(request);
    });
  }

  async waitContainer(id: string): Promise<number> {
    const result = await this.request<{ StatusCode: number }>(
      "POST",
      `/containers/${encodeURIComponent(id)}/wait`,
      { timeoutMs: 10 * 60 * 1000 },
    );
    return result.StatusCode;
  }

  async containerLogs(id: string): Promise<string> {
    const response = await this.stream("GET", `/containers/${encodeURIComponent(id)}/logs`, {
      query: { stdout: true, stderr: true, tail: 50 },
    });
    const demuxer = new DockerStreamDemuxer();
    let text = "";
    for await (const chunk of response) {
      for (const frame of demuxer.push(chunk as Buffer)) {
        text += frame.data.toString("utf8");
      }
    }
    return text;
  }

  attachStdin(id: string): Promise<Duplex> {
    return new Promise((resolve, reject) => {
      const request = http.request({
        agent: this.agent,
        socketPath: this.socketPath,
        method: "POST",
        path: buildPath(`/containers/${encodeURIComponent(id)}/attach`, {
          stream: true,
          stdin: true,
        }),
        headers: { Connection: "Upgrade", Upgrade: "tcp" },
      });
      request.on("upgrade", (_response, socket) => resolve(socket));
      request.on("response", (response) => {
        this.fail(response).catch(reject);
      });
      request.on("error", reject);
      request.end();
    });
  }
}
