import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import type {
  AuditResponse,
  BackupResponse,
  BackupsResponse,
  DatabaseResponse,
} from "@aiodeploy/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestApp } from "./helpers.ts";

let t: ReturnType<typeof createTestApp>;
let cookie: string | undefined;

beforeEach(async () => {
  t = createTestApp();
  cookie = (await t.setupOwner()).cookie;
});

afterEach(() => {
  t.close();
});

async function createDatabase(engine = "postgres", version = "17", name = "shop-db") {
  const response = await t.request("/api/databases", {
    method: "POST",
    cookie,
    body: { name, engine, version },
  });
  const { database } = (await response.json()) as DatabaseResponse;
  await t.databases.waitForIdle(database.id);
  return database;
}

async function listBackups(id: string) {
  return (await (
    await t.request(`/api/databases/${id}/backups`, { cookie })
  ).json()) as BackupsResponse;
}

async function backupNow(id: string) {
  const response = await t.request(`/api/databases/${id}/backups`, { method: "POST", cookie });
  expect(response.status).toBe(202);
  const { backup } = (await response.json()) as BackupResponse;
  await t.backups.waitForIdle(id);
  return backup;
}

describe("database backups", () => {
  it("dumps a database to a file and lets you download it", async () => {
    const database = await createDatabase();
    const backup = await backupNow(database.id);
    expect(backup).toMatchObject({ status: "running", trigger: "manual", createdBy: "owner" });
    expect(backup.fileName).toMatch(/^\d{8}-\d{6}-[0-9a-f]{8}\.dump$/);
    expect(t.databaseDriver.streamed[0]).toMatchObject({
      container: "aio-db-shop-db",
      cmd: ["pg_dump", "-U", "shop_db", "-d", "shop_db", "-Fc", "--no-owner"],
    });

    const list = await listBackups(database.id);
    expect(list.settings).toEqual({ schedule: "daily", hour: 3, keep: 7 });
    expect(list.activity).toBeNull();
    expect(list.backups[0]).toMatchObject({ id: backup.id, status: "succeeded", sizeBytes: 10 });

    const download = await t.request(
      `/api/databases/${database.id}/backups/${backup.id}/download`,
      { cookie },
    );
    expect(download.status).toBe(200);
    expect(download.headers.get("content-disposition")).toBe(
      `attachment; filename="shop-db-${backup.fileName}"`,
    );
    expect(await download.text()).toBe("dump-bytes");
  });

  it("gzips MySQL dumps and restores them uncompressed", async () => {
    const database = await createDatabase("mysql", "8.4", "blog");
    t.databaseDriver.dumpOutput = Buffer.from("CREATE TABLE posts (id int);");
    const backup = await backupNow(database.id);
    expect(backup.fileName.endsWith(".sql.gz")).toBe(true);
    const path = join(t.dataDir, "backups", "databases", database.id, backup.fileName);
    expect(gunzipSync(readFileSync(path)).toString()).toBe("CREATE TABLE posts (id int);");

    const restore = await t.request(`/api/databases/${database.id}/backups/${backup.id}/restore`, {
      method: "POST",
      cookie,
    });
    expect(restore.status).toBe(200);
    expect(t.databaseDriver.uploads).toEqual([
      {
        container: "aio-db-blog",
        directory: "/tmp",
        name: "aio-restore.sql",
        content: Buffer.from("CREATE TABLE posts (id int);"),
      },
    ]);
    const restoreCommand = t.databaseDriver.streamed.at(-1);
    expect(restoreCommand?.cmd).toEqual([
      "sh",
      "-c",
      'mysql -uroot -e "DROP DATABASE IF EXISTS \\`$0\\`; CREATE DATABASE \\`$0\\`" && mysql -uroot "$0" < "$1"',
      "blog",
      "/tmp/aio-restore.sql",
    ]);
    expect(restoreCommand?.env[0]).toMatch(/^MYSQL_PWD=.{28}$/);

    const list = await listBackups(database.id);
    expect(list.backups.map((item) => item.trigger)).toEqual(["pre-restore", "manual"]);
    expect(existsSync(`${path}.restore`)).toBe(false);
  });

  it("restores Redis through a helper container on the data volume", async () => {
    const database = await createDatabase("redis", "7.4", "cache");
    const backup = await backupNow(database.id);
    t.databaseDriver.calls.length = 0;
    await t.request(`/api/databases/${database.id}/backups/${backup.id}/restore`, {
      method: "POST",
      cookie,
    });
    expect(t.databaseDriver.calls).toEqual(["stop:aio-db-cache", "start:aio-db-cache"]);
    expect(t.databaseDriver.volumeTasks[0]).toMatchObject({
      image: "redis:7.4-alpine",
      volume: `aio-db-${database.id}`,
      dataPath: "/data",
      fileName: "aio-restore.rdb",
      content: Buffer.from("dump-bytes"),
    });
  });

  it("records failures and keeps no partial files", async () => {
    const database = await createDatabase();
    t.databaseDriver.dumpResult = {
      exitCode: 1,
      stderr: 'pg_dump: error: connection failed\npg_dump: detail: role "x" does not exist\n',
    };
    const backup = await backupNow(database.id);
    const [failed] = (await listBackups(database.id)).backups;
    expect(failed).toMatchObject({
      status: "failed",
      error: 'pg_dump: error: connection failed pg_dump: detail: role "x" does not exist',
    });
    expect(existsSync(join(t.dataDir, "backups", "databases", database.id, backup.fileName))).toBe(
      false,
    );

    const restore = await t.request(`/api/databases/${database.id}/backups/${backup.id}/restore`, {
      method: "POST",
      cookie,
    });
    expect(restore.status).toBe(409);
  });

  it("aborts a restore when the safety backup fails", async () => {
    const database = await createDatabase();
    const backup = await backupNow(database.id);
    t.databaseDriver.dumpResult = { exitCode: 1, stderr: "disk full" };
    const restore = await t.request(`/api/databases/${database.id}/backups/${backup.id}/restore`, {
      method: "POST",
      cookie,
    });
    expect(restore.status).toBe(502);
    expect(await restore.text()).toContain("Could not take a safety backup first: disk full");
    expect(t.databaseDriver.uploads).toHaveLength(0);
  });

  it("refuses a second job and blocks deleting a busy database", async () => {
    const database = await createDatabase();
    let release: () => void = () => undefined;
    t.databaseDriver.dumpGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await t.request(`/api/databases/${database.id}/backups`, { method: "POST", cookie });
    expect((await listBackups(database.id)).activity).toBe("backup");
    const second = await t.request(`/api/databases/${database.id}/backups`, {
      method: "POST",
      cookie,
    });
    expect(second.status).toBe(409);
    const remove = await t.request(`/api/databases/${database.id}`, { method: "DELETE", cookie });
    expect(remove.status).toBe(409);
    release();
    await t.backups.waitForIdle(database.id);

    const removed = await t.request(`/api/databases/${database.id}`, { method: "DELETE", cookie });
    expect(removed.status).toBe(204);
    expect(existsSync(join(t.dataDir, "backups", "databases", database.id))).toBe(false);
  });

  it("requires a running database", async () => {
    const database = await createDatabase();
    await t.request(`/api/databases/${database.id}/stop`, { method: "POST", cookie });
    const response = await t.request(`/api/databases/${database.id}/backups`, {
      method: "POST",
      cookie,
    });
    expect(response.status).toBe(409);
  });

  it("runs nightly backups once per slot and keeps the newest ones", async () => {
    const base = new Date();
    base.setDate(base.getDate() + 5);
    base.setHours(12, 0, 0, 0);
    const day = base.getTime();
    const database = await createDatabase();
    const settings = await t.request(`/api/databases/${database.id}/backups/settings`, {
      method: "PUT",
      cookie,
      body: { schedule: "daily", hour: 4, keep: 2 },
    });
    expect(((await settings.json()) as BackupsResponse).settings.keep).toBe(2);

    for (let offset = 2; offset >= 0; offset--) {
      t.clock.now = day - offset * 86_400_000;
      await t.backups.tick();
      await t.backups.tick();
    }
    const list = await listBackups(database.id);
    expect(list.backups).toHaveLength(2);
    expect(list.backups.every((backup) => backup.trigger === "scheduled")).toBe(true);
    const next = new Date(day);
    next.setDate(next.getDate() + 1);
    next.setHours(4, 0, 0, 0);
    expect(list.nextRunAt).toBe(next.getTime());

    await t.request(`/api/databases/${database.id}/backups/settings`, {
      method: "PUT",
      cookie,
      body: { schedule: "off", hour: 4, keep: 2 },
    });
    t.clock.now = day + 86_400_000;
    await t.backups.tick();
    expect((await listBackups(database.id)).backups).toHaveLength(2);
  });

  it("deletes backups and audits backup actions", async () => {
    const database = await createDatabase();
    const backup = await backupNow(database.id);
    const response = await t.request(`/api/databases/${database.id}/backups/${backup.id}`, {
      method: "DELETE",
      cookie,
    });
    expect(response.status).toBe(204);
    expect((await listBackups(database.id)).backups).toHaveLength(0);

    const invalid = await t.request(`/api/databases/${database.id}/backups/settings`, {
      method: "PUT",
      cookie,
      body: { schedule: "hourly", hour: 30, keep: 0 },
    });
    expect(invalid.status).toBe(400);

    const audit = (await (
      await t.request("/api/audit?limit=20", { cookie })
    ).json()) as AuditResponse;
    expect(audit.events.map((event) => event.action)).toEqual(
      expect.arrayContaining(["database.backup_created", "database.backup_deleted"]),
    );
  });
});
