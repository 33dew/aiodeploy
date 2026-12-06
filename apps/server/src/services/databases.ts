import {
  type BrowseInput,
  type CreateDatabaseInput,
  type DatabaseCredentials,
  type DatabaseDetail,
  type DatabaseStatus,
  type DatabaseSummary,
  type DockerStatus,
  databaseVersionLabel,
} from "@aiodeploy/shared";
import { and, asc, eq } from "drizzle-orm";
import type { Db } from "../db/index.ts";
import { apps, type DatabaseRow, databaseLinks, databases } from "../db/schema.ts";
import { DockerApiError } from "../docker/client.ts";
import { AppError } from "../lib/errors.ts";
import type { SecretBox } from "../lib/secret-box.ts";
import type {
  DatabaseContainerSpec,
  DatabaseDriver,
  DatabaseState,
} from "../runtime/database-driver.ts";
import type { RuntimeDriver } from "../runtime/types.ts";
import type { AppService } from "./apps.ts";
import { ENGINES, generatePassword, identifierFor } from "./database-engines.ts";
import { credentialsOf, databaseAppEnv, databaseContainerName, envKeysOf } from "./database-env.ts";
import { connectExplorer } from "./explorer/index.ts";
import {
  CAPABILITIES,
  ConnectError,
  type DataExplorer,
  type ExplorerFactory,
  QueryError,
} from "./explorer/types.ts";
import { allocatePort, type PortProbe, probePort } from "./ports.ts";

const SIZE_CACHE_MS = 60_000;

export type DatabaseServiceDeps = {
  db: Db;
  runtime: RuntimeDriver;
  driver: DatabaseDriver;
  secrets: SecretBox;
  apps: AppService;
  probe?: PortProbe;
  explorer?: ExplorerFactory;
  dataHost?: string;
  log?: (message: string) => void;
};

function isUnavailable(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  return code === "ECONNREFUSED" || code === "ENOENT" || code === "EACCES";
}

function toAppError(error: unknown): AppError {
  if (error instanceof AppError) {
    return error;
  }
  if (isUnavailable(error)) {
    return new AppError(503, "docker_unavailable", "Docker is not reachable on this server");
  }
  if (error instanceof DockerApiError) {
    return new AppError(502, "docker_error", error.message);
  }
  return new AppError(
    500,
    "runtime_error",
    error instanceof Error ? error.message : "Runtime error",
  );
}

async function withRuntime<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    throw toAppError(error);
  }
}

export function volumeName(row: Pick<DatabaseRow, "id">): string {
  return `aio-db-${row.id}`;
}

export function computeDatabaseStatus(
  row: DatabaseRow,
  state: DatabaseState | null | undefined,
  provisioning: boolean,
  dockerAvailable: boolean,
): DatabaseStatus {
  if (provisioning) {
    return "creating";
  }
  if (!dockerAvailable) {
    return "unknown";
  }
  if (!state) {
    if (row.lastError) {
      return "failed";
    }
    return row.desiredState === "running" ? "missing" : "stopped";
  }
  if (state.restarting) {
    return "restarting";
  }
  if (state.running) {
    if (state.health === "starting") {
      return "starting";
    }
    return state.health === "unhealthy" ? "unhealthy" : "running";
  }
  if (row.desiredState === "running" && state.exitCode !== 0) {
    return "crashed";
  }
  return "stopped";
}

export function createDatabaseService({
  db,
  runtime,
  driver,
  secrets,
  apps: appService,
  probe = probePort,
  explorer: connect = connectExplorer,
  dataHost = "127.0.0.1",
  log = console.log,
}: DatabaseServiceDeps) {
  const provisioning = new Map<string, Promise<void>>();
  let sizeCache: { at: number; sizes: Map<string, number> } | null = null;

  function findRow(id: string): DatabaseRow {
    const row = db.select().from(databases).where(eq(databases.id, id)).get();
    if (!row) {
      throw new AppError(404, "database_not_found", "Database not found");
    }
    return row;
  }

  function assertIdle(row: DatabaseRow) {
    if (provisioning.has(row.id)) {
      throw new AppError(409, "database_busy", "The database is still being set up");
    }
  }

  function linkedApps(databaseId: string) {
    return db
      .select({ id: apps.id, name: apps.name })
      .from(databaseLinks)
      .innerJoin(apps, eq(databaseLinks.appId, apps.id))
      .where(eq(databaseLinks.databaseId, databaseId))
      .orderBy(asc(apps.name))
      .all();
  }

  function specFor(row: DatabaseRow): DatabaseContainerSpec {
    const engine = ENGINES[row.engine];
    const credentials = credentialsOf(row, secrets);
    return {
      databaseId: row.id,
      container: databaseContainerName(row.name),
      volume: volumeName(row),
      image: row.image,
      env: engine.containerEnv(credentials),
      command: engine.command(row.version),
      healthcheck: engine.healthcheck(row.version, credentials),
      internalPort: engine.port,
      hostPort: row.hostPort,
      dataPath: engine.dataPath,
      memoryMb: row.memoryMb,
    };
  }

  function provision(row: DatabaseRow, pull: boolean): Promise<void> {
    const existing = provisioning.get(row.id);
    if (existing) {
      return existing;
    }
    const promise = (async () => {
      try {
        if (pull || !(await runtime.imageExists(row.image))) {
          await runtime.pullImage(row.image, () => undefined);
        }
        await driver.create(specFor(findRow(row.id)));
        sizeCache = null;
        db.update(databases)
          .set({ lastError: null, updatedAt: Date.now() })
          .where(eq(databases.id, row.id))
          .run();
      } catch (error) {
        const message = toAppError(error).message;
        log(`Database ${row.name} could not be created: ${message}`);
        db.update(databases)
          .set({ lastError: message, updatedAt: Date.now() })
          .where(eq(databases.id, row.id))
          .run();
      } finally {
        provisioning.delete(row.id);
      }
    })();
    provisioning.set(row.id, promise);
    return promise;
  }

  async function sizes(): Promise<Map<string, number>> {
    if (sizeCache && Date.now() - sizeCache.at < SIZE_CACHE_MS) {
      return sizeCache.sizes;
    }
    try {
      const result = await driver.volumeSizes();
      sizeCache = { at: Date.now(), sizes: result };
      return result;
    } catch {
      return sizeCache?.sizes ?? new Map();
    }
  }

  async function stateOf(row: DatabaseRow, docker: DockerStatus): Promise<DatabaseState | null> {
    if (!docker.available) {
      return null;
    }
    try {
      return await driver.inspect(databaseContainerName(row.name));
    } catch {
      return null;
    }
  }

  function summarize(
    row: DatabaseRow,
    state: DatabaseState | null,
    busy: boolean,
    docker: DockerStatus,
    volumeSizes: Map<string, number>,
  ): DatabaseSummary {
    return {
      id: row.id,
      name: row.name,
      engine: row.engine,
      version: row.version,
      versionLabel: databaseVersionLabel(row.engine, row.version),
      status: computeDatabaseStatus(row, state, busy, docker.available),
      error: row.lastError ?? state?.error ?? null,
      containerName: databaseContainerName(row.name),
      internalPort: ENGINES[row.engine].port,
      hostPort: row.hostPort,
      username: row.username,
      databaseName: row.databaseName,
      sizeBytes: volumeSizes.get(volumeName(row)) ?? null,
      memoryMb: row.memoryMb,
      desiredState: row.desiredState,
      apps: linkedApps(row.id),
      envKeys: envKeysOf(row),
      startedAt: state?.running ? state.startedAt : null,
      createdAt: row.createdAt,
    };
  }

  function maskedUrl(row: DatabaseRow, host: string, port: number): string {
    const engine = ENGINES[row.engine];
    const credentials = { ...credentialsOf(row, secrets), password: "••••••••" };
    return engine.url(credentials, host, port);
  }

  async function detail(row: DatabaseRow): Promise<DatabaseDetail> {
    const busy = provisioning.has(row.id);
    const docker = await runtime.status();
    const summary = summarize(row, await stateOf(row, docker), busy, docker, await sizes());
    return {
      ...summary,
      internalUrl: maskedUrl(row, summary.containerName, summary.internalPort),
      externalUrl: maskedUrl(row, "127.0.0.1", row.hostPort),
      capabilities: CAPABILITIES[row.engine],
    };
  }

  async function withExplorer<T>(id: string, task: (explorer: DataExplorer) => Promise<T>) {
    const row = findRow(id);
    assertIdle(row);
    const state = await withRuntime(() => driver.inspect(databaseContainerName(row.name)));
    if (!state?.running) {
      throw new AppError(409, "database_not_running", "Start the database first");
    }
    if (state.health === "starting") {
      throw new AppError(409, "database_starting", "The database is still starting");
    }
    const credentials = credentialsOf(row, secrets);
    let explorer: DataExplorer;
    try {
      explorer = await connect(row.engine, {
        host: dataHost,
        port: row.hostPort,
        username: credentials.username,
        password: credentials.password,
        database: credentials.databaseName,
        version: row.version,
      });
    } catch (error) {
      if (error instanceof ConnectError) {
        throw new AppError(502, "database_unreachable", `Could not connect: ${error.message}`);
      }
      throw error;
    }
    try {
      return await task(explorer);
    } catch (error) {
      if (error instanceof QueryError) {
        throw new AppError(400, "query_failed", error.message);
      }
      throw error;
    } finally {
      await explorer.close();
    }
  }

  function requireCapability(id: string, capability: "tables" | "keys") {
    const row = findRow(id);
    if (!CAPABILITIES[row.engine][capability]) {
      throw new AppError(400, "not_supported", "This is not available for this database engine");
    }
  }

  function refreshLinkedApps(databaseId: string, userId: string | null, appIds?: string[]) {
    const targets = appIds ?? linkedApps(databaseId).map((app) => app.id);
    for (const appId of targets) {
      try {
        appService.applyLinkedEnv(appId, userId);
      } catch (error) {
        log(`Could not redeploy app ${appId}: ${toAppError(error).message}`);
      }
    }
  }

  async function requireDocker() {
    const docker = await runtime.status();
    if (!docker.available) {
      throw new AppError(
        503,
        "docker_unavailable",
        "Databases run in Docker, which is not available on this server",
      );
    }
  }

  return {
    async list(): Promise<DatabaseSummary[]> {
      const docker = await runtime.status();
      const rows = db.select().from(databases).orderBy(asc(databases.name)).all();
      const volumeSizes = rows.length > 0 && docker.available ? await sizes() : new Map();
      return Promise.all(
        rows.map(async (row) => {
          const busy = provisioning.has(row.id);
          return summarize(row, await stateOf(row, docker), busy, docker, volumeSizes);
        }),
      );
    },

    async get(id: string): Promise<DatabaseDetail> {
      return detail(findRow(id));
    },

    async create(input: CreateDatabaseInput, userId: string): Promise<DatabaseDetail> {
      const name = input.name;
      if (db.select({ id: databases.id }).from(databases).where(eq(databases.name, name)).get()) {
        throw new AppError(409, "name_taken", "A database with this name already exists");
      }
      await requireDocker();
      const engine = ENGINES[input.engine];
      const identifier = identifierFor(name);
      const hostPort = await allocatePort(db, probe);
      const row = db
        .insert(databases)
        .values({
          name,
          engine: input.engine,
          version: input.version,
          image: engine.image(input.version),
          username: identifier,
          databaseName: engine.hasDatabaseName ? identifier : null,
          password: secrets.encrypt(generatePassword()),
          rootPassword: engine.needsRootPassword ? secrets.encrypt(generatePassword()) : null,
          hostPort,
          memoryMb: input.memoryMb ?? null,
          createdBy: userId,
        })
        .returning()
        .get();
      void provision(row, true);
      return detail(row);
    },

    async credentials(id: string): Promise<DatabaseCredentials> {
      const row = findRow(id);
      const engine = ENGINES[row.engine];
      const credentials = credentialsOf(row, secrets);
      return {
        password: credentials.password,
        internalUrl: engine.url(credentials, databaseContainerName(row.name), engine.port),
        externalUrl: engine.url(credentials, "127.0.0.1", row.hostPort),
      };
    },

    async start(id: string): Promise<DatabaseDetail> {
      const row = findRow(id);
      assertIdle(row);
      db.update(databases)
        .set({ desiredState: "running", updatedAt: Date.now() })
        .where(eq(databases.id, id))
        .run();
      const state = await withRuntime(() => driver.inspect(databaseContainerName(row.name)));
      if (!state) {
        void provision(findRow(id), false);
      } else if (!state.running) {
        await withRuntime(() => driver.start(databaseContainerName(row.name)));
      }
      return detail(findRow(id));
    },

    async stop(id: string): Promise<DatabaseDetail> {
      const row = findRow(id);
      assertIdle(row);
      db.update(databases)
        .set({ desiredState: "stopped", updatedAt: Date.now() })
        .where(eq(databases.id, id))
        .run();
      await withRuntime(() => driver.stop(databaseContainerName(row.name)));
      return detail(findRow(id));
    },

    async restart(id: string): Promise<DatabaseDetail> {
      const row = findRow(id);
      assertIdle(row);
      db.update(databases)
        .set({ desiredState: "running", updatedAt: Date.now() })
        .where(eq(databases.id, id))
        .run();
      const state = await withRuntime(() => driver.inspect(databaseContainerName(row.name)));
      if (state) {
        await withRuntime(() => driver.restart(databaseContainerName(row.name)));
      } else {
        void provision(findRow(id), false);
      }
      return detail(findRow(id));
    },

    async remove(id: string, userId: string): Promise<DatabaseRow> {
      const row = findRow(id);
      assertIdle(row);
      const appIds = linkedApps(id).map((app) => app.id);
      await withRuntime(() => driver.remove(databaseContainerName(row.name), volumeName(row)));
      db.delete(databases).where(eq(databases.id, id)).run();
      sizeCache = null;
      refreshLinkedApps(id, userId, appIds);
      return row;
    },

    async resetPassword(id: string, userId: string): Promise<DatabaseDetail> {
      const row = findRow(id);
      assertIdle(row);
      const engine = ENGINES[row.engine];
      const next = generatePassword();
      const change = engine.changePassword(row.version, credentialsOf(row, secrets), next);
      if (change.kind === "exec") {
        const state = await withRuntime(() => driver.inspect(databaseContainerName(row.name)));
        if (!state?.running || state.health === "starting") {
          throw new AppError(409, "database_not_running", "Start the database first");
        }
        const result = await withRuntime(() =>
          driver.exec(databaseContainerName(row.name), change.cmd, change.env),
        );
        if (result.exitCode !== 0) {
          const message = (result.stderr || result.stdout).trim().split("\n").pop();
          throw new AppError(
            502,
            "password_reset_failed",
            message ? `Password reset failed: ${message}` : "Password reset failed",
          );
        }
      }
      db.update(databases)
        .set({ password: secrets.encrypt(next), updatedAt: Date.now() })
        .where(eq(databases.id, id))
        .run();
      if (change.kind === "recreate") {
        await provision(findRow(id), false);
        const updated = findRow(id);
        if (updated.lastError) {
          throw new AppError(502, "password_reset_failed", updated.lastError);
        }
      }
      refreshLinkedApps(id, userId);
      return detail(findRow(id));
    },

    async link(id: string, appId: string, userId: string): Promise<DatabaseDetail> {
      const row = findRow(id);
      const app = appService.findApp(appId);
      const existing = db
        .select()
        .from(databaseLinks)
        .where(and(eq(databaseLinks.databaseId, id), eq(databaseLinks.appId, appId)))
        .get();
      if (existing) {
        throw new AppError(
          409,
          "already_linked",
          `${row.name} is already connected to ${app.name}`,
        );
      }
      const keys = new Set(Object.keys(databaseAppEnv(row, secrets)));
      const clash = db
        .select({ database: databases })
        .from(databaseLinks)
        .innerJoin(databases, eq(databaseLinks.databaseId, databases.id))
        .where(eq(databaseLinks.appId, appId))
        .all()
        .find(({ database }) => envKeysOf(database).some((key) => keys.has(key)));
      if (clash) {
        throw new AppError(
          409,
          "env_conflict",
          `${app.name} already uses ${clash.database.name}, which sets the same variables`,
        );
      }
      db.insert(databaseLinks).values({ databaseId: id, appId }).run();
      refreshLinkedApps(id, userId, [appId]);
      return detail(findRow(id));
    },

    async unlink(id: string, appId: string, userId: string): Promise<DatabaseDetail> {
      findRow(id);
      const deleted = db
        .delete(databaseLinks)
        .where(and(eq(databaseLinks.databaseId, id), eq(databaseLinks.appId, appId)))
        .returning()
        .get();
      if (!deleted) {
        throw new AppError(404, "link_not_found", "This app is not connected to the database");
      }
      refreshLinkedApps(id, userId, [appId]);
      return detail(findRow(id));
    },

    tables(id: string) {
      requireCapability(id, "tables");
      return withExplorer(id, (explorer) => explorer.tables());
    },

    browse(id: string, input: BrowseInput) {
      requireCapability(id, "tables");
      return withExplorer(id, (explorer) => explorer.browse(input));
    },

    query(id: string, text: string) {
      return withExplorer(id, (explorer) => explorer.query(text));
    },

    keys(id: string, pattern: string, cursor: string) {
      requireCapability(id, "keys");
      return withExplorer(id, (explorer) => explorer.keys(pattern, cursor));
    },

    value(id: string, key: string) {
      requireCapability(id, "keys");
      return withExplorer(id, (explorer) => explorer.value(key));
    },

    findRow,

    async waitForIdle(id: string): Promise<void> {
      await provisioning.get(id);
    },

    async reconcile(): Promise<void> {
      const docker = await runtime.status();
      if (!docker.available) {
        return;
      }
      const rows = db.select().from(databases).where(eq(databases.desiredState, "running")).all();
      for (const row of rows) {
        try {
          const state = await driver.inspect(databaseContainerName(row.name));
          if (!state) {
            log(`Reconcile: database ${row.name} has no container, recreating`);
            void provision(row, false);
          } else if (!state.running && !state.restarting) {
            log(`Reconcile: starting database ${row.name}`);
            await driver.start(databaseContainerName(row.name));
          }
        } catch (error) {
          log(`Reconcile failed for database ${row.name}: ${toAppError(error).message}`);
        }
      }
    },
  };
}

export type DatabaseService = ReturnType<typeof createDatabaseService>;
