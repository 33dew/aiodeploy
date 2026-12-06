import { mkdirSync } from "node:fs";
import { type Config, loadConfig } from "../config.ts";
import { type DatabaseHandle, openDatabase } from "../db/index.ts";
import { readEnvFile } from "./env-file.ts";
import { ENV_FILE } from "./system.ts";

export function fileEnv(): Record<string, string> {
  return readEnvFile(ENV_FILE);
}

export function cliConfig(): Config {
  return loadConfig({ NODE_ENV: "production", ...fileEnv(), ...process.env });
}

export function withDatabase<T>(config: Config, task: (handle: DatabaseHandle) => T): T {
  mkdirSync(config.dataDir, { recursive: true, mode: 0o700 });
  const handle = openDatabase(config.databaseFile);
  let closeNow = true;
  try {
    const result = task(handle);
    if (result instanceof Promise) {
      closeNow = false;
      return result.finally(() => handle.close()) as T;
    }
    return result;
  } finally {
    if (closeNow) {
      handle.close();
    }
  }
}

export function healthUrl(config: Config): string {
  const host = config.host === "0.0.0.0" || config.host === "::" ? "127.0.0.1" : config.host;
  return `http://${host.includes(":") ? `[${host}]` : host}:${config.port}/api/health`;
}
