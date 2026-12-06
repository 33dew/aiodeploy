import type {
  AuditResponse,
  BrowseResponse,
  DatabaseResponse,
  DataColumn,
  QueryResponse,
  RedisKeysResponse,
  RedisValueResponse,
  TablesResponse,
} from "@aiodeploy/shared";
import { ObjectId } from "bson";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { toCell } from "../src/services/explorer/cells.ts";
import { documentsToTable, parseJsonDocument } from "../src/services/explorer/mongo.ts";
import { parseRedisCommand, replyToRows } from "../src/services/explorer/redis.ts";
import {
  buildBrowse,
  mysqlDialect,
  postgresDialect,
} from "../src/services/explorer/sql-builder.ts";
import { createTestApp } from "./helpers.ts";

const columns: DataColumn[] = [
  { name: "id", type: "integer", primaryKey: true, nullable: false },
  { name: 'we"ird', type: "text", primaryKey: false, nullable: true },
  { name: "email", type: "text", primaryKey: false, nullable: true },
];

describe("sql builder", () => {
  it("builds parameterized PostgreSQL queries", () => {
    const { select, count } = buildBrowse(postgresDialect, '"public"."users"', columns, {
      page: 3,
      pageSize: 25,
      sort: { column: 'we"ird', direction: "desc" },
      filters: [
        { column: "email", op: "contains", value: "50%_off" },
        { column: "id", op: "gte", value: "10" },
        { column: 'we"ird', op: "null", value: "" },
      ],
    });
    expect(select.text).toBe(
      'SELECT * FROM "public"."users" WHERE "email"::text ILIKE $1 AND "id" >= $2 AND "we""ird" IS NULL ORDER BY "we""ird" DESC LIMIT 25 OFFSET 50',
    );
    expect(select.values).toEqual(["%50\\%\\_off%", "10"]);
    expect(count.text).toBe(
      'SELECT COUNT(*) AS total FROM "public"."users" WHERE "email"::text ILIKE $1 AND "id" >= $2 AND "we""ird" IS NULL',
    );
  });

  it("orders by the primary key and uses MySQL quoting", () => {
    const { select } = buildBrowse(mysqlDialect, "`users`", columns, {
      page: 1,
      pageSize: 50,
      sort: null,
      filters: [{ column: "email", op: "starts", value: "ann" }],
    });
    expect(select.text).toBe(
      "SELECT * FROM `users` WHERE CAST(`email` AS CHAR) LIKE ? ORDER BY `id` LIMIT 50 OFFSET 0",
    );
    expect(select.values).toEqual(["ann%"]);
  });

  it("rejects columns that are not in the table", () => {
    expect(() =>
      buildBrowse(postgresDialect, "t", columns, {
        page: 1,
        pageSize: 50,
        sort: { column: "id; DROP TABLE users", direction: "asc" },
        filters: [],
      }),
    ).toThrow('Column "id; DROP TABLE users" does not exist');
  });
});

describe("cells", () => {
  it("turns driver values into JSON-safe cells", () => {
    expect(toCell(undefined)).toBeNull();
    expect(toCell(12n)).toBe("12");
    expect(toCell(Number.NaN)).toBe("NaN");
    expect(toCell(new Date("2026-01-02T03:04:05Z"))).toBe("2026-01-02T03:04:05.000Z");
    expect(toCell(Buffer.from([1, 2, 255]))).toBe("\\x0102ff");
    expect(toCell({ a: [1, { b: true }] })).toBe('{"a":[1,{"b":true}]}');
    expect((toCell("x".repeat(20_000)) as string).length).toBe(10_001);
  });
});

describe("mongo helpers", () => {
  it("parses Extended JSON filters", () => {
    expect(parseJsonDocument("", "Filter")).toEqual({});
    expect(parseJsonDocument('{"age": {"$gt": 30}}', "Filter")).toEqual({ age: { $gt: 30 } });
    expect(() => parseJsonDocument("[1]", "Filter")).toThrow("must be a JSON object");
    expect(() => parseJsonDocument("{oops", "Filter")).toThrow("not valid JSON");
  });

  it("flattens documents into columns with _id first", () => {
    const id = new ObjectId("65f000000000000000000001");
    const table = documentsToTable([
      { name: "Ann", _id: id, tags: ["a"] },
      { _id: id, name: "Bob", age: 30 },
    ]);
    expect(table.columns.map((column) => `${column.name}:${column.type}`)).toEqual([
      "_id:objectid",
      "name:string",
      "tags:array",
      "age:number",
    ]);
    expect(table.rows[0]).toEqual(["65f000000000000000000001", "Ann", '["a"]', null]);
  });
});

describe("redis helpers", () => {
  it("parses commands and refuses blocking ones", () => {
    expect(parseRedisCommand('SET greeting "hello world"')).toEqual([
      "SET",
      "greeting",
      "hello world",
    ]);
    expect(() => parseRedisCommand("monitor")).toThrow("cannot be run from the panel");
    expect(() => parseRedisCommand("XREAD BLOCK 0 STREAMS s $")).toThrow("blocks the connection");
    expect(() => parseRedisCommand("   ")).toThrow("Write a command");
  });

  it("renders replies as rows", () => {
    expect(replyToRows("OK")).toEqual({ columns: ["value"], rows: [["OK"]] });
    expect(replyToRows(["a", null])).toEqual({
      columns: ["#", "value"],
      rows: [
        [1, "a"],
        [2, null],
      ],
    });
  });
});

let t: ReturnType<typeof createTestApp>;
let cookie: string | undefined;

beforeEach(async () => {
  t = createTestApp();
  cookie = (await t.setupOwner()).cookie;
});

afterEach(() => {
  t.close();
});

async function createDatabase(engine = "postgres", version = "17", name = "shop-db") {
  const response = await t.request("/api/databases", {
    method: "POST",
    cookie,
    body: { name, engine, version },
  });
  const { database } = (await response.json()) as DatabaseResponse;
  await t.databases.waitForIdle(database.id);
  return database;
}

describe("database data endpoints", () => {
  it("lists tables and browses rows over a local connection", async () => {
    const database = await createDatabase();
    const detail = (await (
      await t.request(`/api/databases/${database.id}`, { cookie })
    ).json()) as DatabaseResponse;
    expect(detail.database.capabilities).toMatchObject({ tables: true, console: "sql" });

    const tables = (await (
      await t.request(`/api/databases/${database.id}/tables`, { cookie })
    ).json()) as TablesResponse;
    expect(tables.tables[0]?.name).toBe("orders");
    expect(t.explorer.connections[0]?.target).toMatchObject({
      host: "127.0.0.1",
      port: database.hostPort,
      username: "shop_db",
      database: "shop_db",
    });

    const browse = await t.request(`/api/databases/${database.id}/browse`, {
      method: "POST",
      cookie,
      body: {
        table: "orders",
        schema: "public",
        filters: [{ column: "id", op: "gt", value: "1" }],
      },
    });
    expect(browse.status).toBe(200);
    expect(((await browse.json()) as BrowseResponse).result.rows).toEqual([[1], [2]]);
    expect(t.explorer.browses[0]).toMatchObject({ page: 1, pageSize: 50, sort: null });
    expect(t.explorer.closed).toBe(2);
  });

  it("runs console queries and records them in the audit log", async () => {
    const database = await createDatabase();
    const response = await t.request(`/api/databases/${database.id}/query`, {
      method: "POST",
      cookie,
      body: { query: "select 1" },
    });
    expect(((await response.json()) as QueryResponse).result.command).toBe("SELECT");

    t.explorer.failQuery = 'relation "nope" does not exist';
    const failed = await t.request(`/api/databases/${database.id}/query`, {
      method: "POST",
      cookie,
      body: { query: "select * from nope" },
    });
    expect(failed.status).toBe(400);
    expect(await failed.text()).toContain('relation \\"nope\\" does not exist');

    const audit = (await (
      await t.request("/api/audit?limit=10", { cookie })
    ).json()) as AuditResponse;
    expect(
      audit.events.filter((event) => event.action === "database.query").map((e) => e.meta),
    ).toContainEqual({ query: "select 1" });
  });

  it("reports stopped and unreachable databases", async () => {
    const database = await createDatabase();
    await t.request(`/api/databases/${database.id}/stop`, { method: "POST", cookie });
    const stopped = await t.request(`/api/databases/${database.id}/tables`, { cookie });
    expect(stopped.status).toBe(409);

    await t.request(`/api/databases/${database.id}/start`, { method: "POST", cookie });
    t.explorer.failConnect = "ECONNREFUSED 127.0.0.1";
    const unreachable = await t.request(`/api/databases/${database.id}/tables`, { cookie });
    expect(unreachable.status).toBe(502);
    expect(await unreachable.text()).toContain("Could not connect: ECONNREFUSED");
  });

  it("browses Redis keys and refuses table browsing for Redis", async () => {
    const database = await createDatabase("redis", "7.4", "cache");
    const keys = (await (
      await t.request(`/api/databases/${database.id}/keys?pattern=session:*`, { cookie })
    ).json()) as RedisKeysResponse;
    expect(keys.result.keys).toEqual([{ key: "session:1", type: "string", ttl: 60 }]);

    const value = (await (
      await t.request(`/api/databases/${database.id}/keys/value?key=session:1`, { cookie })
    ).json()) as RedisValueResponse;
    expect(value.result.rows).toEqual([["hello"]]);

    expect((await t.request(`/api/databases/${database.id}/tables`, { cookie })).status).toBe(400);
    const sqlDatabase = await createDatabase();
    expect((await t.request(`/api/databases/${sqlDatabase.id}/keys`, { cookie })).status).toBe(400);
  });

  it("validates browse input", async () => {
    const database = await createDatabase();
    const response = await t.request(`/api/databases/${database.id}/browse`, {
      method: "POST",
      cookie,
      body: { table: "orders", filters: [{ column: "id", op: "regex", value: "x" }] },
    });
    expect(response.status).toBe(400);
  });
});
