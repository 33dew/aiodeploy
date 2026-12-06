import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const moduleDir = dirname(fileURLToPath(import.meta.url));

function findDir(candidates: string[], marker: string): string | undefined {
  return candidates
    .map((candidate) => join(moduleDir, candidate))
    .find((dir) => existsSync(join(dir, marker)));
}

export function migrationsDir(): string {
  const dir = findDir(["drizzle", "../drizzle", "../../drizzle"], "meta/_journal.json");
  if (!dir) {
    throw new Error("Database migrations folder not found");
  }
  return dir;
}

export function publicDir(): string | undefined {
  return findDir(["public"], "index.html");
}
