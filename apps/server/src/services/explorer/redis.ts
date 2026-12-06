import type { Cell, RedisKey, RedisValueResult } from "@aiodeploy/shared";
import { splitCommand } from "@aiodeploy/shared";
import Redis from "ioredis";
import { AppError } from "../../lib/errors.ts";
import { messageOf, toCell } from "./cells.ts";
import {
  CONNECT_TIMEOUT_MS,
  ConnectError,
  type ConnectionTarget,
  type DataExplorer,
  MAX_QUERY_ROWS,
  QUERY_TIMEOUT_MS,
  QueryError,
  unsupported,
} from "./types.ts";

const KEYS_PER_PAGE = 100;
const SCAN_ROUNDS = 20;
const VALUE_ITEMS = 200;

const BLOCKED = new Set([
  "MONITOR",
  "SUBSCRIBE",
  "PSUBSCRIBE",
  "SSUBSCRIBE",
  "SYNC",
  "PSYNC",
  "BLPOP",
  "BRPOP",
  "BRPOPLPUSH",
  "BLMOVE",
  "BLMPOP",
  "BZPOPMIN",
  "BZPOPMAX",
  "BZMPOP",
  "WAIT",
  "WAITAOF",
  "QUIT",
  "RESET",
  "SHUTDOWN",
  "DEBUG",
]);

export function parseRedisCommand(text: string): string[] {
  let args: string[];
  try {
    args = splitCommand(text.trim());
  } catch (error) {
    throw new AppError(400, "invalid_command", messageOf(error));
  }
  const name = args[0]?.toUpperCase();
  if (!name) {
    throw new AppError(400, "invalid_command", "Write a command, e.g. GET mykey");
  }
  if (
    BLOCKED.has(name) ||
    ((name === "XREAD" || name === "XREADGROUP") &&
      args.some((arg) => arg.toUpperCase() === "BLOCK"))
  ) {
    throw new AppError(
      400,
      "command_blocked",
      `${name} blocks the connection and cannot be run from the panel`,
    );
  }
  return args;
}

export function replyToRows(reply: unknown): { columns: string[]; rows: Cell[][] } {
  if (Array.isArray(reply)) {
    return {
      columns: ["#", "value"],
      rows: reply.map((item, index) => [
        index + 1,
        Array.isArray(item) ? toCell(item) : toCell(item),
      ]),
    };
  }
  return { columns: ["value"], rows: [[toCell(reply)]] };
}

async function wrap<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    throw new QueryError(messageOf(error));
  }
}

function pairs(flat: string[]): string[][] {
  const result: string[][] = [];
  for (let index = 0; index + 1 < flat.length; index += 2) {
    result.push([flat[index] as string, flat[index + 1] as string]);
  }
  return result;
}

export async function connectRedis(target: ConnectionTarget): Promise<DataExplorer> {
  const client = new Redis({
    host: target.host,
    port: target.port,
    password: target.password,
    lazyConnect: true,
    connectTimeout: CONNECT_TIMEOUT_MS,
    commandTimeout: QUERY_TIMEOUT_MS,
    maxRetriesPerRequest: 0,
    enableOfflineQueue: false,
    retryStrategy: () => null,
  });
  client.on("error", () => undefined);
  try {
    await client.connect();
  } catch (error) {
    client.disconnect();
    throw new ConnectError(messageOf(error));
  }

  async function ttlOf(key: string): Promise<number | null> {
    const ttl = await client.pttl(key);
    return ttl < 0 ? null : Math.ceil(ttl / 1000);
  }

  return {
    tables: unsupported,
    browse: unsupported,

    query: (text: string) =>
      wrap(async () => {
        const [name, ...args] = parseRedisCommand(text);
        const started = performance.now();
        const reply = await client.call(name as string, ...args);
        const table = replyToRows(reply);
        const truncated = table.rows.length > MAX_QUERY_ROWS;
        return {
          columns: table.columns.map((column) => ({ name: column, type: null })),
          rows: table.rows.slice(0, MAX_QUERY_ROWS),
          rowCount: Array.isArray(reply) ? reply.length : null,
          command: (name as string).toUpperCase(),
          truncated,
          durationMs: Math.round(performance.now() - started),
        };
      }),

    keys: (pattern: string, cursor: string) =>
      wrap(async () => {
        const names: string[] = [];
        let next = cursor;
        for (let round = 0; round < SCAN_ROUNDS; round++) {
          const [nextCursor, batch] = await client.scan(
            next,
            "MATCH",
            pattern || "*",
            "COUNT",
            500,
          );
          names.push(...batch);
          next = nextCursor;
          if (next === "0" || names.length >= KEYS_PER_PAGE) {
            break;
          }
        }
        const unique = [...new Set(names)];
        const pipeline = client.pipeline();
        for (const key of unique) {
          pipeline.type(key);
          pipeline.pttl(key);
        }
        const replies = unique.length > 0 ? ((await pipeline.exec()) ?? []) : [];
        const keys: RedisKey[] = unique.map((key, index) => {
          const type = replies[index * 2]?.[1];
          const ttl = replies[index * 2 + 1]?.[1];
          return {
            key,
            type: typeof type === "string" ? type : "unknown",
            ttl: typeof ttl === "number" && ttl >= 0 ? Math.ceil(ttl / 1000) : null,
          };
        });
        keys.sort((a, b) => a.key.localeCompare(b.key));
        return { keys, cursor: next };
      }),

    value: (key: string) =>
      wrap(async (): Promise<RedisValueResult> => {
        const type = await client.type(key);
        if (type === "none") {
          throw new AppError(404, "key_not_found", `Key "${key}" does not exist`);
        }
        const ttl = await ttlOf(key);
        const base = { key, type, ttl };
        if (type === "string") {
          const value = await client.getBuffer(key);
          const text = value ? value.toString("utf8") : null;
          return {
            ...base,
            length: value?.length ?? null,
            columns: ["value"],
            rows: [[toCell(text)]],
            truncated: false,
          };
        }
        if (type === "hash") {
          const length = await client.hlen(key);
          const [, flat] = await client.hscan(key, "0", "COUNT", VALUE_ITEMS);
          return {
            ...base,
            length,
            columns: ["field", "value"],
            rows: pairs(flat).map((pair) => pair.map(toCell)),
            truncated: length > flat.length / 2,
          };
        }
        if (type === "list") {
          const length = await client.llen(key);
          const items = await client.lrange(key, 0, VALUE_ITEMS - 1);
          return {
            ...base,
            length,
            columns: ["#", "value"],
            rows: items.map((item, index) => [index, toCell(item)]),
            truncated: length > items.length,
          };
        }
        if (type === "set") {
          const length = await client.scard(key);
          const [, members] = await client.sscan(key, "0", "COUNT", VALUE_ITEMS);
          return {
            ...base,
            length,
            columns: ["member"],
            rows: members.map((member) => [toCell(member)]),
            truncated: length > members.length,
          };
        }
        if (type === "zset") {
          const length = await client.zcard(key);
          const flat = await client.zrange(key, 0, VALUE_ITEMS - 1, "WITHSCORES");
          return {
            ...base,
            length,
            columns: ["member", "score"],
            rows: pairs(flat).map(([member, score]) => [toCell(member), Number(score)]),
            truncated: length > flat.length / 2,
          };
        }
        if (type === "stream") {
          const length = await client.xlen(key);
          const entries = await client.xrange(key, "-", "+", "COUNT", VALUE_ITEMS);
          return {
            ...base,
            length,
            columns: ["id", "fields"],
            rows: entries.map(([id, fields]) => [id, toCell(Object.fromEntries(pairs(fields)))]),
            truncated: length > entries.length,
          };
        }
        return {
          ...base,
          length: null,
          columns: ["value"],
          rows: [[`(${type})`]],
          truncated: false,
        };
      }),

    async close() {
      client.disconnect();
    },
  };
}
