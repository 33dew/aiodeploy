import { z } from "zod";

export type Cell = string | number | boolean | null;

export const FILTER_OPS = [
  "eq",
  "neq",
  "contains",
  "starts",
  "gt",
  "gte",
  "lt",
  "lte",
  "null",
  "notnull",
] as const;
export type FilterOp = (typeof FILTER_OPS)[number];

export const PAGE_SIZES = [25, 50, 100, 200] as const;

const identifierSchema = z.string().min(1).max(256);

export const browseFilterSchema = z.object({
  column: identifierSchema,
  op: z.enum(FILTER_OPS),
  value: z.string().max(10_000).default(""),
});

export const browseSchema = z.object({
  table: identifierSchema,
  schema: identifierSchema.nullable().default(null),
  page: z.number().int().min(1).max(1_000_000).default(1),
  pageSize: z.number().int().min(1).max(200).default(50),
  sort: z
    .object({ column: identifierSchema, direction: z.enum(["asc", "desc"]) })
    .nullable()
    .default(null),
  filters: z.array(browseFilterSchema).max(10).default([]),
  query: z.string().max(20_000).default(""),
});

export const runQuerySchema = z.object({
  query: z.string().trim().min(1, "Write a query first").max(100_000, "Query is too long"),
});

export const redisKeysQuerySchema = z.object({
  pattern: z.string().max(512).default("*"),
  cursor: z.string().regex(/^\d+$/).max(32).default("0"),
});

export const redisValueQuerySchema = z.object({ key: z.string().min(1).max(4096) });

export type BrowseFilter = z.infer<typeof browseFilterSchema>;
export type BrowseInput = z.infer<typeof browseSchema>;
export type BrowseRequest = z.input<typeof browseSchema>;

export type DataTable = {
  schema: string | null;
  name: string;
  kind: "table" | "view" | "collection";
  rows: number | null;
};

export type DataColumn = {
  name: string;
  type: string;
  primaryKey: boolean;
  nullable: boolean;
};

export type BrowseResult = {
  columns: DataColumn[];
  rows: Cell[][];
  total: number | null;
  page: number;
  pageSize: number;
};

export type QueryColumn = { name: string; type: string | null };

export type QueryResult = {
  columns: QueryColumn[];
  rows: Cell[][];
  rowCount: number | null;
  command: string | null;
  truncated: boolean;
  durationMs: number;
};

export type RedisKey = { key: string; type: string; ttl: number | null };

export type RedisKeysResult = { keys: RedisKey[]; cursor: string };

export type RedisValueResult = {
  key: string;
  type: string;
  ttl: number | null;
  length: number | null;
  columns: string[];
  rows: Cell[][];
  truncated: boolean;
};

export type DataCapabilities = {
  tables: boolean;
  columnFilters: boolean;
  jsonFilter: boolean;
  keys: boolean;
  console: "sql" | "mongo" | "redis";
};

export type TablesResponse = { tables: DataTable[] };
export type BrowseResponse = { result: BrowseResult };
export type QueryResponse = { result: QueryResult };
export type RedisKeysResponse = { result: RedisKeysResult };
export type RedisValueResponse = { result: RedisValueResult };
