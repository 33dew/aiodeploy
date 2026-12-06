import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type {
  ActionResponse,
  AppResponse,
  CreateAppResponse,
  DeploymentResponse,
  DeploymentsResponse,
  UploadResponse,
} from "@aiodeploy/shared";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { apps } from "../src/db/schema.ts";
import { createTestApp } from "./helpers.ts";
import { buildZip } from "./zip-fixture.ts";

let t: ReturnType<typeof createTestApp>;
let cookie: string | undefined;

const settings = { command: null, memoryMb: 256, cpus: 0.5, autoRestart: true };

beforeEach(async () => {
  t = createTestApp();
  cookie = (await t.setupOwner()).cookie;
});

afterEach(() => {
  t.close();
});

async function create(body: Record<string, unknown>) {
  const response = await t.request("/api/apps", {
    method: "POST",
    cookie,
    body: { ...settings, ...body },
  });
  const json = (await response.json()) as CreateAppResponse;
  if (response.status === 201) {
    await t.apps.waitForIdle(json.app.id);
  }
  return { response, json };
}

async function deployment(appId: string, id: string) {
  const response = await t.request(`/api/apps/${appId}/deployments/${id}`, { cookie });
  return ((await response.json()) as DeploymentResponse).deployment;
}

async function upload(entries: Parameters<typeof buildZip>[0]) {
  const response = await t.request("/api/uploads", {
    method: "POST",
    cookie,
    raw: buildZip(entries),
    headers: { "content-type": "application/zip" },
  });
  return { response, json: (await response.json()) as UploadResponse };
}

describe("git source", () => {
  it("clones, detects Node.js, builds and runs the image", async () => {
    const { response, json } = await create({
      name: "music-bot",
      template: "discord-bot",
      source: {
        type: "git",
        url: "https://github.com/kamil/music-bot.git",
        branch: "main",
        token: "ghp_secret",
      },
      internalPort: null,
    });
    expect(response.status).toBe(201);
    expect(json.app.source).toEqual({
      type: "git",
      url: "https://github.com/kamil/music-bot.git",
      branch: "main",
      rootDir: "",
      hasToken: true,
    });
    expect(t.fetcher.calls[0]).toEqual({
      url: "https://github.com/kamil/music-bot.git",
      branch: "main",
      token: "ghp_secret",
    });
    const stored = t.db.select().from(apps).where(eq(apps.id, json.app.id)).get();
    expect(stored?.gitToken).not.toContain("ghp_secret");

    const build = t.driver.builds[0];
    expect(build?.tag).toBe(`aiodeploy/music-bot:${json.deploymentId.slice(0, 8)}`);
    expect(build?.dockerfile).toBe(".aiodeploy/Dockerfile");
    expect(build?.files.get(".aiodeploy/Dockerfile")).toContain('CMD ["npm","start"]');
    expect(build?.files.has("bot.js")).toBe(true);

    const result = await deployment(json.app.id, json.deploymentId);
    expect(result.status).toBe("succeeded");
    expect(result.image).toBe(build?.tag);
    expect(result.commit).toEqual({
      sha: "abc1234def5678",
      message: "feat: hello",
      author: "kamil",
    });
    expect(result.log).toContain("Detected Node.js");
    expect(t.driver.deployedImages.get(json.app.id)).toMatch(/^sha256:built-/);
  });

  it("rejects image source for build templates and credentials in URLs", async () => {
    const image = await create({
      name: "api",
      template: "node",
      source: { type: "image", image: "node:22" },
      internalPort: 3000,
    });
    expect(image.response.status).toBe(400);
    const creds = await create({
      name: "api",
      template: "node",
      source: { type: "git", url: "https://user:pass@github.com/a/b" },
      internalPort: 3000,
    });
    expect(creds.response.status).toBe(400);
    const traversal = await create({
      name: "api",
      template: "node",
      source: { type: "git", url: "https://github.com/a/b", rootDir: "../etc" },
      internalPort: 3000,
    });
    expect(traversal.response.status).toBe(400);
  });

  it("fails the deployment with a clear message when the project is unknown", async () => {
    t.fetcher.files = { "README.md": "hello" };
    const { json } = await create({
      name: "mystery",
      template: "node",
      source: { type: "git", url: "https://github.com/a/b" },
      internalPort: 3000,
    });
    const result = await deployment(json.app.id, json.deploymentId);
    expect(result.status).toBe("failed");
    expect(result.log).toContain("Could not detect the project type");
  });

  it("reuses the current image for settings changes instead of rebuilding", async () => {
    const { json } = await create({
      name: "api",
      template: "node",
      source: { type: "git", url: "https://github.com/a/b" },
      internalPort: 3000,
    });
    const patch = await t.request(`/api/apps/${json.app.id}`, {
      method: "PATCH",
      cookie,
      body: { memoryMb: 512 },
    });
    expect(patch.status).toBe(200);
    await t.apps.waitForIdle(json.app.id);
    expect(t.driver.builds).toHaveLength(1);
    expect(t.fetcher.calls).toHaveLength(1);

    const redeploy = await t.request(`/api/apps/${json.app.id}/redeploy`, {
      method: "POST",
      cookie,
    });
    expect(redeploy.status).toBe(200);
    await t.apps.waitForIdle(json.app.id);
    expect(t.driver.builds).toHaveLength(2);
  });
});

describe("zip source", () => {
  it("uploads a ZIP, extracts it into the source folder and builds a static site", async () => {
    const uploaded = await upload([
      { name: "site/index.html", content: "<h1>hi</h1>" },
      { name: "site/style.css", content: "body{}" },
    ]);
    expect(uploaded.response.status).toBe(201);

    const { response, json } = await create({
      name: "portfolio",
      template: "static",
      source: { type: "zip", uploadId: uploaded.json.uploadId },
      internalPort: 1234,
      command: "ignored",
    });
    expect(response.status).toBe(201);
    expect(json.app.internalPort).toBe(80);
    expect(json.app.command).toBeNull();
    const sourceDir = t.workspace.sourceDir(json.app.id);
    expect((await readdir(sourceDir)).sort()).toEqual(["index.html", "style.css"]);
    expect(await readFile(join(sourceDir, "index.html"), "utf8")).toBe("<h1>hi</h1>");
    expect(t.driver.builds[0]?.files.get(".aiodeploy/Dockerfile")).toContain("caddy");
    expect((await deployment(json.app.id, json.deploymentId)).status).toBe("succeeded");
    expect(await readdir(t.workspace.uploadsRoot)).toEqual([]);
  });

  it("rejects non-ZIP uploads and unknown upload ids", async () => {
    const bad = await t.request("/api/uploads", {
      method: "POST",
      cookie,
      raw: new TextEncoder().encode("not a zip"),
    });
    expect(bad.status).toBe(400);
    const missing = await create({
      name: "x1",
      template: "static",
      source: { type: "zip", uploadId: crypto.randomUUID() },
      internalPort: null,
    });
    expect(missing.response.status).toBe(400);
    expect(missing.json).toMatchObject({ error: { code: "upload_not_found" } });
  });

  it("requires authentication to upload", async () => {
    const response = await t.request("/api/uploads", {
      method: "POST",
      raw: buildZip([{ name: "a.txt", content: "a" }]),
    });
    expect(response.status).toBe(401);
  });
});

describe("source changes and rollback", () => {
  it("switches an app from an image to Git and back", async () => {
    const { json } = await create({
      name: "web",
      template: "docker-image",
      source: { type: "image", image: "nginx:alpine" },
      internalPort: 80,
    });
    const toGit = await t.request(`/api/apps/${json.app.id}/source`, {
      method: "PUT",
      cookie,
      body: { type: "git", url: "https://github.com/a/site", branch: "prod" },
    });
    expect(toGit.status).toBe(200);
    const result = (await toGit.json()) as ActionResponse;
    expect(result.app.source).toMatchObject({ type: "git", branch: "prod", hasToken: false });
    expect(result.app.image).toBeNull();
    await t.apps.waitForIdle(json.app.id);
    expect(t.driver.builds).toHaveLength(1);

    const back = await t.request(`/api/apps/${json.app.id}/source`, {
      method: "PUT",
      cookie,
      body: { type: "image", image: "nginx:1.27" },
    });
    expect(back.status).toBe(200);
    await t.apps.waitForIdle(json.app.id);
    const app = (await (
      await t.request(`/api/apps/${json.app.id}`, { cookie })
    ).json()) as AppResponse;
    expect(app.app.source).toEqual({ type: "image", image: "nginx:1.27" });
    expect(t.driver.calls).toContain("pull:nginx:1.27");
  });

  it("keeps the git token unless it is replaced or cleared", async () => {
    const { json } = await create({
      name: "api",
      template: "node",
      source: { type: "git", url: "https://github.com/a/b", token: "first" },
      internalPort: 3000,
    });
    await t.request(`/api/apps/${json.app.id}/source`, {
      method: "PUT",
      cookie,
      body: { type: "git", url: "https://github.com/a/b", branch: "dev" },
    });
    await t.apps.waitForIdle(json.app.id);
    expect(t.fetcher.calls.at(-1)?.token).toBe("first");
    await t.request(`/api/apps/${json.app.id}/source`, {
      method: "PUT",
      cookie,
      body: { type: "git", url: "https://github.com/a/b", branch: "dev", token: "" },
    });
    await t.apps.waitForIdle(json.app.id);
    expect(t.fetcher.calls.at(-1)?.token).toBeNull();
  });

  it("rolls back to a previous image without rebuilding", async () => {
    const { json } = await create({
      name: "api",
      template: "node",
      source: { type: "git", url: "https://github.com/a/b" },
      internalPort: 3000,
    });
    const firstImage = t.driver.deployedImages.get(json.app.id);
    await t.request(`/api/apps/${json.app.id}/redeploy`, { method: "POST", cookie });
    await t.apps.waitForIdle(json.app.id);
    expect(t.driver.deployedImages.get(json.app.id)).not.toBe(firstImage);

    const list = (await (
      await t.request(`/api/apps/${json.app.id}/deployments`, { cookie })
    ).json()) as DeploymentsResponse;
    expect(list.deployments.map((item) => item.canRollback)).toEqual([false, true]);

    const rollback = await t.request(
      `/api/apps/${json.app.id}/deployments/${json.deploymentId}/rollback`,
      { method: "POST", cookie },
    );
    expect(rollback.status).toBe(200);
    const body = (await rollback.json()) as ActionResponse;
    await t.apps.waitForIdle(json.app.id);
    expect(t.driver.deployedImages.get(json.app.id)).toBe(firstImage);
    expect(t.driver.builds).toHaveLength(2);
    const result = await deployment(json.app.id, body.deploymentId ?? "");
    expect(result).toMatchObject({
      trigger: "rollback",
      status: "succeeded",
      rollbackOf: json.deploymentId,
    });
  });

  it("prunes images older than the last three deployments", async () => {
    const { json } = await create({
      name: "api",
      template: "node",
      source: { type: "git", url: "https://github.com/a/b" },
      internalPort: 3000,
    });
    for (let index = 0; index < 3; index++) {
      await t.request(`/api/apps/${json.app.id}/redeploy`, { method: "POST", cookie });
      await t.apps.waitForIdle(json.app.id);
    }
    expect(t.driver.calls.filter((call) => call.startsWith("rmi:aiodeploy/api:"))).toHaveLength(1);
    const list = (await (
      await t.request(`/api/apps/${json.app.id}/deployments`, { cookie })
    ).json()) as DeploymentsResponse;
    expect(list.deployments.map((item) => item.canRollback)).toEqual([false, true, true, false]);
  });

  it("removes images and files when the app is deleted", async () => {
    const { json } = await create({
      name: "api",
      template: "node",
      source: { type: "git", url: "https://github.com/a/b" },
      internalPort: 3000,
    });
    const response = await t.request(`/api/apps/${json.app.id}`, { method: "DELETE", cookie });
    expect(response.status).toBe(204);
    expect(t.driver.calls).toContain("rmi-all:api");
    await expect(readdir(t.workspace.appDir(json.app.id))).rejects.toThrow();
  });
});
