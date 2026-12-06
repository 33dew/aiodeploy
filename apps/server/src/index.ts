import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";
import { loadConfig } from "./config.ts";
import { openDatabase } from "./db/index.ts";
import { DockerClient } from "./docker/client.ts";
import { resolveDockerSocket } from "./docker/socket.ts";
import { createSecretBox, loadOrCreateSecretKey } from "./lib/secret-box.ts";
import { createSystemMonitor } from "./lib/system-monitor.ts";
import { publicDir } from "./paths.ts";
import { hasUsers } from "./routes/setup.ts";
import { createDockerDriver } from "./runtime/docker-driver.ts";
import { createAppService } from "./services/apps.ts";
import { adminListenFrom, createCaddyClient } from "./services/caddy.ts";
import { createDomainProbe } from "./services/domain-checks.ts";
import { createDomainService, panelUpstreamFor } from "./services/domains.ts";
import { createFileService } from "./services/files.ts";
import { createAddressResolver } from "./services/network.ts";
import { createUsageCollector } from "./services/usage-collector.ts";
import { createWorkspace } from "./services/workspace.ts";
import { VERSION } from "./version.ts";

const USAGE_INTERVAL_MS = 5000;
const DOMAIN_INTERVAL_MS = 30_000;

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
const driver = createDockerDriver(new DockerClient(dockerSocket));
const usage = createUsageCollector(driver);
const workspace = createWorkspace(config.dataDir);
const files = createFileService(workspace);
const apps = createAppService({
  workspace,
  db: database.db,
  driver,
  secrets: createSecretBox(loadOrCreateSecretKey(config.dataDir)),
  usage,
});
apps.markInterruptedDeployments();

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

const { app, injectWebSocket } = createApp({
  db: database.db,
  config,
  setupToken,
  monitor,
  driver,
  apps,
  domains,
  files,
  workspace,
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
  apps.reconcile().catch((error: unknown) => console.error("Reconcile failed", error));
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
  server.close(() => {
    database.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
