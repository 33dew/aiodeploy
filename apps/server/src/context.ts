import type { Config } from "./config.ts";
import type { Db } from "./db/index.ts";
import type { Session, User } from "./db/schema.ts";
import type { SecretBox } from "./lib/secret-box.ts";
import type { SystemMonitor } from "./lib/system-monitor.ts";
import type { RuntimeDriver } from "./runtime/types.ts";
import type { AppService } from "./services/apps.ts";
import type { BackupService } from "./services/database-backups.ts";
import type { DatabaseService } from "./services/databases.ts";
import type { DomainService } from "./services/domains.ts";
import type { FileService } from "./services/files.ts";
import type { UpdateChecker } from "./services/updates.ts";
import type { Workspace } from "./services/workspace.ts";

export type AppDeps = {
  db: Db;
  config: Config;
  setupToken: { current: string | null };
  monitor: SystemMonitor;
  secrets: SecretBox;
  driver: RuntimeDriver;
  apps: AppService;
  databases: DatabaseService;
  backups: BackupService;
  domains: DomainService;
  files: FileService;
  workspace: Workspace;
  updates: UpdateChecker;
};

export type AppEnv = {
  Variables: {
    auth: { user: User; session: Session; token: string } | null;
  };
};
