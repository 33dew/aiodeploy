import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";
import { loadConfig } from "./config.ts";
import { openDatabase } from "./db/index.ts";
import { DockerClient } from "./docker/client.ts";
import { resolveDockerSocket } from "./docker/socket.ts";
import { fetchRelease } from "./lib/releases.ts";
import { createSecretBox, loadOrCreateSecretKey } from "./lib/secret-box.ts";
import { createSystemMonitor } from "./lib/system-monitor.ts";
import { publicDir } from "./paths.ts";
import { hasUsers } from "./routes/setup.ts";
import { createDockerDatabaseDriver } from "./runtime/database-driver.ts";
import { createDockerDriver } from "./runtime/docker-driver.ts";
import { createAppService } from "./services/apps.ts";
import { adminListenFrom, createCaddyClient } from "./services/caddy.ts";
import { createBackupService } from "./services/database-backups.ts";
import { createDatabaseService } from "./services/databases.ts";
import { createDomainProbe } from "./services/domain-checks.ts";
import { createDomainService, panelUpstreamFor } from "./services/domains.ts";
import { createFileService } from "./services/files.ts";
import { createAddressResolver } from "./services/network.ts";
import { createUpdateChecker } from "./services/updates.ts";
import { createUsageCollector } from "./services/usage-collector.ts";
import { createWorkspace } from "./services/workspace.ts";
import { VERSION } from "./version.ts";

const USAGE_INTERVAL_MS = 5000;
const DOMAIN_INTERVAL_MS = 30_000;
const BACKUP_INTERVAL_MS = 10 * 60_000;
const UPDATE_INTERVAL_MS = 12 * 60 * 60_000;
const UPDATE_FIRST_CHECK_MS = 30_000;

const config = loadConfig();
mkdirSync(config.dataDir, { recursive: true, mode: 0o700 });

const database = openDatabase(config.databaseFile);
const setupToken = {
  current: hasUsers(database.db) ? null : randomBytes(24).toString("base64url"),
};
const webUiDir = publicDir();

const monitor = createSystemMonitor();
monitor.start();

const dockerSocket = resolveDockerSocket();
const dockerClient = new DockerClient(dockerSocket);
const driver = createDockerDriver(dockerClient);
const usage = createUsageCollector(driver);
const workspace = createWorkspace(config.dataDir);
const files = createFileService(workspace);
const secrets = createSecretBox(loadOrCreateSecretKey(config.dataDir));
const apps = createAppService({
  workspace,
  db: database.db,
  driver,
  secrets,
  usage,
});
apps.markInterruptedDeployments();
const databaseDriver = createDockerDatabaseDriver(dockerClient);
const databases = createDatabaseService({
  db: database.db,
  runtime: driver,
  driver: databaseDriver,
  secrets,
  apps,
});
const backups = createBackupService({
  db: database.db,
  driver: databaseDriver,
  secrets,
  directory: join(config.dataDir, "backups", "databases"),
});
await backups.markInterrupted();
const backupTimer = setInterval(() => {
  backups.tick().catch((error: unknown) => console.error("Scheduled backups failed", error));
}, BACKUP_INTERVAL_MS);
backupTimer.unref();

const domains = createDomainService({
  db: database.db,
  caddy: config.caddyUrl ? createCaddyClient(config.caddyUrl) : null,
  adminListen: config.caddyUrl ? adminListenFrom(config.caddyUrl) : "",
  probe: createDomainProbe(),
  addresses: createAddressResolver(config.publicIps),
  panelUpstream: panelUpstreamFor(config.host, config.port),
  acmeEmail: config.acmeEmail,
});
const domainTimer = setInterval(() => {
  domains.tick().catch((error: unknown) => console.error("Domain check failed", error));
}, DOMAIN_INTERVAL_MS);
domainTimer.unref();

const usageTimer = setInterval(() => {
  apps.sampleUsage().catch(() => undefined);
}, USAGE_INTERVAL_MS);
usageTimer.unref();

const updates = createUpdateChecker({
  current: VERSION,
  enabled: config.updateCheck,
  fetchLatest: () => fetchRelease(config.repo, undefined, `aiodeploy/${VERSION}`),
});
setTimeout(() => void updates.check(), UPDATE_FIRST_CHECK_MS).unref();
setInterval(() => void updates.check(), UPDATE_INTERVAL_MS).unref();

const { app, injectWebSocket } = createApp({
  db: database.db,
  config,
  setupToken,
  monitor,
  secrets,
  driver,
  apps,
  databases,
  backups,
  domains,
  files,
  workspace,
  updates,
  webUiDir,
});

const server = serve({ fetch: app.fetch, hostname: config.host, port: config.port }, (info) => {
  console.log(`aiodeploy ${VERSION} listening on http://${info.address}:${info.port}`);
  if (!webUiDir && config.env === "production") {
    console.warn("Web UI not found, serving API only");
  }
  if (setupToken.current) {
    const base =
      config.env === "development"
        ? "http://localhost:5173"
        : (config.publicUrl ?? `http://${config.host}:${config.port}`);
    console.log(
      `\nFirst run. Create the owner account at:\n  ${base}/setup?token=${setupToken.current}\n`,
    );
  }
  driver.status().then((status) => {
    console.log(
      status.available
        ? `Docker ${status.version} at ${dockerSocket}`
        : `Docker not available at ${dockerSocket}: ${status.error}`,
    );
  });
  databases
    .reconcile()
    .catch((error: unknown) => console.error("Database reconcile failed", error))
    .then(() => apps.reconcile())
    .catch((error: unknown) => console.error("Reconcile failed", error));
  if (config.caddyUrl) {
    domains.sync().then(() => {
      const proxy = domains.proxyStatus();
      console.log(
        proxy.available
          ? `Caddy configured at ${config.caddyUrl}`
          : `Caddy not available at ${config.caddyUrl}: ${proxy.error}`,
      );
    });
  }
});
injectWebSocket(server);

let shuttingDown = false;
function shutdown(signal: string) {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  console.log(`Received ${signal}, shutting down`);
  monitor.stop();
  clearInterval(usageTimer);
  clearInterval(domainTimer);
  clearInterval(backupTimer);
  server.close(() => {
    database.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
