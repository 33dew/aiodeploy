import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  statSync,
} from "node:fs";
import { statfs } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { count, eq } from "drizzle-orm";
import type { Config } from "../config.ts";
import { apps, domains, users } from "../db/schema.ts";
import { getPanelDomain } from "../services/panel.ts";
import { VERSION } from "../version.ts";
import { cliConfig, healthUrl, withDatabase } from "./context.ts";
import {
  capture,
  color,
  ENV_FILE,
  PROXY_SERVICE,
  run,
  runInherit,
  SERVICE,
  serviceState,
  waitForHealth,
} from "./system.ts";

function formatBytes(bytes: number): string {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
}

function stateLabel(state: string): string {
  return state === "active" ? color.green(state) : color.yellow(state);
}

function row(label: string, value: string): void {
  console.log(`  ${label.padEnd(9)} ${value}`);
}

export async function statusCommand(): Promise<void> {
  const config = cliConfig();
  const [panel, proxy, docker, health] = await Promise.all([
    serviceState(SERVICE),
    serviceState(PROXY_SERVICE),
    capture("docker", ["version", "--format", "{{.Server.Version}}"]),
    waitForHealth(healthUrl(config), 1500),
  ]);
  const counts = existsSync(config.databaseFile)
    ? withDatabase(config, ({ db }) => ({
        apps: db.select({ value: count() }).from(apps).get()?.value ?? 0,
        running:
          db.select({ value: count() }).from(apps).where(eq(apps.desiredState, "running")).get()
            ?.value ?? 0,
        domains: db.select({ value: count() }).from(domains).get()?.value ?? 0,
        users: db.select({ value: count() }).from(users).get()?.value ?? 0,
        panelDomain: getPanelDomain(db),
      }))
    : null;
  const disk = await statfs(config.dataDir).catch(() => null);

  console.log(color.bold(`aiodeploy v${VERSION}`));
  row(
    "Panel",
    `${config.publicUrl ?? (counts?.panelDomain ? `https://${counts.panelDomain}` : "not configured")}`,
  );
  row(
    "Service",
    `${stateLabel(panel)}${health ? color.dim(` · responding, v${health}`) : color.dim(" · not responding")}`,
  );
  row("Proxy", `${stateLabel(proxy)} ${color.dim(`(${PROXY_SERVICE})`)}`);
  row("Docker", docker.ok ? docker.stdout.trim() : color.yellow("not available"));
  row(
    "Data",
    `${config.dataDir}${disk ? color.dim(` · ${formatBytes(disk.bavail * disk.bsize)} free`) : ""}`,
  );
  if (counts) {
    row(
      "Apps",
      `${counts.apps} (${counts.running} set to run) · ${counts.domains} domains · ${counts.users} users`,
    );
  }
}

export async function logsCommand(flags: {
  lines?: string;
  follow?: boolean;
  caddy?: boolean;
}): Promise<void> {
  const args = ["-u", flags.caddy ? PROXY_SERVICE : SERVICE, "-n", flags.lines ?? "200"];
  if (flags.follow !== false) {
    args.push("-f");
  }
  process.exitCode = await runInherit("journalctl", args);
}

export async function createBackup(
  config: Config,
  options: { output?: string; apps?: boolean },
): Promise<string> {
  const outputDir = options.output ?? join(config.dataDir, "backups");
  mkdirSync(outputDir, { recursive: true, mode: 0o700 });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const archive = join(outputDir, `aiodeploy-${VERSION}-${stamp}.tar.gz`);
  const staging = mkdtempSync(join(tmpdir(), "aiodeploy-backup-"));
  try {
    const entries = ["aiodeploy.db"];
    await withDatabase(config, ({ backup }) => backup(join(staging, "aiodeploy.db")));
    const secretKey = join(config.dataDir, "secret.key");
    if (existsSync(secretKey)) {
      copyFileSync(secretKey, join(staging, "secret.key"));
      entries.push("secret.key");
    }
    if (existsSync(ENV_FILE)) {
      copyFileSync(ENV_FILE, join(staging, "aiodeploy.env"));
      entries.push("aiodeploy.env");
    }
    const args = ["-czf", archive, "-C", staging, ...entries];
    if (options.apps && existsSync(join(config.dataDir, "apps"))) {
      args.push("-C", config.dataDir, "apps");
    }
    await run("tar", args, 60 * 60_000);
    chmodSync(archive, 0o600);
    return archive;
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

export async function backupCommand(flags: { output?: string; apps?: boolean }): Promise<void> {
  const config = cliConfig();
  const archive = await createBackup(config, flags);
  console.log(
    color.green(`✓ Backup written to ${archive} (${formatBytes(statSync(archive).size)})`),
  );
  if (!flags.apps) {
    console.log(color.dim("App files are not included; add --apps to include them."));
  }
}
