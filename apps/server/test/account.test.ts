import type { AuditResponse, ServerStatsResponse, SessionsResponse } from "@aiodeploy/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestApp, OWNER, sessionCookieFrom } from "./helpers.ts";

let t: ReturnType<typeof createTestApp>;

beforeEach(() => {
  t = createTestApp();
});

afterEach(() => {
  t.close();
});

async function login(remember?: boolean) {
  const response = await t.request("/api/auth/login", {
    method: "POST",
    body: { ...OWNER, ...(remember === undefined ? {} : { remember }) },
  });
  return { response, cookie: sessionCookieFrom(response) };
}

describe("remember me", () => {
  it("sets a persistent cookie by default", async () => {
    await t.setupOwner();
    const { response } = await login();
    expect(response.headers.get("set-cookie")).toMatch(/Expires=/i);
  });

  it("sets a browser-session cookie when remember is false", async () => {
    await t.setupOwner();
    const { response } = await login(false);
    expect(response.headers.get("set-cookie")).not.toMatch(/Expires=/i);
  });
});

describe("sessions", () => {
  it("lists the user's sessions and marks the current one", async () => {
    const { cookie: first } = await t.setupOwner();
    const { cookie: second } = await login();
    const response = await t.request("/api/auth/sessions", { cookie: second });
    expect(response.status).toBe(200);
    const { sessions } = (await response.json()) as SessionsResponse;
    expect(sessions).toHaveLength(2);
    expect(sessions.filter((session) => session.current)).toHaveLength(1);
    expect(first).not.toBe(second);
  });

  it("revokes another session", async () => {
    const { cookie: first } = await t.setupOwner();
    const { cookie: second } = await login();
    const list = (await (
      await t.request("/api/auth/sessions", { cookie: second })
    ).json()) as SessionsResponse;
    const other = list.sessions.find((session) => !session.current);
    expect(other).toBeDefined();

    const revoke = await t.request(`/api/auth/sessions/${other?.id}`, {
      method: "DELETE",
      cookie: second,
    });
    expect(revoke.status).toBe(204);
    expect((await t.request("/api/auth/me", { cookie: first })).status).toBe(401);
    expect((await t.request("/api/auth/me", { cookie: second })).status).toBe(200);
  });

  it("refuses to revoke the current session", async () => {
    const { cookie } = await t.setupOwner();
    const list = (await (
      await t.request("/api/auth/sessions", { cookie })
    ).json()) as SessionsResponse;
    const current = list.sessions.find((session) => session.current);
    const response = await t.request(`/api/auth/sessions/${current?.id}`, {
      method: "DELETE",
      cookie,
    });
    expect(response.status).toBe(400);
  });

  it("revokes all other sessions", async () => {
    const { cookie: first } = await t.setupOwner();
    await login();
    const { cookie: third } = await login();
    const response = await t.request("/api/auth/sessions/revoke-others", {
      method: "POST",
      cookie: third,
    });
    expect(await response.json()).toEqual({ revokedSessions: 2 });
    expect((await t.request("/api/auth/me", { cookie: first })).status).toBe(401);
    expect((await t.request("/api/auth/me", { cookie: third })).status).toBe(200);
  });
});

describe("password change", () => {
  it("rejects a wrong current password", async () => {
    const { cookie } = await t.setupOwner();
    const response = await t.request("/api/auth/password", {
      method: "POST",
      cookie,
      body: { currentPassword: "not-my-password", newPassword: "brand-new-password" },
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: "invalid_current_password" } });
  });

  it("changes the password and signs out other sessions", async () => {
    const { cookie: first } = await t.setupOwner();
    const { cookie: second } = await login();
    const response = await t.request("/api/auth/password", {
      method: "POST",
      cookie: second,
      body: { currentPassword: OWNER.password, newPassword: "brand-new-password" },
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ revokedSessions: 1 });
    expect((await t.request("/api/auth/me", { cookie: first })).status).toBe(401);
    expect((await t.request("/api/auth/me", { cookie: second })).status).toBe(200);

    const oldLogin = await t.request("/api/auth/login", { method: "POST", body: OWNER });
    expect(oldLogin.status).toBe(401);
    const newLogin = await t.request("/api/auth/login", {
      method: "POST",
      body: { username: OWNER.username, password: "brand-new-password" },
    });
    expect(newLogin.status).toBe(200);
  });
});

describe("audit log", () => {
  it("requires authentication", async () => {
    expect((await t.request("/api/audit")).status).toBe(401);
  });

  it("returns recent events newest first with usernames", async () => {
    const { cookie } = await t.setupOwner();
    await t.request("/api/auth/login", {
      method: "POST",
      body: { username: "owner", password: "wrong-password" },
    });
    const response = await t.request("/api/audit?limit=5", { cookie });
    expect(response.status).toBe(200);
    const { events } = (await response.json()) as AuditResponse;
    expect(events.map((event) => event.action)).toEqual(["auth.login_failed", "setup.completed"]);
    expect(events[1]?.username).toBe("owner");
  });
});

describe("server stats", () => {
  it("requires authentication", async () => {
    expect((await t.request("/api/server/stats")).status).toBe(401);
  });

  it("returns host resources", async () => {
    const { cookie } = await t.setupOwner();
    const response = await t.request("/api/server/stats", { cookie });
    expect(response.status).toBe(200);
    const { stats } = (await response.json()) as ServerStatsResponse;
    expect(stats.cpu.cores).toBeGreaterThan(0);
    expect(stats.memory.totalBytes).toBeGreaterThan(stats.memory.usedBytes);
    expect(stats.hostname.length).toBeGreaterThan(0);
  });
});
