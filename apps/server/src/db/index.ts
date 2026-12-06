import Database from "better-sqlite3";
import { type BetterSQLite3Database, drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { migrationsDir } from "../paths.ts";
import * as schema from "./schema.ts";

export type Db = BetterSQLite3Database<typeof schema>;

export type DatabaseHandle = {
  db: Db;
  backup: (destination: string) => Promise<unknown>;
  close: () => void;
};

export function openDatabase(file: string): DatabaseHandle {
  const sqlite = new Database(file);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("busy_timeout = 5000");
  sqlite.pragma("foreign_keys = OFF");
  const db = drizzle({ client: sqlite, schema });
  migrate(db, { migrationsFolder: migrationsDir() });
  sqlite.pragma("foreign_keys = ON");
  return { db, backup: (destination) => sqlite.backup(destination), close: () => sqlite.close() };
}

export { schema };
