import {
  type APP_PERMISSIONS,
  APP_TEMPLATES,
  BACKUP_SCHEDULES,
  BACKUP_STATUSES,
  BACKUP_TRIGGERS,
  CERT_STATUSES,
  DATABASE_ENGINES,
  DEPLOYMENT_STATUSES,
  DEPLOYMENT_TRIGGERS,
  DESIRED_STATES,
  DNS_STATUSES,
  DOMAIN_KINDS,
  INVITE_ROLES,
  ROLES,
  RUN_MODES,
  SOURCE_TYPES,
} from "@aiodeploy/shared";
import { index, integer, primaryKey, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const users = sqliteTable("users", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  username: text("username").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: text("role", { enum: ROLES }).notNull(),
  createdAt: integer("created_at", { mode: "number" })
    .notNull()
    .$defaultFn(() => Date.now()),
  lastLoginAt: integer("last_login_at", { mode: "number" }),
  totpSecret: text("totp_secret"),
  totpEnabledAt: integer("totp_enabled_at", { mode: "number" }),
  totpLastStep: integer("totp_last_step"),
  recoveryCodes: text("recovery_codes", { mode: "json" }).$type<string[]>().notNull().default([]),
});

export const sessions = sqliteTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: integer("created_at", { mode: "number" }).notNull(),
    expiresAt: integer("expires_at", { mode: "number" }).notNull(),
    persistent: integer("persistent", { mode: "boolean" }).notNull().default(true),
    ip: text("ip"),
    userAgent: text("user_agent"),
  },
  (table) => [index("sessions_user_id_idx").on(table.userId)],
);

export const auditLog = sqliteTable(
  "audit_log",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: text("user_id").references(() => users.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    target: text("target"),
    meta: text("meta", { mode: "json" }).$type<Record<string, unknown>>(),
    ip: text("ip"),
    createdAt: integer("created_at", { mode: "number" })
      .notNull()
      .$defaultFn(() => Date.now()),
  },
  (table) => [index("audit_log_created_at_idx").on(table.createdAt)],
);

export type User = typeof users.$inferSelect;
export type Session = typeof sessions.$inferSelect;

export const apps = sqliteTable("apps", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  name: text("name").notNull().unique(),
  template: text("template", { enum: APP_TEMPLATES }).notNull(),
  runtime: text("runtime", { enum: RUN_MODES }).notNull().default("docker"),
  sourceType: text("source_type", { enum: SOURCE_TYPES }).notNull().default("image"),
  image: text("image").notNull(),
  gitUrl: text("git_url"),
  gitBranch: text("git_branch"),
  gitToken: text("git_token"),
  rootDir: text("root_dir").notNull().default(""),
  sourceUpdatedAt: integer("source_updated_at", { mode: "number" }),
  command: text("command"),
  internalPort: integer("internal_port"),
  hostPort: integer("host_port").unique(),
  memoryMb: integer("memory_mb"),
  cpus: real("cpus"),
  autoRestart: integer("auto_restart", { mode: "boolean" }).notNull().default(true),
  desiredState: text("desired_state", { enum: DESIRED_STATES }).notNull().default("running"),
  createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: integer("created_at", { mode: "number" })
    .notNull()
    .$defaultFn(() => Date.now()),
  updatedAt: integer("updated_at", { mode: "number" })
    .notNull()
    .$defaultFn(() => Date.now()),
});

export const appEnv = sqliteTable(
  "app_env",
  {
    appId: text("app_id")
      .notNull()
      .references(() => apps.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    value: text("value").notNull(),
    position: integer("position").notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.appId, table.key] })],
);

export const deployments = sqliteTable(
  "deployments",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    appId: text("app_id")
      .notNull()
      .references(() => apps.id, { onDelete: "cascade" }),
    status: text("status", { enum: DEPLOYMENT_STATUSES }).notNull().default("pending"),
    trigger: text("trigger", { enum: DEPLOYMENT_TRIGGERS }).notNull(),
    image: text("image").notNull(),
    imageRef: text("image_ref"),
    commitSha: text("commit_sha"),
    commitMessage: text("commit_message"),
    commitAuthor: text("commit_author"),
    rollbackOf: text("rollback_of"),
    log: text("log").notNull().default(""),
    triggeredBy: text("triggered_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: integer("created_at", { mode: "number" })
      .notNull()
      .$defaultFn(() => Date.now()),
    finishedAt: integer("finished_at", { mode: "number" }),
  },
  (table) => [index("deployments_app_created_idx").on(table.appId, table.createdAt)],
);

export type App = typeof apps.$inferSelect;
export type DeploymentRow = typeof deployments.$inferSelect;

export const domains = sqliteTable(
  "domains",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    hostname: text("hostname").notNull().unique(),
    kind: text("kind", { enum: DOMAIN_KINDS }).notNull().default("app"),
    appId: text("app_id").references(() => apps.id, { onDelete: "cascade" }),
    createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: integer("created_at", { mode: "number" })
      .notNull()
      .$defaultFn(() => Date.now()),
    dnsStatus: text("dns_status", { enum: DNS_STATUSES }).notNull().default("unknown"),
    dnsAddresses: text("dns_addresses", { mode: "json" }).$type<string[]>().notNull().default([]),
    dnsCheckedAt: integer("dns_checked_at", { mode: "number" }),
    certStatus: text("cert_status", { enum: CERT_STATUSES }).notNull().default("unknown"),
    certIssuer: text("cert_issuer"),
    certExpiresAt: integer("cert_expires_at", { mode: "number" }),
    certError: text("cert_error"),
    certCheckedAt: integer("cert_checked_at", { mode: "number" }),
  },
  (table) => [index("domains_app_id_idx").on(table.appId)],
);

export type DomainRow = typeof domains.$inferSelect;

export const databases = sqliteTable("databases", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  name: text("name").notNull().unique(),
  engine: text("engine", { enum: DATABASE_ENGINES }).notNull(),
  version: text("version").notNull(),
  image: text("image").notNull(),
  username: text("username").notNull(),
  databaseName: text("database_name"),
  password: text("password").notNull(),
  rootPassword: text("root_password"),
  hostPort: integer("host_port").notNull().unique(),
  memoryMb: integer("memory_mb"),
  desiredState: text("desired_state", { enum: DESIRED_STATES }).notNull().default("running"),
  lastError: text("last_error"),
  backupSchedule: text("backup_schedule", { enum: BACKUP_SCHEDULES }).notNull().default("daily"),
  backupHour: integer("backup_hour").notNull().default(3),
  backupKeep: integer("backup_keep").notNull().default(7),
  createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: integer("created_at", { mode: "number" })
    .notNull()
    .$defaultFn(() => Date.now()),
  updatedAt: integer("updated_at", { mode: "number" })
    .notNull()
    .$defaultFn(() => Date.now()),
});

export const databaseLinks = sqliteTable(
  "database_links",
  {
    databaseId: text("database_id")
      .notNull()
      .references(() => databases.id, { onDelete: "cascade" }),
    appId: text("app_id")
      .notNull()
      .references(() => apps.id, { onDelete: "cascade" }),
    createdAt: integer("created_at", { mode: "number" })
      .notNull()
      .$defaultFn(() => Date.now()),
  },
  (table) => [
    primaryKey({ columns: [table.databaseId, table.appId] }),
    index("database_links_app_id_idx").on(table.appId),
  ],
);

export type DatabaseRow = typeof databases.$inferSelect;

export const databaseBackups = sqliteTable(
  "database_backups",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    databaseId: text("database_id")
      .notNull()
      .references(() => databases.id, { onDelete: "cascade" }),
    fileName: text("file_name").notNull(),
    sizeBytes: integer("size_bytes"),
    status: text("status", { enum: BACKUP_STATUSES }).notNull().default("running"),
    trigger: text("trigger", { enum: BACKUP_TRIGGERS }).notNull(),
    error: text("error"),
    createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: integer("created_at", { mode: "number" })
      .notNull()
      .$defaultFn(() => Date.now()),
    finishedAt: integer("finished_at", { mode: "number" }),
  },
  (table) => [index("database_backups_database_id_idx").on(table.databaseId, table.createdAt)],
);

export type DatabaseBackupRow = typeof databaseBackups.$inferSelect;

export const invites = sqliteTable("invites", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  tokenHash: text("token_hash").notNull().unique(),
  token: text("token").notNull(),
  role: text("role", { enum: INVITE_ROLES }).notNull(),
  permissions: text("permissions", { mode: "json" })
    .$type<Record<string, (typeof APP_PERMISSIONS)[number][]>>()
    .notNull()
    .default({}),
  createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: integer("created_at", { mode: "number" })
    .notNull()
    .$defaultFn(() => Date.now()),
  expiresAt: integer("expires_at", { mode: "number" }).notNull(),
  usedAt: integer("used_at", { mode: "number" }),
  usedBy: text("used_by").references(() => users.id, { onDelete: "set null" }),
});

export type InviteRow = typeof invites.$inferSelect;

export const appPermissions = sqliteTable(
  "app_permissions",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    appId: text("app_id")
      .notNull()
      .references(() => apps.id, { onDelete: "cascade" }),
    permissions: text("permissions", { mode: "json" })
      .$type<(typeof APP_PERMISSIONS)[number][]>()
      .notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.appId] }),
    index("app_permissions_app_id_idx").on(table.appId),
  ],
);
