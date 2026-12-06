import { z } from "zod";
import { appNameSchema } from "./apps.ts";
import type { DataCapabilities } from "./database-data.ts";

export const DATABASE_ENGINES = ["postgres", "mysql", "redis", "mongodb"] as const;
export type DatabaseEngine = (typeof DATABASE_ENGINES)[number];

export type DatabaseVersionOption = { id: string; label: string };

export const DATABASE_VERSIONS: Record<DatabaseEngine, readonly DatabaseVersionOption[]> = {
  postgres: [
    { id: "17", label: "PostgreSQL 17" },
    { id: "16", label: "PostgreSQL 16" },
    { id: "15", label: "PostgreSQL 15" },
  ],
  mysql: [
    { id: "8.4", label: "MySQL 8.4 LTS" },
    { id: "mariadb-11", label: "MariaDB 11" },
  ],
  redis: [
    { id: "7.4", label: "Redis 7.4" },
    { id: "valkey-8", label: "Valkey 8" },
  ],
  mongodb: [
    { id: "8.0", label: "MongoDB 8.0" },
    { id: "7.0", label: "MongoDB 7.0" },
  ],
};

export const DATABASE_STATUSES = [
  "creating",
  "starting",
  "running",
  "unhealthy",
  "restarting",
  "stopped",
  "crashed",
  "missing",
  "failed",
  "unknown",
] as const;
export type DatabaseStatus = (typeof DATABASE_STATUSES)[number];

export function databaseVersionLabel(engine: DatabaseEngine, version: string): string {
  return DATABASE_VERSIONS[engine].find((option) => option.id === version)?.label ?? version;
}

export const createDatabaseSchema = z
  .object({
    name: appNameSchema,
    engine: z.enum(DATABASE_ENGINES),
    version: z.string().trim().min(1, "Pick a version"),
    memoryMb: z.number().int().min(64).max(1_048_576).nullable().default(null),
  })
  .superRefine((value, ctx) => {
    if (!DATABASE_VERSIONS[value.engine].some((option) => option.id === value.version)) {
      ctx.addIssue({ code: "custom", path: ["version"], message: "Unsupported version" });
    }
  });

export const linkDatabaseSchema = z.object({ appId: z.uuid("Pick an app") });

export type CreateDatabaseInput = z.input<typeof createDatabaseSchema>;
export type LinkDatabaseInput = z.infer<typeof linkDatabaseSchema>;

export type DatabaseAppRef = { id: string; name: string };

export type DatabaseSummary = {
  id: string;
  name: string;
  engine: DatabaseEngine;
  version: string;
  versionLabel: string;
  status: DatabaseStatus;
  error: string | null;
  containerName: string;
  internalPort: number;
  hostPort: number;
  username: string;
  databaseName: string | null;
  sizeBytes: number | null;
  memoryMb: number | null;
  desiredState: "running" | "stopped";
  apps: DatabaseAppRef[];
  envKeys: string[];
  startedAt: number | null;
  createdAt: number;
};

export type DatabaseDetail = DatabaseSummary & {
  internalUrl: string;
  externalUrl: string;
  capabilities: DataCapabilities;
};

export type DatabaseCredentials = {
  password: string;
  internalUrl: string;
  externalUrl: string;
};

export type LinkedDatabase = {
  id: string;
  name: string;
  engine: DatabaseEngine;
  envKeys: string[];
};

export type DatabasesResponse = { databases: DatabaseSummary[] };
export type DatabaseResponse = { database: DatabaseDetail };
export type DatabaseCredentialsResponse = { credentials: DatabaseCredentials };
