import type { BrowseInput, DataColumn, DataTable, QueryColumn } from "@aiodeploy/shared";
import pg from "pg";
import Cursor from "pg-cursor";
import { AppError } from "../../lib/errors.ts";
import { messageOf, toCell } from "./cells.ts";
import { buildBrowse, postgresDialect } from "./sql-builder.ts";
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

const RAW_TYPES = new Set([20, 700, 701, 1082, 1083, 1114, 1184, 1186, 1266, 1700]);

const TYPE_NAMES: Record<number, string> = {
  16: "bool",
  17: "bytea",
  18: "char",
  19: "name",
  20: "int8",
  21: "int2",
  23: "int4",
  25: "text",
  26: "oid",
  114: "json",
  700: "float4",
  701: "float8",
  1042: "bpchar",
  1043: "varchar",
  1082: "date",
  1083: "time",
  1114: "timestamp",
  1184: "timestamptz",
  1186: "interval",
  1700: "numeric",
  2950: "uuid",
  3802: "jsonb",
};

const types = {
  getTypeParser: ((oid: number, format?: "text" | "binary") =>
    RAW_TYPES.has(oid)
      ? (value: string) => value
      : pg.types.getTypeParser(oid, format)) as typeof pg.types.getTypeParser,
};

type Field = { name: string; dataTypeID: number };
type CursorResult = { fields: Field[]; command: string | null; rowCount: number | null };

function columnsOf(fields: Field[]): QueryColumn[] {
  return fields.map((field) => ({ name: field.name, type: TYPE_NAMES[field.dataTypeID] ?? null }));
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

function readCursor(cursor: Cursor<unknown[]>, count: number) {
  return new Promise<{ rows: unknown[][]; result: CursorResult }>((resolve, reject) => {
    (
      cursor.read as unknown as (
        rows: number,
        callback: (error: Error | undefined, rows: unknown[][], result: CursorResult) => void,
      ) => void
    )(count, (error, rows, result) => {
      if (error) {
        reject(error);
      } else {
        resolve({ rows, result });
      }
    });
  });
}

export async function connectPostgres(target: ConnectionTarget): Promise<DataExplorer> {
  const client = new pg.Client({
    host: target.host,
    port: target.port,
    user: target.username,
    password: target.password,
    database: target.database ?? target.username,
    connectionTimeoutMillis: CONNECT_TIMEOUT_MS,
    statement_timeout: QUERY_TIMEOUT_MS,
    application_name: "aiodeploy",
    types,
  });
  client.on("error", () => undefined);
  try {
    await client.connect();
  } catch (error) {
    await client.end().catch(() => undefined);
    throw new ConnectError(messageOf(error));
  }

  async function tables(): Promise<DataTable[]> {
    const result = await client.query<{
      schema: string;
      name: string;
      kind: string;
      rows: string | null;
    }>(
      `SELECT n.nspname AS schema, c.relname AS name, c.relkind AS kind,
              CASE WHEN c.reltuples < 0 THEN NULL ELSE c.reltuples::bigint END AS rows
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE c.relkind IN ('r', 'p', 'v', 'm')
          AND n.nspname NOT IN ('pg_catalog', 'information_schema')
          AND n.nspname NOT LIKE 'pg_toast%'
        ORDER BY n.nspname <> 'public', n.nspname, c.relname`,
    );
    return result.rows.map((row) => ({
      schema: row.schema,
      name: row.name,
      kind: row.kind === "v" || row.kind === "m" ? "view" : "table",
      rows: row.rows === null ? null : Number(row.rows),
    }));
  }

  async function describe(schema: string, table: string): Promise<DataColumn[]> {
    const result = await client.query<{
      name: string;
      type: string;
      nullable: boolean;
      pk: boolean;
    }>(
      `SELECT a.attname AS name, format_type(a.atttypid, a.atttypmod) AS type,
              NOT a.attnotnull AS nullable,
              COALESCE((SELECT true FROM pg_index i
                         WHERE i.indrelid = c.oid AND i.indisprimary AND a.attnum = ANY(i.indkey)), false) AS pk
         FROM pg_attribute a
         JOIN pg_class c ON c.oid = a.attrelid
         JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = $1 AND c.relname = $2 AND a.attnum > 0 AND NOT a.attisdropped
        ORDER BY a.attnum`,
      [schema, table],
    );
    return result.rows.map((row) => ({
      name: row.name,
      type: row.type,
      nullable: row.nullable,
      primaryKey: row.pk,
    }));
  }

  async function runScript(text: string, started: number) {
    const results = await client.query({ text, rowMode: "array" } as pg.QueryConfig);
    const list = (Array.isArray(results) ? results : [results]) as pg.QueryResult<unknown[]>[];
    const last = list.at(-1);
    const rows = (last?.rows ?? []) as unknown[][];
    return {
      columns: columnsOf((last?.fields ?? []) as Field[]),
      rows: rows.slice(0, MAX_QUERY_ROWS).map((row) => row.map(toCell)),
      rowCount: last?.rowCount ?? null,
      command: last?.command ?? null,
      truncated: rows.length > MAX_QUERY_ROWS,
      durationMs: Math.round(performance.now() - started),
    };
  }

  return {
    tables: () => wrap(tables),

    browse: (input: BrowseInput) =>
      wrap(async () => {
        const schema = input.schema ?? "public";
        const columns = await describe(schema, input.table);
        if (columns.length === 0) {
          throw new AppError(404, "table_not_found", `Table "${input.table}" does not exist`);
        }
        const target = `${postgresDialect.quote(schema)}.${postgresDialect.quote(input.table)}`;
        const { select, count } = buildBrowse(postgresDialect, target, columns, input);
        const rows = await client.query({
          text: select.text,
          values: select.values,
          rowMode: "array",
        });
        let total: number | null = null;
        try {
          const counted = await client.query<{ total: string }>(count.text, count.values);
          total = Number(counted.rows[0]?.total ?? 0);
        } catch {
          total = null;
        }
        return {
          columns,
          rows: (rows.rows as unknown[][]).map((row) => row.map(toCell)),
          total,
          page: input.page,
          pageSize: input.pageSize,
        };
      }),

    query: (text: string) =>
      wrap(async () => {
        const started = performance.now();
        const cursor = client.query(new Cursor<unknown[]>(text, undefined, { rowMode: "array" }));
        let read: Awaited<ReturnType<typeof readCursor>>;
        try {
          read = await readCursor(cursor, MAX_QUERY_ROWS + 1);
        } catch (error) {
          if (!/multiple commands/i.test(messageOf(error))) {
            throw error;
          }
          return runScript(text, started);
        }
        await cursor.close().catch(() => undefined);
        const { rows, result } = read;
        const truncated = rows.length > MAX_QUERY_ROWS;
        return {
          columns: columnsOf(result.fields ?? []),
          rows: rows.slice(0, MAX_QUERY_ROWS).map((row) => row.map(toCell)),
          rowCount: truncated ? null : (result.rowCount ?? rows.length),
          command: result.command ?? null,
          truncated,
          durationMs: Math.round(performance.now() - started),
        };
      }),

    keys: unsupported,
    value: unsupported,

    async close() {
      await client.end().catch(() => undefined);
    },
  };
}
