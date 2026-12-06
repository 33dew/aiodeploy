import { createReadStream, createWriteStream, type WriteStream } from "node:fs";
import { mkdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { Writable } from "node:stream";
import { finished, pipeline } from "node:stream/promises";
import { setTimeout as delay } from "node:timers/promises";
import { createGunzip, createGzip, type Gzip } from "node:zlib";
import type {
  BackupActivity,
  BackupSettings,
  BackupsResponse,
  BackupTrigger,
  DatabaseBackup,
} from "@aiodeploy/shared";
import { and, desc, eq, gte } from "drizzle-orm";
import type { Db } from "../db/index.ts";
import {
  type DatabaseBackupRow,
  type DatabaseRow,
  databaseBackups,
  databases,
  users,
} from "../db/schema.ts";
import { AppError } from "../lib/errors.ts";
import type { SecretBox } from "../lib/secret-box.ts";
import type { DatabaseDriver } from "../runtime/database-driver.ts";
import { ENGINES } from "./database-engines.ts";
import { credentialsOf, databaseContainerName } from "./database-env.ts";
import { volumeName } from "./databases.ts";

const HOUR_MS = 60 * 60 * 1000;
const FAILED_RETENTION_MS = 7 * 24 * HOUR_MS;
const PRE_RESTORE_KEEP = 3;
const READY_ATTEMPTS = 60;
const READY_POLL_MS = 1000;

export type BackupServiceDeps = {
  db: Db;
  driver: DatabaseDriver;
  secrets: SecretBox;
  directory: string;
  now?: () => number;
  log?: (message: string) => void;
};

type Job = { kind: Exclude<BackupActivity, null>; promise: Promise<unknown> };

function lastLines(text: string): string {
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  return lines.slice(-3).join(" ").slice(0, 500);
}

function stamp(time: number): string {
  return new Date(time).toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function slotAt(time: number, hour: number, dayOffset: number): number {
  const date = new Date(time);
  date.setDate(date.getDate() + dayOffset);
  date.setHours(hour, 0, 0, 0);
  return date.getTime();
}

function discard(): Writable {
  return new Writable({
    write(_chunk, _encoding, callback) {
      callback();
    },
  });
}

export function createBackupService({
  db,
  driver,
  secrets,
  directory,
  now = Date.now,
  log = console.log,
}: BackupServiceDeps) {
  const jobs = new Map<string, Job>();

  function findDatabase(id: string): DatabaseRow {
    const row = db.select().from(databases).where(eq(databases.id, id)).get();
    if (!row) {
      throw new AppError(404, "database_not_found", "Database not found");
    }
    return row;
  }

  function findBackup(databaseId: string, backupId: string): DatabaseBackupRow {
    const row = db
      .select()
      .from(databaseBackups)
      .where(and(eq(databaseBackups.id, backupId), eq(databaseBackups.databaseId, databaseId)))
      .get();
    if (!row) {
      throw new AppError(404, "backup_not_found", "Backup not found");
    }
    return row;
  }

  function pathOf(backup: Pick<DatabaseBackupRow, "databaseId" | "fileName">): string {
    return join(directory, backup.databaseId, backup.fileName);
  }

  function toBackup(row: DatabaseBackupRow, createdBy: string | null): DatabaseBackup {
    return {
      id: row.id,
      fileName: row.fileName,
      sizeBytes: row.sizeBytes,
      status: row.status,
      trigger: row.trigger,
      error: row.error,
      createdBy,
      createdAt: row.createdAt,
      finishedAt: row.finishedAt,
    };
  }

  function describe(backupId: string): DatabaseBackup {
    const row = db
      .select({ backup: databaseBackups, username: users.username })
      .from(databaseBackups)
      .leftJoin(users, eq(databaseBackups.createdBy, users.id))
      .where(eq(databaseBackups.id, backupId))
      .get();
    if (!row) {
      throw new AppError(404, "backup_not_found", "Backup not found");
    }
    return toBackup(row.backup, row.username);
  }

  function assertIdle(databaseId: string) {
    const job = jobs.get(databaseId);
    if (job) {
      throw new AppError(
        409,
        "backup_busy",
        job.kind === "restore" ? "A restore is in progress" : "A backup is in progress",
      );
    }
  }

  async function requireRunning(row: DatabaseRow) {
    const state = await driver.inspect(databaseContainerName(row.name)).catch(() => null);
    if (!state?.running) {
      throw new AppError(409, "database_not_running", "Start the database first");
    }
    if (state.health === "starting") {
      throw new AppError(409, "database_starting", "The database is still starting");
    }
  }

  async function dump(row: DatabaseRow, backup: DatabaseBackupRow): Promise<DatabaseBackupRow> {
    const definition = ENGINES[row.engine].backup;
    const command = definition.dump(row.version, credentialsOf(row, secrets));
    const path = pathOf(backup);
    let file: WriteStream | null = null;
    let gzip: Gzip | null = null;
    try {
      await mkdir(join(directory, row.id), { recursive: true, mode: 0o700 });
      file = createWriteStream(path, { mode: 0o600 });
      const written = finished(file);
      written.catch(() => undefined);
      gzip = definition.gzip ? createGzip() : null;
      gzip?.pipe(file);
      const sink = gzip ?? file;
      const result = await driver.execToStream(
        databaseContainerName(row.name),
        command.cmd,
        command.env,
        sink,
      );
      sink.end();
      await written;
      if (result.exitCode !== 0) {
        throw new Error(lastLines(result.stderr) || `Dump exited with code ${result.exitCode}`);
      }
      const { size } = await stat(path);
      if (size === 0) {
        throw new Error("The dump is empty");
      }
      return db
        .update(databaseBackups)
        .set({ status: "succeeded", sizeBytes: size, finishedAt: now() })
        .where(eq(databaseBackups.id, backup.id))
        .returning()
        .get();
    } catch (error) {
      gzip?.destroy();
      file?.destroy();
      await rm(path, { force: true });
      const message = messageOf(error);
      log(`Backup of ${row.name} failed: ${message}`);
      return db
        .update(databaseBackups)
        .set({ status: "failed", error: message, finishedAt: now() })
        .where(eq(databaseBackups.id, backup.id))
        .returning()
        .get();
    }
  }

  function insertBackup(
    row: DatabaseRow,
    trigger: BackupTrigger,
    userId: string | null,
  ): DatabaseBackupRow {
    const id = crypto.randomUUID();
    const extension = ENGINES[row.engine].backup.extension;
    return db
      .insert(databaseBackups)
      .values({
        id,
        databaseId: row.id,
        fileName: `${stamp(now())}-${id.slice(0, 8)}.${extension}`,
        trigger,
        createdBy: userId,
        createdAt: now(),
      })
      .returning()
      .get();
  }

  function track<T>(databaseId: string, kind: Job["kind"], task: () => Promise<T>): Promise<T> {
    const promise = task().finally(() => jobs.delete(databaseId));
    jobs.set(databaseId, { kind, promise });
    return promise;
  }

  async function removeBackupRow(backup: DatabaseBackupRow) {
    await rm(pathOf(backup), { force: true });
    db.delete(databaseBackups).where(eq(databaseBackups.id, backup.id)).run();
  }

  async function prune(row: DatabaseRow) {
    const all = db
      .select()
      .from(databaseBackups)
      .where(eq(databaseBackups.databaseId, row.id))
      .orderBy(desc(databaseBackups.createdAt))
      .all();
    const limits: Partial<Record<BackupTrigger, number>> = {
      scheduled: row.backupKeep,
      "pre-restore": PRE_RESTORE_KEEP,
    };
    for (const [trigger, keep] of Object.entries(limits)) {
      const succeeded = all.filter(
        (backup) => backup.trigger === trigger && backup.status === "succeeded",
      );
      for (const backup of succeeded.slice(keep)) {
        await removeBackupRow(backup);
      }
    }
    const staleFailed = all.filter(
      (backup) =>
        backup.trigger !== "manual" &&
        backup.status === "failed" &&
        backup.createdAt < now() - FAILED_RETENTION_MS,
    );
    for (const backup of staleFailed) {
      await removeBackupRow(backup);
    }
  }

  function currentSlot(row: DatabaseRow): number {
    const today = slotAt(now(), row.backupHour, 0);
    return today <= now() ? today : slotAt(now(), row.backupHour, -1);
  }

  function nextRunAt(row: DatabaseRow): number | null {
    if (row.backupSchedule === "off") {
      return null;
    }
    const today = slotAt(now(), row.backupHour, 0);
    return today > now() ? today : slotAt(now(), row.backupHour, 1);
  }

  async function waitUntilReady(container: string) {
    for (let attempt = 0; attempt < READY_ATTEMPTS; attempt++) {
      const state = await driver.inspect(container).catch(() => null);
      if (state?.running && state.health !== "starting") {
        return;
      }
      await delay(READY_POLL_MS);
    }
  }

  async function prepareUpload(path: string, gzip: boolean) {
    if (!gzip) {
      const { size } = await stat(path);
      return { path, size, cleanup: async () => undefined };
    }
    const plain = `${path}.restore`;
    await pipeline(
      createReadStream(path),
      createGunzip(),
      createWriteStream(plain, { mode: 0o600 }),
    );
    const { size } = await stat(plain);
    return { path: plain, size, cleanup: () => rm(plain, { force: true }) };
  }

  async function restoreFile(row: DatabaseRow, backup: DatabaseBackupRow) {
    const definition = ENGINES[row.engine].backup;
    const container = databaseContainerName(row.name);
    const extension = definition.gzip
      ? definition.extension.replace(/\.gz$/, "")
      : definition.extension;
    const uploadName = `aio-restore.${extension}`;
    const plan = definition.restore(row.version, credentialsOf(row, secrets), `/tmp/${uploadName}`);
    const upload = await prepareUpload(pathOf(backup), definition.gzip);
    try {
      if (plan.kind === "volume") {
        await driver.stop(container);
        try {
          const result = await driver.runVolumeTask({
            databaseId: row.id,
            image: row.image,
            volume: volumeName(row),
            dataPath: ENGINES[row.engine].dataPath,
            file: { name: plan.fileName, source: createReadStream(upload.path), size: upload.size },
            script: plan.script,
          });
          if (result.exitCode !== 0) {
            throw new Error(lastLines(result.stderr) || `Exited with code ${result.exitCode}`);
          }
        } finally {
          await driver.start(container);
        }
        await waitUntilReady(container);
        return;
      }
      await driver.upload(container, "/tmp", {
        name: uploadName,
        source: createReadStream(upload.path),
        size: upload.size,
      });
      try {
        const result = await driver.execToStream(container, plan.cmd, plan.env, discard());
        if (result.exitCode !== 0) {
          throw new Error(lastLines(result.stderr) || `Exited with code ${result.exitCode}`);
        }
      } finally {
        await driver.exec(container, ["rm", "-f", `/tmp/${uploadName}`]).catch(() => undefined);
      }
    } finally {
      await upload.cleanup();
    }
  }

  function list(databaseId: string): BackupsResponse {
    const row = findDatabase(databaseId);
    const backups = db
      .select({ backup: databaseBackups, username: users.username })
      .from(databaseBackups)
      .leftJoin(users, eq(databaseBackups.createdBy, users.id))
      .where(eq(databaseBackups.databaseId, databaseId))
      .orderBy(desc(databaseBackups.createdAt))
      .all()
      .map(({ backup, username }) => toBackup(backup, username));
    return {
      backups,
      settings: { schedule: row.backupSchedule, hour: row.backupHour, keep: row.backupKeep },
      activity: jobs.get(databaseId)?.kind ?? null,
      nextRunAt: nextRunAt(row),
    };
  }

  return {
    list,

    async create(databaseId: string, userId: string): Promise<DatabaseBackup> {
      const row = findDatabase(databaseId);
      assertIdle(databaseId);
      await requireRunning(row);
      assertIdle(databaseId);
      const backup = insertBackup(row, "manual", userId);
      track(databaseId, "backup", () => dump(row, backup)).catch((error: unknown) =>
        log(`Backup of ${row.name} failed: ${messageOf(error)}`),
      );
      return describe(backup.id);
    },

    async restore(databaseId: string, backupId: string, userId: string): Promise<DatabaseBackup> {
      const row = findDatabase(databaseId);
      const backup = findBackup(databaseId, backupId);
      if (backup.status !== "succeeded") {
        throw new AppError(409, "backup_unusable", "Only finished backups can be restored");
      }
      assertIdle(databaseId);
      await requireRunning(row);
      assertIdle(databaseId);
      await track(databaseId, "restore", async () => {
        const safety = await dump(row, insertBackup(row, "pre-restore", userId));
        if (safety.status !== "succeeded") {
          throw new AppError(
            502,
            "restore_failed",
            `Could not take a safety backup first: ${safety.error ?? "unknown error"}`,
          );
        }
        try {
          await restoreFile(row, backup);
        } catch (error) {
          throw new AppError(502, "restore_failed", `Restore failed: ${messageOf(error)}`);
        }
        await prune(row);
      });
      return describe(backup.id);
    },

    async remove(databaseId: string, backupId: string): Promise<DatabaseBackupRow> {
      findDatabase(databaseId);
      const backup = findBackup(databaseId, backupId);
      if (backup.status === "running") {
        throw new AppError(409, "backup_busy", "This backup is still running");
      }
      if (jobs.get(databaseId)?.kind === "restore") {
        throw new AppError(409, "backup_busy", "A restore is in progress");
      }
      await removeBackupRow(backup);
      return backup;
    },

    async file(databaseId: string, backupId: string) {
      const database = findDatabase(databaseId);
      const backup = findBackup(databaseId, backupId);
      if (backup.status !== "succeeded") {
        throw new AppError(409, "backup_unusable", "This backup has no file");
      }
      const path = pathOf(backup);
      const size = await stat(path).then(
        (info) => info.size,
        () => {
          throw new AppError(404, "backup_missing", "The backup file is missing on disk");
        },
      );
      return { path, size, downloadName: `${database.name}-${backup.fileName}` };
    },

    updateSettings(databaseId: string, settings: BackupSettings): BackupsResponse {
      findDatabase(databaseId);
      db.update(databases)
        .set({
          backupSchedule: settings.schedule,
          backupHour: settings.hour,
          backupKeep: settings.keep,
          updatedAt: now(),
        })
        .where(eq(databases.id, databaseId))
        .run();
      return list(databaseId);
    },

    assertIdle,

    async purge(databaseId: string) {
      await rm(join(directory, databaseId), { recursive: true, force: true });
    },

    async waitForIdle(databaseId: string) {
      await jobs.get(databaseId)?.promise.catch(() => undefined);
    },

    async markInterrupted() {
      const running = db
        .select()
        .from(databaseBackups)
        .where(eq(databaseBackups.status, "running"))
        .all();
      for (const backup of running) {
        await rm(pathOf(backup), { force: true });
        db.update(databaseBackups)
          .set({ status: "failed", error: "Interrupted by a panel restart", finishedAt: now() })
          .where(eq(databaseBackups.id, backup.id))
          .run();
      }
    },

    async tick() {
      const rows = db
        .select()
        .from(databases)
        .where(and(eq(databases.backupSchedule, "daily"), eq(databases.desiredState, "running")))
        .all();
      for (const row of rows) {
        const slot = currentSlot(row);
        if (row.createdAt >= slot || jobs.has(row.id)) {
          continue;
        }
        const taken = db
          .select({ id: databaseBackups.id })
          .from(databaseBackups)
          .where(
            and(
              eq(databaseBackups.databaseId, row.id),
              eq(databaseBackups.trigger, "scheduled"),
              gte(databaseBackups.createdAt, slot),
            ),
          )
          .get();
        if (taken) {
          continue;
        }
        try {
          await requireRunning(row);
        } catch {
          continue;
        }
        const backup = insertBackup(row, "scheduled", null);
        await track(row.id, "backup", () => dump(row, backup));
        await prune(row);
      }
    },
  };
}

export type BackupService = ReturnType<typeof createBackupService>;
