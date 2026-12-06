import {
  changePasswordSchema,
  loginSchema,
  type MeResponse,
  type SessionsResponse,
} from "@aiodeploy/shared";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { clearSessionCookie, writeSessionCookie } from "../auth/cookies.ts";
import { burnPasswordCheck, hashPassword, verifyPassword } from "../auth/password.ts";
import {
  createSession,
  deleteOtherSessions,
  deleteSession,
  deleteUserSession,
  listUserSessions,
} from "../auth/sessions.ts";
import type { AppDeps, AppEnv } from "../context.ts";
import { users } from "../db/schema.ts";
import { recordAudit } from "../lib/audit.ts";
import { clientIp } from "../lib/client-ip.ts";
import { AppError } from "../lib/errors.ts";
import { RateLimiter } from "../lib/rate-limit.ts";
import { toPublicUser } from "../lib/users.ts";
import { validateJson } from "../lib/validate.ts";
import { authOf, requireAuth } from "../middleware.ts";

const FIFTEEN_MINUTES = 15 * 60 * 1000;

export function authRoutes(deps: AppDeps) {
  const { db, config } = deps;
  const perAccount = new RateLimiter(10, FIFTEEN_MINUTES);
  const perIp = new RateLimiter(50, FIFTEEN_MINUTES);
  const passwordChanges = new RateLimiter(10, FIFTEEN_MINUTES);

  return new Hono<AppEnv>()
    .post("/login", validateJson(loginSchema), async (c) => {
      const { username, password, remember } = c.req.valid("json");
      const ip = clientIp(c, config.trustProxy);
      const accountKey = `${ip}:${username}`;
      const limits = [perIp.hit(ip), perAccount.hit(accountKey)];
      const blocked = limits.find((limit) => !limit.allowed);
      if (blocked) {
        c.header("Retry-After", String(Math.ceil(blocked.retryAfterMs / 1000)));
        throw new AppError(429, "too_many_attempts", "Too many login attempts, try again later");
      }

      const user = db.select().from(users).where(eq(users.username, username)).get();
      let valid = false;
      if (user) {
        valid = await verifyPassword(user.passwordHash, password);
      } else {
        await burnPasswordCheck(password);
      }

      if (!user || !valid) {
        recordAudit(db, {
          userId: user?.id ?? null,
          action: "auth.login_failed",
          meta: { username },
          ip,
        });
        throw new AppError(401, "invalid_credentials", "Invalid username or password");
      }

      perAccount.reset(accountKey);
      const now = Date.now();
      db.update(users).set({ lastLoginAt: now }).where(eq(users.id, user.id)).run();
      const session = createSession(
        db,
        user.id,
        { ip, userAgent: c.req.header("user-agent"), persistent: remember },
        now,
      );
      writeSessionCookie(
        c,
        session.token,
        remember ? session.expiresAt : null,
        config.secureCookies,
      );
      recordAudit(db, { userId: user.id, action: "auth.login", ip });
      return c.json<MeResponse>({ user: toPublicUser({ ...user, lastLoginAt: now }) });
    })
    .post("/logout", (c) => {
      const auth = c.get("auth");
      if (auth) {
        deleteSession(db, auth.token);
        recordAudit(db, {
          userId: auth.user.id,
          action: "auth.logout",
          ip: clientIp(c, config.trustProxy),
        });
      }
      clearSessionCookie(c, config.secureCookies);
      return c.body(null, 204);
    })
    .get("/me", requireAuth, (c) => {
      const { user } = authOf(c);
      return c.json<MeResponse>({ user: toPublicUser(user) });
    })
    .post("/password", requireAuth, validateJson(changePasswordSchema), async (c) => {
      const { user, session } = authOf(c);
      const { currentPassword, newPassword } = c.req.valid("json");
      const ip = clientIp(c, config.trustProxy);
      const limit = passwordChanges.hit(user.id);
      if (!limit.allowed) {
        c.header("Retry-After", String(Math.ceil(limit.retryAfterMs / 1000)));
        throw new AppError(429, "too_many_attempts", "Too many attempts, try again later");
      }
      if (!(await verifyPassword(user.passwordHash, currentPassword))) {
        throw new AppError(400, "invalid_current_password", "Current password is incorrect");
      }
      const passwordHash = await hashPassword(newPassword);
      db.update(users).set({ passwordHash }).where(eq(users.id, user.id)).run();
      const revoked = deleteOtherSessions(db, user.id, session.id);
      passwordChanges.reset(user.id);
      recordAudit(db, {
        userId: user.id,
        action: "auth.password_changed",
        meta: { revokedSessions: revoked },
        ip,
      });
      return c.json({ revokedSessions: revoked });
    })
    .get("/sessions", requireAuth, (c) => {
      const { user, session: current } = authOf(c);
      const sessions = listUserSessions(db, user.id).map((session) => ({
        id: session.id,
        current: session.id === current.id,
        createdAt: session.createdAt,
        expiresAt: session.expiresAt,
        ip: session.ip,
        userAgent: session.userAgent,
      }));
      return c.json<SessionsResponse>({ sessions });
    })
    .post("/sessions/revoke-others", requireAuth, (c) => {
      const { user, session } = authOf(c);
      const revoked = deleteOtherSessions(db, user.id, session.id);
      recordAudit(db, {
        userId: user.id,
        action: "auth.sessions_revoked",
        meta: { count: revoked },
        ip: clientIp(c, config.trustProxy),
      });
      return c.json({ revokedSessions: revoked });
    })
    .delete("/sessions/:id", requireAuth, (c) => {
      const { user, session } = authOf(c);
      const id = c.req.param("id");
      if (id === session.id) {
        throw new AppError(400, "current_session", "Use log out to end the current session");
      }
      if (!deleteUserSession(db, user.id, id)) {
        throw new AppError(404, "not_found", "Session not found");
      }
      recordAudit(db, {
        userId: user.id,
        action: "auth.session_revoked",
        ip: clientIp(c, config.trustProxy),
      });
      return c.body(null, 204);
    });
}
