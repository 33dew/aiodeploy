import type {
  ActionResponse,
  AppResponse,
  AppsResponse,
  CreateAppResponse,
  DeploymentResponse,
  DeploymentsResponse,
  EnvResponse,
} from "@aiodeploy/shared";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { appEnv } from "../src/db/schema.ts";
import { createTestApp } from "./helpers.ts";

let t: ReturnType<typeof createTestApp>;
let cookie: string | undefined;

const base = {
  name: "web",
  template: "docker-image",
  source: { type: "image", image: "nginx:alpine" },
  command: null,
  internalPort: 80,
  memoryMb: 256,
  cpus: 0.5,
  autoRestart: true,
};

beforeEach(async () => {
  t = createTestApp();
  cookie = (await t.setupOwner()).cookie;
});

afterEach(() => {
  t.close();
});

async function createApp(body: Record<string, unknown> = {}) {
  const response = await t.request("/api/apps", {
    method: "POST",
    cookie,
    body: { ...base, ...body },
  });
  const json = (await response.json()) as CreateAppResponse;
  if (response.status === 201) {
    await t.apps.waitForIdle(json.app.id);
  }
  return { response, json };
}

describe("apps", () => {
  it("requires authentication", async () => {
    expect((await t.request("/api/apps")).status).toBe(401);
  });

  it("creates an app, assigns a port and deploys it", async () => {
    const { response, json } = await createApp({
      env: [{ key: "GREETING", value: "hi" }],
    });
    expect(response.status).toBe(201);
    expect(json.app.hostPort).toBe(20000);
    expect(json.deploymentId).toBeTruthy();
    expect(t.driver.calls).toContain("deploy:web");
    expect(t.driver.deployedEnv.get(json.app.id)).toEqual({ GREETING: "hi" });

    const list = (await (await t.request("/api/apps", { cookie })).json()) as AppsResponse;
    expect(list.docker.available).toBe(true);
    expect(list.apps).toHaveLength(1);
    expect(list.apps[0]?.status).toBe("running");
    expect(list.apps[0]?.lastDeployment?.status).toBe("succeeded");
  });

  it("gives each app its own port and none to apps without one", async () => {
    await createApp({ name: "one" });
    const second = await createApp({ name: "two" });
    const bot = await createApp({ name: "bot", template: "discord-bot", internalPort: null });
    expect(second.json.app.hostPort).toBe(20001);
    expect(bot.json.app.hostPort).toBeNull();
  });

  it("rejects duplicate names and invalid input", async () => {
    await createApp();
    const duplicate = await createApp();
    expect(duplicate.response.status).toBe(409);

    const invalid = await t.request("/api/apps", {
      method: "POST",
      cookie,
      body: {
        ...base,
        name: "Bad Name!",
        source: { type: "image", image: "has space" },
        env: [{ key: "PORT", value: "1" }],
      },
    });
    expect(invalid.status).toBe(400);
    const body = (await invalid.json()) as { error: { issues: { path: string }[] } };
    expect(body.error.issues.map((issue) => issue.path).sort()).toEqual([
      "env.0.key",
      "name",
      "source.image",
    ]);
  });

  it("stores environment variables encrypted", async () => {
    const { json } = await createApp({ env: [{ key: "SECRET", value: "hunter2-very-secret" }] });
    const raw = t.db.select().from(appEnv).where(eq(appEnv.appId, json.app.id)).all();
    expect(raw).toHaveLength(1);
    expect(raw[0]?.value).not.toContain("hunter2");

    const env = (await (
      await t.request(`/api/apps/${json.app.id}/env`, { cookie })
    ).json()) as EnvResponse;
    expect(env.env).toEqual([{ key: "SECRET", value: "hunter2-very-secret" }]);
  });

  it("replaces env and redeploys a running app", async () => {
    const { json } = await createApp();
    const response = await t.request(`/api/apps/${json.app.id}/env`, {
      method: "PUT",
      cookie,
      body: {
        env: [
          { key: "B", value: "2" },
          { key: "A", value: "1" },
        ],
      },
    });
    expect(response.status).toBe(200);
    const result = (await response.json()) as ActionResponse;
    expect(result.deploymentId).toBeTruthy();
    await t.apps.waitForIdle(json.app.id);
    expect(t.driver.deployedEnv.get(json.app.id)).toEqual({ B: "2", A: "1" });
    const env = (await (
      await t.request(`/api/apps/${json.app.id}/env`, { cookie })
    ).json()) as EnvResponse;
    expect(env.env.map((item) => item.key)).toEqual(["B", "A"]);
  });

  it("stops, starts and restarts", async () => {
    const { json } = await createApp();
    const id = json.app.id;

    const stop = (await (
      await t.request(`/api/apps/${id}/stop`, { method: "POST", cookie })
    ).json()) as ActionResponse;
    expect(stop.app.status).toBe("stopped");
    expect(stop.app.desiredState).toBe("stopped");

    const start = (await (
      await t.request(`/api/apps/${id}/start`, { method: "POST", cookie })
    ).json()) as ActionResponse;
    expect(start.app.status).toBe("running");

    const restart = await t.request(`/api/apps/${id}/restart`, { method: "POST", cookie });
    expect(restart.status).toBe(200);
    expect(t.driver.calls).toEqual([
      "pull:nginx:alpine",
      "deploy:web",
      "stop:web",
      "start:web",
      "restart:web",
    ]);
  });

  it("reports crashes and redeploys when the container is missing", async () => {
    const { json } = await createApp();
    t.driver.crash(json.app.id, 1);
    const crashed = (await (
      await t.request(`/api/apps/${json.app.id}`, { cookie })
    ).json()) as AppResponse;
    expect(crashed.app.status).toBe("crashed");
    expect(crashed.app.exitCode).toBe(1);

    t.driver.containers.delete(json.app.id);
    const start = (await (
      await t.request(`/api/apps/${json.app.id}/start`, { method: "POST", cookie })
    ).json()) as ActionResponse;
    expect(start.deploymentId).toBeTruthy();
    await t.apps.waitForIdle(json.app.id);
    expect(t.driver.calls.filter((call) => call === "deploy:web")).toHaveLength(2);
  });

  it("records failed deployments with their log", async () => {
    t.driver.failNextDeploy = "manifest unknown";
    const { json } = await createApp();
    const deployment = (await (
      await t.request(`/api/apps/${json.app.id}/deployments/${json.deploymentId}`, { cookie })
    ).json()) as DeploymentResponse;
    expect(deployment.deployment.status).toBe("failed");
    expect(deployment.deployment.log).toContain("Pulling image nginx:alpine");
    expect(deployment.deployment.log).toContain("manifest unknown");
    expect(deployment.deployment.triggeredBy).toBe("owner");

    const app = (await (
      await t.request(`/api/apps/${json.app.id}`, { cookie })
    ).json()) as AppResponse;
    expect(app.app.status).toBe("missing");
  });

  it("refuses actions while a deployment is running", async () => {
    let release: () => void = () => undefined;
    t.driver.deployGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const response = await t.request("/api/apps", {
      method: "POST",
      cookie,
      body: base,
    });
    const json = (await response.json()) as CreateAppResponse;
    const busy = await t.request(`/api/apps/${json.app.id}/restart`, { method: "POST", cookie });
    expect(busy.status).toBe(409);
    const listed = (await (await t.request("/api/apps", { cookie })).json()) as AppsResponse;
    expect(listed.apps[0]?.status).toBe("deploying");
    release();
    await t.apps.waitForIdle(json.app.id);
  });

  it("updates settings and redeploys", async () => {
    const { json } = await createApp();
    const response = await t.request(`/api/apps/${json.app.id}`, {
      method: "PATCH",
      cookie,
      body: { memoryMb: 512, internalPort: null },
    });
    expect(response.status).toBe(200);
    const result = (await response.json()) as ActionResponse;
    expect(result.app.memoryMb).toBe(512);
    expect(result.app.hostPort).toBeNull();
    await t.apps.waitForIdle(json.app.id);

    const deployments = (await (
      await t.request(`/api/apps/${json.app.id}/deployments`, { cookie })
    ).json()) as DeploymentsResponse;
    expect(deployments.deployments.map((item) => item.trigger)).toEqual(["settings", "create"]);
  });

  it("deletes an app and frees its port", async () => {
    const { json } = await createApp();
    const response = await t.request(`/api/apps/${json.app.id}`, { method: "DELETE", cookie });
    expect(response.status).toBe(204);
    expect(t.driver.calls).toContain("remove:web");
    expect((await t.request(`/api/apps/${json.app.id}`, { cookie })).status).toBe(404);
    const again = await createApp({ name: "again" });
    expect(again.json.app.hostPort).toBe(20000);
  });

  it("shows unknown status when Docker is down", async () => {
    await createApp();
    t.driver.available = false;
    const list = (await (await t.request("/api/apps", { cookie })).json()) as AppsResponse;
    expect(list.docker.available).toBe(false);
    expect(list.apps[0]?.status).toBe("unknown");
  });

  it("restarts apps that should be running on reconcile", async () => {
    const { json } = await createApp();
    t.driver.crash(json.app.id, 137);
    await t.apps.reconcile(() => undefined);
    expect(t.driver.calls.at(-1)).toBe("start:web");
  });

  it("collects resource usage for running apps", async () => {
    const { json } = await createApp();
    await t.apps.sampleUsage();
    await t.apps.sampleUsage();
    const detail = (await (
      await t.request(`/api/apps/${json.app.id}`, { cookie })
    ).json()) as AppResponse;
    expect(detail.app.usage?.memoryBytes).toBe(64 * 1024 * 1024);
    expect(detail.app.history.memory.length).toBe(2);
  });

  it("writes audit events", async () => {
    await createApp();
    const audit = (await (await t.request("/api/audit", { cookie })).json()) as {
      events: { action: string }[];
    };
    expect(audit.events[0]?.action).toBe("app.created");
  });
});
