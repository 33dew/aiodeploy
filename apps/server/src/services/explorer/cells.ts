import type { Cell } from "@aiodeploy/shared";

export const MAX_CELL_CHARS = 10_000;
const MAX_BINARY_BYTES = 64;

function truncate(text: string): string {
  return text.length > MAX_CELL_CHARS ? `${text.slice(0, MAX_CELL_CHARS)}…` : text;
}

function binary(value: Uint8Array): string {
  const bytes = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  const hex = bytes.subarray(0, MAX_BINARY_BYTES).toString("hex");
  return `\\x${hex}${bytes.length > MAX_BINARY_BYTES ? "…" : ""}`;
}

function replacer(_key: string, value: unknown): unknown {
  if (typeof value === "bigint") {
    return value.toString();
  }
  if (value instanceof Uint8Array) {
    return binary(value);
  }
  if (
    value &&
    typeof value === "object" &&
    "type" in value &&
    (value as { type: unknown }).type === "Buffer" &&
    "data" in value
  ) {
    return binary(Uint8Array.from((value as { data: number[] }).data));
  }
  return value;
}

export function toCell(value: unknown): Cell {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === "string") {
    return truncate(value);
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : String(value);
  }
  if (typeof value === "boolean") {
    return value;
  }
  if (typeof value === "bigint") {
    return value.toString();
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? String(value) : value.toISOString();
  }
  if (value instanceof Uint8Array) {
    return binary(value);
  }
  try {
    return truncate(JSON.stringify(value, replacer) ?? String(value));
  } catch {
    return truncate(String(value));
  }
}

export function messageOf(error: unknown): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return String(error);
}
