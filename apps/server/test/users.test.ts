import type {
  AppResponse,
  AppsResponse,
  CreateAppResponse,
  InviteInfoResponse,
  InviteResponse,
  LoginResponse,
  RecoveryCodesResponse,
  TwoFactorSetupResponse,
  UserPermissionsResponse,
  UsersResponse,
} from "@aiodeploy/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { totpCode, totpStep } from "../src/auth/totp.ts";
import { createTestApp, OWNER, sessionCookieFrom } from "./helpers.ts";

let t: ReturnType<typeof createTestApp>;
let owner: string | undefined;

beforeEach(async () => {
  t = createTestApp();
  owner = (await t.setupOwner()).cookie;
});

afterEach(() => {
  t.close();
});

async function createApp(name: string) {
  const response = await t.request("/api/apps", {
    method: "POST",
    cookie: owner,
    body: {
      name,
      template: "docker-image",
      source: { type: "image", image: "nginx:alpine" },
      command: null,
      internalPort: 80,
      memoryMb: 256,
      cpus: 0.5,
      autoRestart: true,
    },
  });
  const { app } = (await response.json()) as CreateAppResponse;
  await t.apps.waitForIdle(app.id);
  return app;
}

async function invite(
  cookie: string | undefined,
  body: { role: "admin" | "member"; expiresInHours?: number; permissions?: object },
) {
  return t.request("/api/users/invites", {
    method: "POST",
    cookie,
    body: { expiresInHours: 48, ...body },
  });
}

async function accept(token: string, username: string) {
  const response = await t.request(`/api/invites/${token}/accept`, {
    method: "POST",
    body: { username, password: "member-password-1" },
  });
  return { response, cookie: sessionCookieFrom(response) };
}

async function newMember(permissions: object, username = "bartek") {
  const { invite: created } = (await (
    await invite(owner, { role: "member", permissions })
  ).json()) as InviteResponse;
  return (await accept(created.token, username)).cookie;
}

describe("invites", () => {
  it("creates a one-time link that signs the new user in", async () => {
    const app = await createApp("bot");
    const response = await invite(owner, {
      role: "member",
      permissions: { [app.id]: ["files"], "00000000-0000-4000-8000-000000000000": ["view"] },
    });
    expect(response.status).toBe(201);
    const { invite: created } = (await response.json()) as InviteResponse;
    expect(created).toMatchObject({ role: "member", appCount: 1, createdBy: "owner" });

    const info = (await (
      await t.request(`/api/invites/${created.token}`)
    ).json()) as InviteInfoResponse;
    expect(info.invite).toMatchObject({ role: "member", invitedBy: "owner" });

    const { response: accepted, cookie } = await accept(created.token, "Bartek");
    expect(accepted.status).toBe(201);
    const acceptedBody = (await accepted.json()) as LoginResponse;
    expect(acceptedBody.user).toMatchObject({
      username: "bartek",
      role: "member",
      twoFactorEnabled: false,
    });
    expect(cookie).toBeDefined();

    const again = await accept(created.token, "someone");
    expect(again.response.status).toBe(410);

    const permissions = (await (
      await t.request(`/api/users/${acceptedBody.user?.id}/permissions`, { cookie: owner })
    ).json()) as UserPermissionsResponse;
    expect(permissions.apps).toEqual([
      { id: app.id, name: "bot", status: "running", permissions: ["view", "files"] },
    ]);
  });

  it("rejects expired, unknown and taken invites", async () => {
    const { invite: created } = (await (
      await invite(owner, { role: "member", expiresInHours: 1 })
    ).json()) as InviteResponse;
    expect((await t.request("/api/invites/nope")).status).toBe(404);
    expect((await accept(created.token, "owner")).response.status).toBe(409);
    expect((await invite(owner, { role: "member", expiresInHours: 5 })).status).toBe(400);

    const list = (await (await t.request("/api/users", { cookie: owner })).json()) as UsersResponse;
    expect(list.invites).toHaveLength(1);
    const revoke = await t.request(`/api/users/invites/${created.id}`, {
      method: "DELETE",
      cookie: owner,
    });
    expect(revoke.status).toBe(204);
    expect((await t.request(`/api/invites/${created.token}`)).status).toBe(404);
  });

  it("lets only the owner invite and promote admins", async () => {
    const { invite: adminInvite } = (await (
      await invite(owner, { role: "admin" })
    ).json()) as InviteResponse;
    const admin = (await accept(adminInvite.token, "ola")).cookie;
    expect((await invite(admin, { role: "admin" })).status).toBe(403);
    expect((await invite(admin, { role: "member" })).status).toBe(201);

    const memberCookie = await newMember({});
    expect((await invite(memberCookie, { role: "member" })).status).toBe(403);
    expect((await t.request("/api/users", { cookie: memberCookie })).status).toBe(403);

    const { users } = (await (
      await t.request("/api/users", { cookie: owner })
    ).json()) as UsersResponse;
    const byName = Object.fromEntries(users.map((user) => [user.username, user]));
    expect(byName.owner).toMatchObject({ role: "owner", current: true, apps: "all" });
    expect(byName.bartek).toMatchObject({ role: "member", apps: { granted: 0, total: 0 } });

    const promote = (cookie: string | undefined, id: string | undefined, role: string) =>
      t.request(`/api/users/${id}`, { method: "PATCH", cookie, body: { role } });
    expect((await promote(admin, byName.bartek?.id, "admin")).status).toBe(403);
    expect((await promote(admin, byName.owner?.id, "member")).status).toBe(403);
    expect((await promote(admin, byName.ola?.id, "member")).status).toBe(400);
    expect((await promote(owner, byName.bartek?.id, "admin")).status).toBe(200);
    expect((await t.request("/api/users", { cookie: memberCookie })).status).toBe(200);

    expect(
      (await t.request(`/api/users/${byName.ola?.id}`, { method: "DELETE", cookie: owner })).status,
    ).toBe(204);
    expect((await t.request("/api/auth/me", { cookie: admin })).status).toBe(401);
  });

  it("revokes pending invites of removed or demoted admins", async () => {
    const adminInvite = async (username: string) => {
      const { invite: created } = (await (
        await invite(owner, { role: "admin" })
      ).json()) as InviteResponse;
      return (await accept(created.token, username)).cookie;
    };
    const pendingFrom = async (cookie: string | undefined) => {
      const { invite: created } = (await (
        await invite(cookie, { role: "member" })
      ).json()) as InviteResponse;
      return created.token;
    };
    const ola = await adminInvite("ola");
    const ewa = await adminInvite("ewa");
    const fromOla = await pendingFrom(ola);
    const fromEwa = await pendingFrom(ewa);

    const { users } = (await (
      await t.request("/api/users", { cookie: owner })
    ).json()) as UsersResponse;
    const id = (name: string) => users.find((user) => user.username === name)?.id;
    await t.request(`/api/users/${id("ola")}`, { method: "DELETE", cookie: owner });
    await t.request(`/api/users/${id("ewa")}`, {
      method: "PATCH",
      cookie: owner,
      body: { role: "member" },
    });

    expect((await t.request(`/api/invites/${fromOla}`)).status).toBe(404);
    expect((await t.request(`/api/invites/${fromEwa}`)).status).toBe(404);
  });
});

describe("app permissions", () => {
  it("shows members only the apps and actions they were given", async () => {
    const bot = await createApp("bot");
    const shop = await createApp("shop");
    const member = await newMember({ [bot.id]: ["deploy"] });

    const list = (await (await t.request("/api/apps", { cookie: member })).json()) as AppsResponse;
    expect(list.apps.map((app) => app.name)).toEqual(["bot"]);

    const detail = (await (
      await t.request(`/api/apps/${bot.id}`, { cookie: member })
    ).json()) as AppResponse;
    expect(detail.app.permissions).toEqual(["view", "deploy"]);

    expect((await t.request(`/api/apps/${shop.id}`, { cookie: member })).status).toBe(404);
    expect(
      (await t.request(`/api/apps/${bot.id}/restart`, { method: "POST", cookie: member })).status,
    ).toBe(200);
    expect((await t.request(`/api/apps/${bot.id}/env`, { cookie: member })).status).toBe(403);
    expect((await t.request(`/api/apps/${bot.id}/files`, { cookie: member })).status).toBe(403);
    expect((await t.request(`/api/apps/${bot.id}/domains`, { cookie: member })).status).toBe(403);
    expect(
      (await t.request(`/api/apps/${bot.id}`, { method: "DELETE", cookie: member })).status,
    ).toBe(403);
    expect((await t.request("/api/databases", { cookie: member })).status).toBe(403);
    expect(
      (await t.request("/api/uploads", { method: "POST", cookie: member, raw: new Uint8Array(4) }))
        .status,
    ).toBe(403);

    const { users } = (await (
      await t.request("/api/users", { cookie: owner })
    ).json()) as UsersResponse;
    const bartek = users.find((user) => user.username === "bartek");
    const save = await t.request(`/api/users/${bartek?.id}/permissions`, {
      method: "PUT",
      cookie: owner,
      body: { permissions: { [bot.id]: [], [shop.id]: ["files", "settings"] } },
    });
    expect(save.status).toBe(204);
    const after = (await (await t.request("/api/apps", { cookie: member })).json()) as AppsResponse;
    expect(after.apps.map((app) => app.name)).toEqual(["shop"]);
    expect((await t.request(`/api/apps/${shop.id}/files`, { cookie: member })).status).toBe(200);
    expect((await t.request(`/api/apps/${shop.id}/env`, { cookie: member })).status).toBe(200);
  });
});

describe("two-factor authentication", () => {
  async function enable(cookie: string | undefined) {
    const setup = (await (
      await t.request("/api/auth/2fa/setup", { method: "POST", cookie })
    ).json()) as TwoFactorSetupResponse;
    expect(setup.otpauthUrl).toContain("otpauth://totp/aiodeploy%3Aowner?secret=");
    const wrong = await t.request("/api/auth/2fa/enable", {
      method: "POST",
      cookie,
      body: { code: "000000" === totpCode(setup.secret, totpStep()) ? "111111" : "000000" },
    });
    expect(wrong.status).toBe(400);
    const response = await t.request("/api/auth/2fa/enable", {
      method: "POST",
      cookie,
      body: { code: totpCode(setup.secret, totpStep()) },
    });
    expect(response.status).toBe(200);
    return { secret: setup.secret, ...((await response.json()) as RecoveryCodesResponse) };
  }

  async function login() {
    const response = await t.request("/api/auth/login", { method: "POST", body: OWNER });
    return (await response.json()) as LoginResponse;
  }

  it("asks for a code after the password", async () => {
    const { secret, recoveryCodes } = await enable(owner);
    expect(recoveryCodes).toHaveLength(10);
    const me = await t.request("/api/auth/me", { cookie: owner });
    expect(((await me.json()) as LoginResponse).user?.twoFactorEnabled).toBe(true);

    const first = await login();
    expect(first.twoFactorRequired).toBe(true);
    const bad = await t.request("/api/auth/login/2fa", {
      method: "POST",
      body: { ticket: first.ticket, code: "abcdef" },
    });
    expect(bad.status).toBe(401);
    const good = await t.request("/api/auth/login/2fa", {
      method: "POST",
      body: { ticket: first.ticket, code: totpCode(secret, totpStep() + 1) },
    });
    expect(good.status).toBe(200);
    expect(sessionCookieFrom(good)).toBeDefined();

    const replay = await login();
    const reused = await t.request("/api/auth/login/2fa", {
      method: "POST",
      body: { ticket: replay.ticket, code: totpCode(secret, totpStep() + 1) },
    });
    expect(reused.status).toBe(401);

    const code = recoveryCodes[0] ?? "";
    const withRecovery = await t.request("/api/auth/login/2fa", {
      method: "POST",
      body: { ticket: replay.ticket, code: code.toUpperCase() },
    });
    expect(withRecovery.status).toBe(200);
    const third = await login();
    const usedTwice = await t.request("/api/auth/login/2fa", {
      method: "POST",
      body: { ticket: third.ticket, code },
    });
    expect(usedTwice.status).toBe(401);
  });

  it("locks a ticket after too many wrong codes and can be turned off", async () => {
    await enable(owner);
    const { ticket } = await login();
    for (let attempt = 0; attempt < 5; attempt++) {
      await t.request("/api/auth/login/2fa", { method: "POST", body: { ticket, code: "999999" } });
    }
    const locked = await t.request("/api/auth/login/2fa", {
      method: "POST",
      body: { ticket, code: "999999" },
    });
    expect(await locked.text()).toContain("login_expired");

    const wrongPassword = await t.request("/api/auth/2fa/disable", {
      method: "POST",
      cookie: owner,
      body: { password: "nope" },
    });
    expect(wrongPassword.status).toBe(400);
    const disable = await t.request("/api/auth/2fa/disable", {
      method: "POST",
      cookie: owner,
      body: { password: OWNER.password },
    });
    expect(disable.status).toBe(204);
    expect((await login()).user?.username).toBe("owner");
  });
});
