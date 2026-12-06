import type { Config } from "./config.ts";
import type { Db } from "./db/index.ts";
import type { Session, User } from "./db/schema.ts";
import type { SystemMonitor } from "./lib/system-monitor.ts";
import type { RuntimeDriver } from "./runtime/types.ts";
import type { AppService } from "./services/apps.ts";
import type { DomainService } from "./services/domains.ts";
import type { FileService } from "./services/files.ts";
import type { Workspace } from "./services/workspace.ts";

export type AppDeps = {
  db: Db;
  config: Config;
  setupToken: { current: string | null };
  monitor: SystemMonitor;
  driver: RuntimeDriver;
  apps: AppService;
  domains: DomainService;
  files: FileService;
  workspace: Workspace;
};

export type AppEnv = {
  Variables: {
    auth: { user: User; session: Session; token: string } | null;
  };
};
