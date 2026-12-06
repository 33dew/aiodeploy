import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SESSION_COOKIE } from "@aiodeploy/shared";
import { createApp } from "../src/app.ts";
import { loadConfig } from "../src/config.ts";
import { openDatabase } from "../src/db/index.ts";
import { createSecretBox } from "../src/lib/secret-box.ts";
import { createSystemMonitor } from "../src/lib/system-monitor.ts";
import { createAppService } from "../src/services/apps.ts";
import { createDomainService } from "../src/services/domains.ts";
import { createFileService } from "../src/services/files.ts";
import type { SourceFetcher } from "../src/services/git.ts";
import { createUsageCollector } from "../src/services/usage-collector.ts";
import { createWorkspace } from "../src/services/workspace.ts";
import { createFakeDriver } from "./fake-driver.ts";
import { createFakeCaddy, createFakeProbe, SERVER_ADDRESSES } from "./fake-proxy.ts";

export const SETUP_TOKEN = "test-setup-token";
export const OWNER = { username: "owner", password: "correct-horse-battery" };

export type FakeFetcher = SourceFetcher & {
  files: Record<string, string>;
  calls: { url: string; branch: string; token: string | null }[];
};

export function createFakeFetcher(): FakeFetcher {
  const fetcher: FakeFetcher = {
    files: { "package.json": JSON.stringify({ scripts: { start: "node bot.js" } }), "bot.js": "" },
    calls: [],
    async fetchGit(source, dir, log) {
      fetcher.calls.push(source);
      log(`Cloning ${source.url}`);
      const { mkdir, writeFile } = await import("node:fs/promises");
      const { dirname } = await import("node:path");
      for (const [path, content] of Object.entries(fetcher.files)) {
        await mkdir(dirname(join(dir, path)), { recursive: true });
        await writeFile(join(dir, path), content);
      }
      return { sha: "abc1234def5678", message: "feat: hello", author: "kamil" };
    },
  };
  return fetcher;
}

export function createTestApp() {
  const dataDir = mkdtempSync(join(tmpdir(), "aiodeploy-test-"));
  const config = loadConfig({ NODE_ENV: "test", AIO_DATA_DIR: dataDir });
  const database = openDatabase(":memory:");
  const setupToken = { current: SETUP_TOKEN as string | null };
  const driver = createFakeDriver();
  const usage = createUsageCollector(driver);
  const workspace = createWorkspace(dataDir);
  const files = createFileService(workspace);
  const fetcher = createFakeFetcher();
  const apps = createAppService({
    workspace,
    fetcher,
    db: database.db,
    driver,
    secrets: createSecretBox(Buffer.alloc(32, 7)),
    usage,
    probe: async () => true,
  });
  const caddy = createFakeCaddy();
  const probe = createFakeProbe();
  const domains = createDomainService({
    db: database.db,
    caddy,
    adminListen: "127.0.0.1:2019",
    probe,
    addresses: async () => SERVER_ADDRESSES,
    panelUpstream: "127.0.0.1:3000",
    acmeEmail: undefined,
    log: () => undefined,
  });
  const { app } = createApp({
    db: database.db,
    config,
    setupToken,
    monitor: createSystemMonitor(),
    driver,
    apps,
    domains,
    files,
    workspace,
  });

  async function request(
    path: string,
    init: {
      method?: string;
      body?: unknown;
      raw?: Uint8Array;
      cookie?: string;
      headers?: Record<string, string>;
    } = {},
  ) {
    const headers: Record<string, string> = { host: "panel.test", ...init.headers };
    if (init.body !== undefined) {
      headers["content-type"] = "application/json";
    }
    if (init.raw) {
      headers["content-type"] ??= "application/octet-stream";
      headers["content-length"] = String(init.raw.length);
    }
    if (init.cookie) {
      headers.cookie = `${SESSION_COOKIE}=${init.cookie}`;
    }
    return app.request(`http://panel.test${path}`, {
      method: init.method ?? "GET",
      headers,
      body: init.raw ?? (init.body !== undefined ? JSON.stringify(init.body) : undefined),
    });
  }

  async function setupOwner() {
    const response = await request("/api/setup", {
      method: "POST",
      body: { token: SETUP_TOKEN, ...OWNER },
    });
    return { response, cookie: sessionCookieFrom(response) };
  }

  return {
    app,
    db: database.db,
    driver,
    apps,
    domains,
    caddy,
    probe,
    fetcher,
    workspace,
    dataDir,
    setupToken,
    request,
    setupOwner,
    close: () => {
      database.close();
      rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

export function sessionCookieFrom(response: Response): string | undefined {
  const header = response.headers.get("set-cookie") ?? "";
  const match = header.match(new RegExp(`${SESSION_COOKIE}=([^;]*)`));
  return match?.[1] || undefined;
}
