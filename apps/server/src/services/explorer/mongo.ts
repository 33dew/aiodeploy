import type { BrowseInput, Cell, DataColumn, DataTable } from "@aiodeploy/shared";
import { EJSON } from "bson";
import { type Document, MongoClient } from "mongodb";
import { AppError } from "../../lib/errors.ts";
import { MAX_CELL_CHARS, messageOf, toCell } from "./cells.ts";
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

export function parseJsonDocument(text: string, label: string): Document {
  const trimmed = text.trim();
  if (!trimmed) {
    return {};
  }
  let parsed: unknown;
  try {
    parsed = EJSON.parse(trimmed, { relaxed: true });
  } catch (error) {
    throw new AppError(400, "invalid_json", `${label} is not valid JSON: ${messageOf(error)}`);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new AppError(400, "invalid_json", `${label} must be a JSON object`);
  }
  return parsed as Document;
}

export function mongoCell(value: unknown): Cell {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return toCell(value);
  }
  if (value instanceof Date) {
    return toCell(value);
  }
  const bsonType = (value as { _bsontype?: string })._bsontype;
  if (bsonType === "ObjectId") {
    return (value as { toHexString(): string }).toHexString();
  }
  if (
    bsonType === "Decimal128" ||
    bsonType === "Long" ||
    bsonType === "Int32" ||
    bsonType === "Double"
  ) {
    return String(value);
  }
  const text = EJSON.stringify(value as Document, { relaxed: true });
  return text.length > MAX_CELL_CHARS ? `${text.slice(0, MAX_CELL_CHARS)}…` : text;
}

function typeOf(value: unknown): string {
  if (value === null || value === undefined) {
    return "null";
  }
  if (Array.isArray(value)) {
    return "array";
  }
  if (value instanceof Date) {
    return "date";
  }
  const bsonType = (value as { _bsontype?: string })._bsontype;
  if (bsonType) {
    return bsonType.toLowerCase();
  }
  return typeof value;
}

export function documentsToTable(documents: Document[]): { columns: DataColumn[]; rows: Cell[][] } {
  const names: string[] = [];
  const types = new Map<string, string>();
  for (const document of documents) {
    for (const [key, value] of Object.entries(document)) {
      if (!types.has(key)) {
        names.push(key);
        types.set(key, typeOf(value));
      } else if (types.get(key) === "null" && value !== null) {
        types.set(key, typeOf(value));
      }
    }
  }
  names.sort((a, b) => (a === "_id" ? -1 : b === "_id" ? 1 : 0));
  return {
    columns: names.map((name) => ({
      name,
      type: types.get(name) ?? "mixed",
      primaryKey: name === "_id",
      nullable: true,
    })),
    rows: documents.map((document) => names.map((name) => mongoCell(document[name]))),
  };
}

export async function connectMongo(target: ConnectionTarget): Promise<DataExplorer> {
  const user = encodeURIComponent(target.username);
  const password = encodeURIComponent(target.password);
  const client = new MongoClient(
    `mongodb://${user}:${password}@${target.host}:${target.port}/?authSource=admin&directConnection=true`,
    {
      serverSelectionTimeoutMS: CONNECT_TIMEOUT_MS,
      connectTimeoutMS: CONNECT_TIMEOUT_MS,
      maxPoolSize: 1,
    },
  );
  try {
    await client.connect();
  } catch (error) {
    await client.close().catch(() => undefined);
    throw new ConnectError(messageOf(error));
  }
  const db = client.db(target.database ?? target.username);

  return {
    tables: () =>
      wrap(async (): Promise<DataTable[]> => {
        const collections = await db.listCollections({}, { nameOnly: false }).toArray();
        const result = await Promise.all(
          collections
            .filter((collection) => !collection.name.startsWith("system."))
            .map(async (collection) => ({
              schema: null,
              name: collection.name,
              kind: collection.type === "view" ? ("view" as const) : ("collection" as const),
              rows: await db
                .collection(collection.name)
                .estimatedDocumentCount({ maxTimeMS: 5000 })
                .catch(() => null),
            })),
        );
        return result.sort((a, b) => a.name.localeCompare(b.name));
      }),

    browse: (input: BrowseInput) =>
      wrap(async () => {
        const filter = parseJsonDocument(input.query, "Filter");
        const collection = db.collection(input.table);
        const cursor = collection
          .find(filter, { maxTimeMS: QUERY_TIMEOUT_MS })
          .skip((input.page - 1) * input.pageSize)
          .limit(input.pageSize);
        if (input.sort) {
          cursor.sort({ [input.sort.column]: input.sort.direction === "desc" ? -1 : 1 });
        }
        const documents = await cursor.toArray();
        const total = await collection
          .countDocuments(filter, { maxTimeMS: 10_000 })
          .catch(() => null);
        return {
          ...documentsToTable(documents),
          total,
          page: input.page,
          pageSize: input.pageSize,
        };
      }),

    query: (text: string) =>
      wrap(async () => {
        const started = performance.now();
        const command = parseJsonDocument(text, "Command");
        if (Object.keys(command).length === 0) {
          throw new AppError(400, "invalid_json", 'Write a command, e.g. {"find": "users"}');
        }
        const reply = await db.command(command, { timeoutMS: QUERY_TIMEOUT_MS });
        const batch = (reply.cursor as { firstBatch?: Document[] } | undefined)?.firstBatch;
        const documents = batch ?? [reply];
        const truncated = documents.length > MAX_QUERY_ROWS;
        const table = documentsToTable(documents.slice(0, MAX_QUERY_ROWS));
        return {
          columns: table.columns.map((column) => ({ name: column.name, type: column.type })),
          rows: table.rows,
          rowCount: batch ? batch.length : null,
          command: Object.keys(command)[0] ?? null,
          truncated,
          durationMs: Math.round(performance.now() - started),
        };
      }),

    keys: unsupported,
    value: unsupported,

    async close() {
      await client.close().catch(() => undefined);
    },
  };
}
