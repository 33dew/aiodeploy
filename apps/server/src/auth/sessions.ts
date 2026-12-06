import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, gt, ne } from "drizzle-orm";
import type { Db } from "../db/index.ts";
import { type Session, sessions, type User, users } from "../db/schema.ts";

const DAY = 24 * 60 * 60 * 1000;
export const SESSION_TTL_MS = 30 * DAY;
const RENEW_THRESHOLD_MS = 15 * DAY;

export type SessionMeta = { ip?: string; userAgent?: string; persistent?: boolean };

export type ValidatedSession = { user: User; session: Session; renewed: boolean };

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function createSession(
  db: Db,
  userId: string,
  meta: SessionMeta,
  now = Date.now(),
): { token: string; expiresAt: number } {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = now + SESSION_TTL_MS;
  db.insert(sessions)
    .values({
      id: hashToken(token),
      userId,
      createdAt: now,
      expiresAt,
      persistent: meta.persistent ?? true,
      ip: meta.ip ?? null,
      userAgent: meta.userAgent?.slice(0, 512) ?? null,
    })
    .run();
  return { token, expiresAt };
}

export function validateSession(db: Db, token: string, now = Date.now()): ValidatedSession | null {
  const id = hashToken(token);
  const row = db
    .select({ user: users, session: sessions })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(eq(sessions.id, id))
    .get();
  if (!row) {
    return null;
  }
  if (row.session.expiresAt <= now) {
    db.delete(sessions).where(eq(sessions.id, id)).run();
    return null;
  }
  if (row.session.expiresAt - now < RENEW_THRESHOLD_MS) {
    const expiresAt = now + SESSION_TTL_MS;
    db.update(sessions).set({ expiresAt }).where(eq(sessions.id, id)).run();
    return { user: row.user, session: { ...row.session, expiresAt }, renewed: true };
  }
  return { ...row, renewed: false };
}

export function deleteSession(db: Db, token: string): void {
  db.delete(sessions)
    .where(eq(sessions.id, hashToken(token)))
    .run();
}

export function listUserSessions(db: Db, userId: string, now = Date.now()): Session[] {
  return db
    .select()
    .from(sessions)
    .where(and(eq(sessions.userId, userId), gt(sessions.expiresAt, now)))
    .orderBy(desc(sessions.createdAt))
    .all();
}

export function deleteUserSession(db: Db, userId: string, sessionId: string): boolean {
  const result = db
    .delete(sessions)
    .where(and(eq(sessions.userId, userId), eq(sessions.id, sessionId)))
    .run();
  return result.changes > 0;
}

export function deleteOtherSessions(db: Db, userId: string, keepSessionId: string): number {
  const result = db
    .delete(sessions)
    .where(and(eq(sessions.userId, userId), ne(sessions.id, keepSessionId)))
    .run();
  return result.changes;
}
