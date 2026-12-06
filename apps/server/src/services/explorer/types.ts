import type {
  BrowseInput,
  BrowseResult,
  DatabaseEngine,
  DataCapabilities,
  DataTable,
  QueryResult,
  RedisKeysResult,
  RedisValueResult,
} from "@aiodeploy/shared";

export const MAX_QUERY_ROWS = 1000;
export const CONNECT_TIMEOUT_MS = 5000;
export const QUERY_TIMEOUT_MS = 30_000;

export class QueryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "QueryError";
  }
}

export class ConnectError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConnectError";
  }
}

export type ConnectionTarget = {
  host: string;
  port: number;
  username: string;
  password: string;
  database: string | null;
  version: string;
};

export interface DataExplorer {
  tables(): Promise<DataTable[]>;
  browse(input: BrowseInput): Promise<BrowseResult>;
  query(text: string): Promise<QueryResult>;
  keys(pattern: string, cursor: string): Promise<RedisKeysResult>;
  value(key: string): Promise<RedisValueResult>;
  close(): Promise<void>;
}

export type ExplorerFactory = (
  engine: DatabaseEngine,
  target: ConnectionTarget,
) => Promise<DataExplorer>;

export const CAPABILITIES: Record<DatabaseEngine, DataCapabilities> = {
  postgres: { tables: true, columnFilters: true, jsonFilter: false, keys: false, console: "sql" },
  mysql: { tables: true, columnFilters: true, jsonFilter: false, keys: false, console: "sql" },
  mongodb: { tables: true, columnFilters: false, jsonFilter: true, keys: false, console: "mongo" },
  redis: { tables: false, columnFilters: false, jsonFilter: false, keys: true, console: "redis" },
};

export function unsupported(): never {
  throw new QueryError("This is not available for this database engine");
}
