import type { LinkedDatabase } from "@aiodeploy/shared";
import { asc, eq } from "drizzle-orm";
import type { Db } from "../db/index.ts";
import { type DatabaseRow, databaseLinks, databases } from "../db/schema.ts";
import type { SecretBox } from "../lib/secret-box.ts";
import { type DatabaseCredentialSet, ENGINES } from "./database-engines.ts";

export function databaseContainerName(name: string): string {
  return `aio-db-${name}`;
}

export function credentialsOf(row: DatabaseRow, secrets: SecretBox): DatabaseCredentialSet {
  return {
    username: row.username,
    password: secrets.decrypt(row.password),
    databaseName: row.databaseName,
    rootPassword: row.rootPassword ? secrets.decrypt(row.rootPassword) : null,
  };
}

export function databaseAppEnv(row: DatabaseRow, secrets: SecretBox): Record<string, string> {
  const engine = ENGINES[row.engine];
  return engine.appEnv(credentialsOf(row, secrets), databaseContainerName(row.name), engine.port);
}

export function envKeysOf(row: DatabaseRow): string[] {
  const engine = ENGINES[row.engine];
  const placeholder = { username: "", password: "", databaseName: "", rootPassword: null };
  return Object.keys(engine.appEnv(placeholder, "", engine.port));
}

export function linkedDatabaseRows(db: Db, appId: string): DatabaseRow[] {
  return db
    .select({ database: databases })
    .from(databaseLinks)
    .innerJoin(databases, eq(databaseLinks.databaseId, databases.id))
    .where(eq(databaseLinks.appId, appId))
    .orderBy(asc(databaseLinks.createdAt))
    .all()
    .map((row) => row.database);
}

export function linkedEnv(db: Db, secrets: SecretBox, appId: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const row of linkedDatabaseRows(db, appId)) {
    Object.assign(env, databaseAppEnv(row, secrets));
  }
  return env;
}

export function linkedDatabases(db: Db, appId: string): LinkedDatabase[] {
  return linkedDatabaseRows(db, appId).map((row) => ({
    id: row.id,
    name: row.name,
    engine: row.engine,
    envKeys: envKeysOf(row),
  }));
}
