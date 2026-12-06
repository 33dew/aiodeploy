import type {
  AppResponse,
  CreateAppResponse,
  DatabaseCredentialsResponse,
  DatabaseResponse,
  DatabasesResponse,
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

async function createDatabase(body: Record<string, unknown> = {}) {
  const response = await t.request("/api/databases", {
    method: "POST",
    cookie,
    body: { name: "shop-db", engine: "postgres", version: "17", ...body },
  });
  const json = (await response.json()) as DatabaseResponse;
  if (response.status === 201) {
    await t.databases.waitForIdle(json.database.id);
  }
  return { response, json };
}

async function createApp(name = "shop-api", env: { key: string; value: string }[] = []) {
  const response = await t.request("/api/apps", {
    method: "POST",
    cookie,
    body: {
      name,
      template: "docker-image",
      source: { type: "image", image: "nginx:alpine" },
      command: null,
      internalPort: 80,
      memoryMb: null,
      cpus: null,
      autoRestart: true,
      env,
    },
  });
  const json = (await response.json()) as CreateAppResponse;
  await t.apps.waitForIdle(json.app.id);
  return json.app;
}

async function getDatabase(id: string) {
  const response = await t.request(`/api/databases/${id}`, { cookie });
  return ((await response.json()) as DatabaseResponse).database;
}

async function credentials(id: string) {
  const response = await t.request(`/api/databases/${id}/credentials`, { cookie });
  return ((await response.json()) as DatabaseCredentialsResponse).credentials;
}

async function link(databaseId: string, appId: string) {
  const response = await t.request(`/api/databases/${databaseId}/links`, {
    method: "POST",
    cookie,
    body: { appId },
  });
  await t.apps.waitForIdle(appId);
  return response;
}

describe("databases", () => {
  it("requires authentication", async () => {
    expect((await t.request("/api/databases")).status).toBe(401);
  });

  it("creates a PostgreSQL database with generated credentials", async () => {
    const app = await createApp();
    const { response, json } = await createDatabase();
    expect(response.status).toBe(201);
    expect(json.database.status).toBe("creating");

    const database = await getDatabase(json.database.id);
    expect(database).toMatchObject({
      name: "shop-db",
      engine: "postgres",
      versionLabel: "PostgreSQL 17",
      status: "running",
      containerName: "aio-db-shop-db",
      internalPort: 5432,
      username: "shop_db",
      databaseName: "shop_db",
      sizeBytes: 1024 * 1024,
    });
    expect(database.hostPort).not.toBe(app.hostPort);
    expect(database.internalUrl).toBe("postgresql://shop_db:••••••••@aio-db-shop-db:5432/shop_db");
    expect(t.driver.calls).toContain("pull:postgres:17-alpine");

    const spec = t.databaseDriver.specs.get("aio-db-shop-db");
    const secret = await credentials(database.id);
    expect(secret.password).toMatch(/^[A-Za-z0-9]{28}$/);
    expect(spec?.env).toEqual({
      POSTGRES_USER: "shop_db",
      POSTGRES_PASSWORD: secret.password,
      POSTGRES_DB: "shop_db",
    });
    expect(spec?.volume).toBe(`aio-db-${database.id}`);
    expect(secret.externalUrl).toBe(
      `postgresql://shop_db:${secret.password}@127.0.0.1:${database.hostPort}/shop_db`,
    );

    const list = (await (
      await t.request("/api/databases", { cookie })
    ).json()) as DatabasesResponse;
    expect(list.databases.map((item) => item.name)).toEqual(["shop-db"]);
  });

  it("validates the engine version and unique names", async () => {
    expect((await createDatabase({ version: "9" })).response.status).toBe(400);
    expect((await createDatabase()).response.status).toBe(201);
    expect((await createDatabase({ engine: "redis", version: "7.4" })).response.status).toBe(409);
  });

  it("refuses to create a database without Docker", async () => {
    t.driver.available = false;
    const { response } = await createDatabase();
    expect(response.status).toBe(503);
  });

  it("marks a failed setup and retries on start", async () => {
    t.databaseDriver.failNextCreate = "pull access denied";
    const { json } = await createDatabase();
    const failed = await getDatabase(json.database.id);
    expect(failed.status).toBe("failed");
    expect(failed.error).toBe("pull access denied");

    await t.request(`/api/databases/${json.database.id}/start`, { method: "POST", cookie });
    await t.databases.waitForIdle(json.database.id);
    const recovered = await getDatabase(json.database.id);
    expect(recovered.status).toBe("running");
    expect(recovered.error).toBeNull();
  });

  it("injects connection variables into a connected app", async () => {
    const app = await createApp("shop-api", [{ key: "PGHOST", value: "override" }]);
    const { json } = await createDatabase();
    const response = await link(json.database.id, app.id);
    expect(response.status).toBe(200);
    expect(((await response.json()) as DatabaseResponse).database.apps).toEqual([
      { id: app.id, name: "shop-api" },
    ]);

    const secret = await credentials(json.database.id);
    const env = t.driver.deployedEnv.get(app.id);
    expect(env?.DATABASE_URL).toBe(
      `postgresql://shop_db:${secret.password}@aio-db-shop-db:5432/shop_db`,
    );
    expect(env?.PGPASSWORD).toBe(secret.password);
    expect(env?.PGHOST).toBe("override");

    const detail = (await (
      await t.request(`/api/apps/${app.id}`, { cookie })
    ).json()) as AppResponse;
    expect(detail.app.databases).toEqual([
      {
        id: json.database.id,
        name: "shop-db",
        engine: "postgres",
        envKeys: ["DATABASE_URL", "PGHOST", "PGPORT", "PGUSER", "PGPASSWORD", "PGDATABASE"],
      },
    ]);

    expect((await link(json.database.id, app.id)).status).toBe(409);
    const second = await createDatabase({ name: "other-db", engine: "mysql", version: "8.4" });
    const clash = await link(second.json.database.id, app.id);
    expect(clash.status).toBe(409);
    expect(await clash.text()).toContain("same variables");
    const cache = await createDatabase({ name: "cache", engine: "redis", version: "7.4" });
    expect((await link(cache.json.database.id, app.id)).status).toBe(200);
    expect(t.driver.deployedEnv.get(app.id)?.REDIS_URL).toContain("@aio-db-cache:6379");

    const unlinked = await t.request(`/api/databases/${json.database.id}/links/${app.id}`, {
      method: "DELETE",
      cookie,
    });
    expect(unlinked.status).toBe(200);
    await t.apps.waitForIdle(app.id);
    expect(t.driver.deployedEnv.get(app.id)?.DATABASE_URL).toBeUndefined();
    expect(t.driver.deployedEnv.get(app.id)?.REDIS_URL).toBeDefined();
  });

  it("resets a password inside the database and redeploys connected apps", async () => {
    const app = await createApp();
    const { json } = await createDatabase();
    await link(json.database.id, app.id);
    const before = await credentials(json.database.id);

    const response = await t.request(`/api/databases/${json.database.id}/reset-password`, {
      method: "POST",
      cookie,
    });
    expect(response.status).toBe(200);
    await t.apps.waitForIdle(app.id);
    const after = await credentials(json.database.id);
    expect(after.password).not.toBe(before.password);
    const exec = t.databaseDriver.execs.at(-1);
    expect(exec?.cmd.slice(0, 1)).toEqual(["psql"]);
    expect(exec?.cmd.at(-1)).toBe(`ALTER USER "shop_db" WITH PASSWORD '${after.password}'`);
    expect(t.driver.deployedEnv.get(app.id)?.PGPASSWORD).toBe(after.password);
  });

  it("keeps the old password when the reset fails", async () => {
    const { json } = await createDatabase();
    const before = await credentials(json.database.id);
    t.databaseDriver.nextExec = { exitCode: 1, stdout: "", stderr: "psql: role missing\n" };
    const response = await t.request(`/api/databases/${json.database.id}/reset-password`, {
      method: "POST",
      cookie,
    });
    expect(response.status).toBe(502);
    expect(await response.text()).toContain("role missing");
    expect((await credentials(json.database.id)).password).toBe(before.password);
  });

  it("recreates Redis with the new password", async () => {
    const { json } = await createDatabase({ name: "cache", engine: "redis", version: "valkey-8" });
    expect(t.databaseDriver.specs.get("aio-db-cache")?.image).toBe("valkey/valkey:8-alpine");
    const response = await t.request(`/api/databases/${json.database.id}/reset-password`, {
      method: "POST",
      cookie,
    });
    expect(response.status).toBe(200);
    const after = await credentials(json.database.id);
    expect(t.databaseDriver.specs.get("aio-db-cache")?.env.REDIS_PASSWORD).toBe(after.password);
    expect(t.databaseDriver.calls.filter((call) => call === "create:aio-db-cache")).toHaveLength(2);
    expect(t.databaseDriver.execs).toHaveLength(0);
  });

  it("stops, starts and deletes a database", async () => {
    const app = await createApp();
    const { json } = await createDatabase();
    await link(json.database.id, app.id);
    const id = json.database.id;

    const stopped = await t.request(`/api/databases/${id}/stop`, { method: "POST", cookie });
    expect(((await stopped.json()) as DatabaseResponse).database.status).toBe("stopped");
    const started = await t.request(`/api/databases/${id}/start`, { method: "POST", cookie });
    expect(((await started.json()) as DatabaseResponse).database.status).toBe("running");

    const removed = await t.request(`/api/databases/${id}`, { method: "DELETE", cookie });
    expect(removed.status).toBe(204);
    await t.apps.waitForIdle(app.id);
    expect(t.databaseDriver.volumes.size).toBe(0);
    expect(t.databaseDriver.containers.size).toBe(0);
    expect(t.driver.deployedEnv.get(app.id)?.DATABASE_URL).toBeUndefined();
    expect((await t.request(`/api/databases/${id}`, { cookie })).status).toBe(404);
  });

  it("recreates missing containers on reconcile", async () => {
    const { json } = await createDatabase();
    t.databaseDriver.containers.clear();
    expect((await getDatabase(json.database.id)).status).toBe("missing");
    await t.databases.reconcile();
    await t.databases.waitForIdle(json.database.id);
    expect((await getDatabase(json.database.id)).status).toBe("running");
  });
});
