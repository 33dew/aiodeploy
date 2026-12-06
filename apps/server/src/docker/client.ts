import http from "node:http";
import type { Duplex, Readable } from "node:stream";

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
  };
};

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
  constructor(private readonly socketPath: string) {}

  private open(method: string, path: string, options: RequestOptions = {}) {
    return new Promise<http.IncomingMessage>((resolve, reject) => {
      const payload = options.body === undefined ? undefined : JSON.stringify(options.body);
      const request = http.request({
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
      request.on("timeout", () => request.destroy(new Error("Docker request timed out")));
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

  attachStdin(id: string): Promise<Duplex> {
    return new Promise((resolve, reject) => {
      const request = http.request({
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
