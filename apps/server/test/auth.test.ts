import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestApp, OWNER, SETUP_TOKEN, sessionCookieFrom } from "./helpers.ts";

let t: ReturnType<typeof createTestApp>;

beforeEach(() => {
  t = createTestApp();
});

afterEach(() => {
  t.close();
});

describe("health", () => {
  it("reports ok", async () => {
    const response = await t.request("/api/health");
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true });
  });
});

describe("setup", () => {
  it("needs setup on a fresh install", async () => {
    const response = await t.request("/api/setup/status");
    expect(await response.json()).toEqual({ needsSetup: true });
  });

  it("rejects an invalid setup token", async () => {
    const response = await t.request("/api/setup", {
      method: "POST",
      body: { token: "wrong", ...OWNER },
    });
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: { code: "invalid_setup_token" } });
  });

  it("creates the owner, signs them in and closes setup", async () => {
    const { response, cookie } = await t.setupOwner();
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ user: { username: "owner", role: "owner" } });
    expect(cookie).toBeTruthy();
    expect(response.headers.get("set-cookie")).toMatch(/HttpOnly/i);
    expect(t.setupToken.current).toBeNull();

    const status = await t.request("/api/setup/status");
    expect(await status.json()).toEqual({ needsSetup: false });

    const again = await t.request("/api/setup", {
      method: "POST",
      body: { token: SETUP_TOKEN, username: "intruder", password: "another-long-password" },
    });
    expect(again.status).toBe(409);
  });

  it("validates input", async () => {
    const response = await t.request("/api/setup", {
      method: "POST",
      body: { token: SETUP_TOKEN, username: "a", password: "short" },
    });
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: { issues: { path: string }[] } };
    expect(body.error.issues.map((issue) => issue.path).sort()).toEqual(["password", "username"]);
  });
});

describe("auth", () => {
  it("requires a session for /me", async () => {
    const response = await t.request("/api/auth/me");
    expect(response.status).toBe(401);
  });

  it("logs in, returns the current user and logs out", async () => {
    await t.setupOwner();

    const login = await t.request("/api/auth/login", { method: "POST", body: OWNER });
    expect(login.status).toBe(200);
    const cookie = sessionCookieFrom(login);
    expect(cookie).toBeTruthy();

    const me = await t.request("/api/auth/me", { cookie });
    expect(me.status).toBe(200);
    expect(await me.json()).toMatchObject({ user: { username: "owner" } });

    const logout = await t.request("/api/auth/logout", { method: "POST", cookie });
    expect(logout.status).toBe(204);

    const after = await t.request("/api/auth/me", { cookie });
    expect(after.status).toBe(401);
  });

  it("treats usernames case-insensitively", async () => {
    await t.setupOwner();
    const login = await t.request("/api/auth/login", {
      method: "POST",
      body: { username: "OWNER", password: OWNER.password },
    });
    expect(login.status).toBe(200);
  });

  it("rejects wrong passwords and unknown users the same way", async () => {
    await t.setupOwner();
    const wrongPassword = await t.request("/api/auth/login", {
      method: "POST",
      body: { username: "owner", password: "nope-nope-nope" },
    });
    const unknownUser = await t.request("/api/auth/login", {
      method: "POST",
      body: { username: "ghost", password: "nope-nope-nope" },
    });
    expect(wrongPassword.status).toBe(401);
    expect(unknownUser.status).toBe(401);
    expect(await wrongPassword.json()).toEqual(await unknownUser.json());
  });

  it("rate limits repeated failed logins", async () => {
    await t.setupOwner();
    const attempt = () =>
      t.request("/api/auth/login", {
        method: "POST",
        body: { username: "owner", password: "wrong-password" },
      });
    for (let i = 0; i < 10; i++) {
      expect((await attempt()).status).toBe(401);
    }
    const blocked = await attempt();
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).toBeTruthy();
  });

  it("rejects cross-origin state-changing requests", async () => {
    await t.setupOwner();
    const response = await t.request("/api/auth/login", {
      method: "POST",
      body: OWNER,
      headers: { origin: "https://evil.example" },
    });
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: { code: "origin_mismatch" } });
  });

  it("accepts same-origin requests", async () => {
    await t.setupOwner();
    const response = await t.request("/api/auth/login", {
      method: "POST",
      body: OWNER,
      headers: { origin: "http://panel.test" },
    });
    expect(response.status).toBe(200);
  });
});

describe("unknown routes", () => {
  it("returns a JSON 404 under /api", async () => {
    const response = await t.request("/api/nope");
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ error: { code: "not_found" } });
  });
});
