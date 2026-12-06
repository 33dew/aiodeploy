import { createHash } from "node:crypto";
import {
  copyFileSync,
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { adminListenFrom, createCaddyClient } from "../services/caddy.ts";
import { VERSION } from "../version.ts";
import { cliConfig, fileEnv, healthUrl } from "./context.ts";
import { createBackup } from "./maintenance.ts";
import { ask } from "./prompt.ts";
import {
  capture,
  color,
  DEFAULT_REPO,
  ENV_FILE,
  INSTALL_DIR,
  requireRoot,
  run,
  SERVICE,
  waitForHealth,
} from "./system.ts";

const UNIT_PATH = "/etc/systemd/system/aiodeploy.service";
const WRAPPER_PATH = "/usr/local/bin/aio";
const KEEP_RELEASES = 2;

type ReleaseAsset = { name: string; browser_download_url: string };
type Release = { tag_name: string; assets: ReleaseAsset[]; body?: string };

export function releaseArch(arch: string = process.arch): "amd64" | "arm64" {
  if (arch === "x64") {
    return "amd64";
  }
  if (arch === "arm64") {
    return "arm64";
  }
  throw new Error(`Unsupported architecture: ${arch}`);
}

export function compareVersions(a: string, b: string): number {
  const parse = (value: string) =>
    value
      .replace(/^v/, "")
      .split(/[.-]/)
      .map((part) => (/^\d+$/.test(part) ? Number(part) : part));
  const left = parse(a);
  const right = parse(b);
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const x = left[index];
    const y = right[index];
    if (x === undefined) {
      return typeof y === "string" ? 1 : -1;
    }
    if (y === undefined) {
      return typeof x === "string" ? -1 : 1;
    }
    if (x !== y) {
      if (typeof x === "number" && typeof y === "number") {
        return x - y;
      }
      return String(x).localeCompare(String(y));
    }
  }
  return 0;
}

export function checksumFor(sums: string, file: string): string | null {
  for (const line of sums.split(/\r?\n/)) {
    const match = line.trim().match(/^([a-f0-9]{64})\s+\*?(.+)$/i);
    if (match?.[2] === file && match[1]) {
      return match[1].toLowerCase();
    }
  }
  return null;
}

async function fetchRelease(repo: string, version: string | undefined): Promise<Release> {
  const path = version
    ? `releases/tags/${version.startsWith("v") ? version : `v${version}`}`
    : "releases/latest";
  const response = await fetch(`https://api.github.com/repos/${repo}/${path}`, {
    headers: { accept: "application/vnd.github+json", "user-agent": "aiodeploy-cli" },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) {
    throw new Error(`Could not read release info from ${repo} (HTTP ${response.status})`);
  }
  return (await response.json()) as Release;
}

async function download(url: string, destination: string): Promise<void> {
  const response = await fetch(url, {
    headers: { "user-agent": "aiodeploy-cli" },
    signal: AbortSignal.timeout(10 * 60_000),
  });
  if (!response.ok || !response.body) {
    throw new Error(`Download failed: ${url} (HTTP ${response.status})`);
  }
  await pipeline(
    Readable.fromWeb(response.body as import("node:stream/web").ReadableStream),
    createWriteStream(destination),
  );
}

async function sha256(file: string): Promise<string> {
  const hash = createHash("sha256");
  await pipeline(createReadStream(file), hash);
  return hash.digest("hex");
}

function currentTarget(): string | null {
  try {
    return readlinkSync(join(INSTALL_DIR, "current"));
  } catch {
    return null;
  }
}

function pointCurrentTo(target: string): void {
  const temporary = join(INSTALL_DIR, `.current-${process.pid}`);
  rmSync(temporary, { force: true });
  symlinkSync(target, temporary);
  renameSync(temporary, join(INSTALL_DIR, "current"));
}

function pruneReleases(keep: string[]): void {
  const dir = join(INSTALL_DIR, "releases");
  const entries = readdirSync(dir).sort(compareVersions).reverse();
  let kept = 0;
  for (const entry of entries) {
    const path = join(dir, entry);
    if (keep.includes(path) || kept < KEEP_RELEASES) {
      kept += 1;
      continue;
    }
    rmSync(path, { recursive: true, force: true });
  }
}

function installSystemFiles(releaseDir: string): boolean {
  let unitChanged = false;
  const unit = join(releaseDir, "systemd", "aiodeploy.service");
  if (existsSync(unit)) {
    const next = readFileSync(unit, "utf8");
    const previous = existsSync(UNIT_PATH) ? readFileSync(UNIT_PATH, "utf8") : "";
    if (next !== previous) {
      copyFileSync(unit, UNIT_PATH);
      unitChanged = true;
    }
  }
  const wrapper = join(releaseDir, "bin", "aio");
  if (existsSync(wrapper)) {
    copyFileSync(wrapper, `${WRAPPER_PATH}.new`);
    renameSync(`${WRAPPER_PATH}.new`, WRAPPER_PATH);
  }
  return unitChanged;
}

export async function updateCommand(flags: {
  version?: string;
  check?: boolean;
  force?: boolean;
}): Promise<void> {
  const config = cliConfig();
  const repo = fileEnv().AIO_REPO ?? process.env.AIO_REPO ?? DEFAULT_REPO;
  const release = await fetchRelease(repo, flags.version);
  const tag = release.tag_name;
  const newer = compareVersions(tag, VERSION) > 0;
  console.log(`Installed v${VERSION}, ${flags.version ? "requested" : "latest"} ${tag}`);
  if (flags.check) {
    console.log(newer ? color.green("An update is available.") : "You are up to date.");
    return;
  }
  if (!newer && !flags.force && !flags.version) {
    console.log("Already up to date.");
    return;
  }
  requireRoot();

  const archiveName = `aiodeploy-${tag}-linux-${releaseArch()}.tar.gz`;
  const asset = release.assets.find((item) => item.name === archiveName);
  const sums = release.assets.find((item) => item.name === "SHA256SUMS");
  if (!asset || !sums) {
    throw new Error(`Release ${tag} has no ${archiveName} or SHA256SUMS`);
  }

  const staging = mkdtempSync(join(tmpdir(), "aiodeploy-update-"));
  const releaseDir = join(INSTALL_DIR, "releases", tag);
  const previous = currentTarget();
  try {
    console.log(`Downloading ${archiveName}…`);
    const archive = join(staging, archiveName);
    await download(asset.browser_download_url, archive);
    await download(sums.browser_download_url, join(staging, "SHA256SUMS"));
    const expected = checksumFor(readFileSync(join(staging, "SHA256SUMS"), "utf8"), archiveName);
    if (!expected || expected !== (await sha256(archive))) {
      throw new Error("Checksum mismatch, the download is corrupted. Nothing was changed.");
    }

    console.log("Backing up the panel database…");
    const backup = await createBackup(config, {});
    console.log(color.dim(`  ${backup}`));

    rmSync(releaseDir, { recursive: true, force: true });
    mkdirSync(releaseDir, { recursive: true });
    await run("tar", ["-xzf", archive, "-C", releaseDir, "--strip-components=1"], 5 * 60_000);
    if (!existsSync(join(releaseDir, "server", "index.js"))) {
      throw new Error("The release archive is incomplete");
    }

    pointCurrentTo(releaseDir);
    if (installSystemFiles(releaseDir)) {
      await run("systemctl", ["daemon-reload"]);
    }
    await run("systemctl", ["restart", SERVICE]);
    const version = await waitForHealth(healthUrl(config), 60_000);
    if (!version) {
      if (previous) {
        console.log(color.red("The new version did not start, rolling back…"));
        pointCurrentTo(previous);
        await run("systemctl", ["restart", SERVICE]);
      }
      throw new Error(`${tag} failed to start. Check: journalctl -u ${SERVICE} -n 100`);
    }
    pruneReleases([releaseDir, ...(previous ? [previous] : [])]);
    console.log(color.green(`✓ Updated to ${tag}`));
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

export async function uninstallCommand(flags: { purge?: boolean; yes?: boolean }): Promise<void> {
  requireRoot();
  const config = cliConfig();
  console.log(
    flags.purge
      ? color.red(
          "This removes aiodeploy, all apps, their containers, images and files, and the panel database.",
        )
      : "This removes the aiodeploy panel. Apps, their files and the database stay on disk.",
  );
  if (!flags.yes && (await ask('Type "uninstall" to continue')) !== "uninstall") {
    console.log("Cancelled.");
    return;
  }

  await capture("systemctl", ["disable", "--now", SERVICE]);

  if (flags.purge) {
    const containers = await capture("docker", [
      "ps",
      "-aq",
      "--filter",
      "label=dev.aiodeploy.managed=true",
    ]);
    const ids = containers.stdout.split(/\s+/).filter(Boolean);
    if (ids.length > 0) {
      await capture("docker", ["rm", "-f", ...ids], 120_000);
    }
    const images = await capture("docker", [
      "images",
      "-q",
      "--filter",
      "label=dev.aiodeploy.managed=true",
    ]);
    const imageIds = [...new Set(images.stdout.split(/\s+/).filter(Boolean))];
    if (imageIds.length > 0) {
      await capture("docker", ["rmi", "-f", ...imageIds], 120_000);
    }
    if (config.caddyUrl) {
      await createCaddyClient(config.caddyUrl)
        .load({ admin: { listen: adminListenFrom(config.caddyUrl) } })
        .catch(() => undefined);
    }
    rmSync(config.dataDir, { recursive: true, force: true });
    rmSync(ENV_FILE, { force: true });
    console.log(`Removed ${ids.length} containers and ${config.dataDir}`);
  }

  rmSync(UNIT_PATH, { force: true });
  await capture("systemctl", ["daemon-reload"]);
  rmSync(WRAPPER_PATH, { force: true });
  rmSync(INSTALL_DIR, { recursive: true, force: true });
  console.log(color.green(`✓ aiodeploy removed from ${INSTALL_DIR}`));
  if (!flags.purge) {
    console.log(
      `Kept ${config.dataDir} and ${basename(ENV_FILE)}; app containers keep running. Use --purge to remove everything.`,
    );
  }
  console.log(color.dim("Caddy and Docker were left installed."));
}
