import { execFile, spawn } from "node:child_process";

export const INSTALL_DIR = process.env.AIO_INSTALL_DIR ?? "/opt/aiodeploy";
export const ENV_FILE = process.env.AIO_ENV_FILE ?? "/etc/aiodeploy/aiodeploy.env";
export const SERVICE = "aiodeploy";
export const PROXY_SERVICE = "caddy-api";
export const DEFAULT_REPO = "33dew/aiodeploy";

export type Captured = { ok: boolean; code: number | null; stdout: string; stderr: string };

export function capture(command: string, args: string[], timeoutMs = 30_000): Promise<Captured> {
  return new Promise((resolve) => {
    execFile(
      command,
      args,
      { timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024 },
      (error, stdout, stderr) => {
        const code =
          error && typeof (error as { code?: unknown }).code === "number"
            ? (error as { code: number }).code
            : error
              ? null
              : 0;
        resolve({ ok: !error, code, stdout: String(stdout), stderr: String(stderr) });
      },
    );
  });
}

export function runInherit(command: string, args: string[]): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: "inherit" });
    child.once("error", reject);
    child.once("exit", (code, signal) => resolve(code ?? (signal ? 1 : 0)));
  });
}

export async function run(command: string, args: string[], timeoutMs?: number): Promise<string> {
  const result = await capture(command, args, timeoutMs);
  if (!result.ok) {
    const detail = (result.stderr || result.stdout).trim();
    throw new Error(`${command} ${args.join(" ")} failed${detail ? `: ${detail}` : ""}`);
  }
  return result.stdout;
}

export async function serviceState(name: string): Promise<string> {
  const result = await capture("systemctl", ["is-active", name]);
  return result.stdout.trim() || "unknown";
}

export async function waitForHealth(url: string, timeoutMs = 30_000): Promise<string | null> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(2000) });
      if (response.ok) {
        const body = (await response.json()) as { version?: string };
        return body.version ?? "unknown";
      }
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return null;
}

export function requireRoot(): void {
  if (typeof process.getuid === "function" && process.getuid() !== 0) {
    throw new Error("This command must be run as root (try sudo)");
  }
}

export const color = {
  bold: (text: string) => (process.stdout.isTTY ? `\x1b[1m${text}\x1b[0m` : text),
  dim: (text: string) => (process.stdout.isTTY ? `\x1b[2m${text}\x1b[0m` : text),
  green: (text: string) => (process.stdout.isTTY ? `\x1b[32m${text}\x1b[0m` : text),
  yellow: (text: string) => (process.stdout.isTTY ? `\x1b[33m${text}\x1b[0m` : text),
  red: (text: string) => (process.stdout.isTTY ? `\x1b[31m${text}\x1b[0m` : text),
};
