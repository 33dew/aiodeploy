import type { UpdateResponse } from "@aiodeploy/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { releaseHighlights } from "../src/lib/releases.ts";
import { createUpdateChecker } from "../src/services/updates.ts";
import { createTestApp, sessionCookieFrom } from "./helpers.ts";

let t: ReturnType<typeof createTestApp>;
let owner: string | undefined;

beforeEach(async () => {
  t = createTestApp();
  owner = (await t.setupOwner()).cookie;
});

afterEach(() => {
  t.close();
});

async function check(cookie: string | undefined) {
  const response = await t.request("/api/server/update/check", { method: "POST", cookie });
  return { status: response.status, body: (await response.json()) as UpdateResponse };
}

describe("update check", () => {
  it("reports a newer release with its highlights", async () => {
    const before = (await (
      await t.request("/api/server/update", { cookie: owner })
    ).json()) as UpdateResponse;
    expect(before.update).toMatchObject({ current: "0.1.0", latest: null, available: false });

    t.releases.latest = {
      tag_name: "v0.2.0",
      assets: [],
      html_url: "https://github.com/33dew/aiodeploy/releases/tag/v0.2.0",
      body: "## What's new\n\n- **Invites** and roles\n* Two-factor `TOTP` login\nPlain text line",
    };
    const { status, body } = await check(owner);
    expect(status).toBe(200);
    expect(body.update).toMatchObject({
      latest: "0.2.0",
      available: true,
      notes: ["Invites and roles", "Two-factor TOTP login"],
      url: "https://github.com/33dew/aiodeploy/releases/tag/v0.2.0",
      error: null,
    });
    expect(body.update.checkedAt).toBe(t.clock.now);
  });

  it("does not ask GitHub again within a minute and keeps the last result on errors", async () => {
    t.releases.latest = { tag_name: "v0.3.0", assets: [] };
    await check(owner);
    await check(owner);
    expect(t.releases.calls).toBe(1);

    t.clock.now += 61_000;
    t.releases.fail = "HTTP 503";
    const { body } = await check(owner);
    expect(t.releases.calls).toBe(2);
    expect(body.update).toMatchObject({ latest: "0.3.0", available: true, error: "HTTP 503" });
  });

  it("is only for owners and admins", async () => {
    expect((await t.request("/api/server/update")).status).toBe(401);
    const { invite } = (await (
      await t.request("/api/users/invites", {
        method: "POST",
        cookie: owner,
        body: { role: "member", expiresInHours: 1 },
      })
    ).json()) as { invite: { token: string } };
    const accepted = await t.request(`/api/invites/${invite.token}/accept`, {
      method: "POST",
      body: { username: "bartek", password: "member-password-1" },
    });
    const cookie = sessionCookieFrom(accepted);
    expect((await t.request("/api/server/update", { cookie })).status).toBe(403);
    expect((await check(cookie)).status).toBe(403);
  });

  it("skips the network when disabled and ignores older releases", async () => {
    let calls = 0;
    const disabled = createUpdateChecker({
      current: "0.2.0",
      enabled: false,
      fetchLatest: async () => {
        calls += 1;
        return { tag_name: "v9.0.0", assets: [] };
      },
    });
    expect(await disabled.check()).toMatchObject({ enabled: false, available: false });
    expect(calls).toBe(0);

    const older = createUpdateChecker({
      current: "0.2.1-dev",
      enabled: true,
      fetchLatest: async () => ({ tag_name: "v0.2.0", assets: [] }),
    });
    expect((await older.check()).available).toBe(false);
    expect(releaseHighlights(null)).toEqual([]);
  });
});
