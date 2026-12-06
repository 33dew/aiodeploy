import { describe, expect, it } from "vitest";
import { createSession, SESSION_TTL_MS, validateSession } from "../src/auth/sessions.ts";
import { openDatabase } from "../src/db/index.ts";
import { sessions, users } from "../src/db/schema.ts";

function setup() {
  const { db, close } = openDatabase(":memory:");
  const user = db
    .insert(users)
    .values({ username: "alice", passwordHash: "x", role: "member" })
    .returning()
    .get();
  return { db, close, user };
}

describe("sessions", () => {
  it("stores only a hash of the token", () => {
    const { db, close, user } = setup();
    const { token } = createSession(db, user.id, {});
    const stored = db.select().from(sessions).all();
    expect(stored).toHaveLength(1);
    expect(stored[0]?.id).not.toBe(token);
    close();
  });

  it("rejects and removes expired sessions", () => {
    const { db, close, user } = setup();
    const now = 1_000_000;
    const { token } = createSession(db, user.id, {}, now);
    expect(validateSession(db, token, now + SESSION_TTL_MS + 1)).toBeNull();
    expect(db.select().from(sessions).all()).toHaveLength(0);
    close();
  });

  it("extends sessions that are close to expiring", () => {
    const { db, close, user } = setup();
    const now = 1_000_000;
    const { token, expiresAt } = createSession(db, user.id, {}, now);
    const later = now + SESSION_TTL_MS - 1000;
    const result = validateSession(db, token, later);
    expect(result?.renewed).toBe(true);
    expect(result?.session.expiresAt).toBeGreaterThan(expiresAt);
    close();
  });

  it("rejects unknown tokens", () => {
    const { db, close } = setup();
    expect(validateSession(db, "unknown", Date.now())).toBeNull();
    close();
  });
});
