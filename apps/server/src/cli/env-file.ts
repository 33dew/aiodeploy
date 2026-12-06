import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const LINE = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/;
const PLAIN = /^[A-Za-z0-9_.:/@,+%=-]*$/;

function unquote(raw: string): string {
  if (raw.length >= 2 && raw.startsWith('"') && raw.endsWith('"')) {
    return raw.slice(1, -1).replace(/\\(["\\])/g, "$1");
  }
  if (raw.length >= 2 && raw.startsWith("'") && raw.endsWith("'")) {
    return raw.slice(1, -1);
  }
  return raw;
}

export function quoteEnvValue(value: string): string {
  if (/[\n\r]/.test(value)) {
    throw new Error("Environment values cannot contain line breaks");
  }
  return PLAIN.test(value) ? value : `"${value.replace(/(["\\])/g, "\\$1")}"`;
}

export function parseEnvFile(content: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const line of content.split(/\r?\n/)) {
    if (line.trimStart().startsWith("#")) {
      continue;
    }
    const match = line.match(LINE);
    if (match?.[1]) {
      result[match[1]] = unquote(match[2] ?? "");
    }
  }
  return result;
}

export function readEnvFile(path: string): Record<string, string> {
  return existsSync(path) ? parseEnvFile(readFileSync(path, "utf8")) : {};
}

export function updateEnvContent(content: string, changes: Record<string, string | null>): string {
  const pending = new Map(Object.entries(changes));
  const lines = content === "" ? [] : content.replace(/\n$/, "").split("\n");
  const output: string[] = [];
  for (const line of lines) {
    const key = line.trimStart().startsWith("#") ? undefined : line.match(LINE)?.[1];
    if (key && pending.has(key)) {
      const value = pending.get(key);
      pending.delete(key);
      if (value !== null && value !== undefined) {
        output.push(`${key}=${quoteEnvValue(value)}`);
      }
      continue;
    }
    output.push(line);
  }
  for (const [key, value] of pending) {
    if (value !== null) {
      output.push(`${key}=${quoteEnvValue(value)}`);
    }
  }
  return `${output.join("\n")}\n`;
}

export function updateEnvFile(path: string, changes: Record<string, string | null>): void {
  const current = existsSync(path) ? readFileSync(path, "utf8") : "";
  mkdirSync(dirname(path), { recursive: true, mode: 0o755 });
  const temporary = `${path}.tmp-${process.pid}`;
  writeFileSync(temporary, updateEnvContent(current, changes), { mode: 0o600 });
  renameSync(temporary, path);
}
