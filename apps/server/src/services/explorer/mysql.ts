import type { BrowseInput, DataColumn, DataTable, QueryColumn } from "@aiodeploy/shared";
import mysql, { type Connection, type FieldPacket, type ResultSetHeader } from "mysql2";
import { AppError } from "../../lib/errors.ts";
import { messageOf, toCell } from "./cells.ts";
import { buildBrowse, mysqlDialect } from "./sql-builder.ts";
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

function run<T>(connection: Connection, sql: string, values: unknown[] = [], asArray = false) {
  return new Promise<T>((resolve, reject) => {
    connection.query(
      { sql, values, rowsAsArray: asArray, timeout: QUERY_TIMEOUT_MS },
      (error, rows) => (error ? reject(error) : resolve(rows as T)),
    );
  });
}

function typeName(field: FieldPacket): string | null {
  const type = (field as FieldPacket & { type?: number }).type;
  if (type === undefined) {
    return null;
  }
  const entry = Object.entries(mysql.Types).find(([, code]) => code === type);
  return entry ? entry[0].toLowerCase() : null;
}

export async function connectMysql(target: ConnectionTarget): Promise<DataExplorer> {
  const connection = mysql.createConnection({
    host: target.host,
    port: target.port,
    user: target.username,
    password: target.password,
    database: target.database ?? undefined,
    connectTimeout: CONNECT_TIMEOUT_MS,
    dateStrings: true,
    supportBigNumbers: true,
    bigNumberStrings: true,
    decimalNumbers: false,
    multipleStatements: false,
    allowPublicKeyRetrieval: target.host === "127.0.0.1",
  });
  connection.on("error", () => undefined);
  try {
    await new Promise<void>((resolve, reject) =>
      connection.connect((error) => (error ? reject(error) : resolve())),
    );
  } catch (error) {
    connection.destroy();
    throw new ConnectError(messageOf(error));
  }

  async function describe(table: string): Promise<DataColumn[]> {
    const rows = await run<{ name: string; type: string; nullable: string; columnKey: string }[]>(
      connection,
      `SELECT COLUMN_NAME AS name, COLUMN_TYPE AS type, IS_NULLABLE AS nullable, COLUMN_KEY AS columnKey
         FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?
        ORDER BY ORDINAL_POSITION`,
      [table],
    );
    return rows.map((row) => ({
      name: row.name,
      type: row.type,
      nullable: row.nullable === "YES",
      primaryKey: row.columnKey === "PRI",
    }));
  }

  function stream(text: string) {
    return new Promise<{
      fields: FieldPacket[];
      rows: unknown[][];
      header: ResultSetHeader | null;
      truncated: boolean;
    }>((resolve, reject) => {
      let fields: FieldPacket[] = [];
      const rows: unknown[][] = [];
      let header: ResultSetHeader | null = null;
      let done = false;
      const query = connection.query({ sql: text, rowsAsArray: true, timeout: QUERY_TIMEOUT_MS });
      query.on("fields", (received: FieldPacket[] | undefined) => {
        fields = received ?? [];
      });
      query.on("result", (row: unknown) => {
        if (done) {
          return;
        }
        if (Array.isArray(row)) {
          rows.push(row);
          if (rows.length > MAX_QUERY_ROWS) {
            done = true;
            connection.pause();
            resolve({ fields, rows, header, truncated: true });
          }
        } else {
          header = row as ResultSetHeader;
        }
      });
      query.on("error", (error: Error) => {
        if (!done) {
          done = true;
          reject(error);
        }
      });
      query.on("end", () => {
        if (!done) {
          done = true;
          resolve({ fields, rows, header, truncated: false });
        }
      });
    });
  }

  return {
    tables: () =>
      wrap(async (): Promise<DataTable[]> => {
        const rows = await run<{ name: string; kind: string; rows: string | null }[]>(
          connection,
          `SELECT TABLE_NAME AS name, TABLE_TYPE AS kind, TABLE_ROWS AS \`rows\`
             FROM information_schema.TABLES
            WHERE TABLE_SCHEMA = DATABASE()
            ORDER BY TABLE_NAME`,
        );
        return rows.map((row) => ({
          schema: null,
          name: row.name,
          kind: row.kind === "VIEW" ? "view" : "table",
          rows: row.rows === null ? null : Number(row.rows),
        }));
      }),

    browse: (input: BrowseInput) =>
      wrap(async () => {
        const columns = await describe(input.table);
        if (columns.length === 0) {
          throw new AppError(404, "table_not_found", `Table "${input.table}" does not exist`);
        }
        const { select, count } = buildBrowse(
          mysqlDialect,
          mysqlDialect.quote(input.table),
          columns,
          input,
        );
        const rows = await run<unknown[][]>(connection, select.text, select.values, true);
        let total: number | null = null;
        try {
          const counted = await run<{ total: string | number }[]>(
            connection,
            count.text,
            count.values,
          );
          total = Number(counted[0]?.total ?? 0);
        } catch {
          total = null;
        }
        return {
          columns,
          rows: rows.map((row) => row.map(toCell)),
          total,
          page: input.page,
          pageSize: input.pageSize,
        };
      }),

    query: (text: string) =>
      wrap(async () => {
        const started = performance.now();
        const result = await stream(text);
        const columns: QueryColumn[] = result.fields.map((field) => ({
          name: field.name,
          type: typeName(field),
        }));
        const command = text.trim().split(/\s+/)[0]?.toUpperCase() ?? null;
        return {
          columns,
          rows: result.rows.slice(0, MAX_QUERY_ROWS).map((row) => row.map(toCell)),
          rowCount: result.truncated
            ? null
            : result.header
              ? result.header.affectedRows
              : result.rows.length,
          command,
          truncated: result.truncated,
          durationMs: Math.round(performance.now() - started),
        };
      }),

    keys: unsupported,
    value: unsupported,

    async close() {
      connection.destroy();
    },
  };
}
