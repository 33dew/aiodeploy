import { randomBytes } from "node:crypto";
import {
  APP_NAME,
  changePasswordSchema,
  confirmPasswordSchema,
  enableTwoFactorSchema,
  type LoginResponse,
  loginSchema,
  loginTwoFactorSchema,
  type MeResponse,
  type RecoveryCodesResponse,
  type SessionsResponse,
  type TwoFactorSetupResponse,
} from "@aiodeploy/shared";
import { eq } from "drizzle-orm";
import { type Context, Hono } from "hono";
import { clearSessionCookie, writeSessionCookie } from "../auth/cookies.ts";
import { burnPasswordCheck, hashPassword, verifyPassword } from "../auth/password.ts";
import {
  createSession,
  deleteOtherSessions,
  deleteSession,
  deleteUserSession,
  listUserSessions,
} from "../auth/sessions.ts";
import {
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  matchTotp,
  otpauthUrl,
} from "../auth/totp.ts";
import type { AppDeps, AppEnv } from "../context.ts";
import { type User, users } from "../db/schema.ts";
import { recordAudit } from "../lib/audit.ts";
import { clientIp } from "../lib/client-ip.ts";
import { AppError } from "../lib/errors.ts";
import { RateLimiter } from "../lib/rate-limit.ts";
import { toPublicUser } from "../lib/users.ts";
import { validateJson } from "../lib/validate.ts";
import { authOf, requireAuth } from "../middleware.ts";

const FIFTEEN_MINUTES = 15 * 60 * 1000;
const TICKET_TTL_MS = 5 * 60 * 1000;
const SETUP_TTL_MS = 15 * 60 * 1000;
const MAX_TICKET_ATTEMPTS = 5;

type LoginTicket = { userId: string; remember: boolean; expiresAt: number; attempts: number };

export function startSession(
  c: Context<AppEnv>,
  deps: Pick<AppDeps, "db" | "config">,
  user: User,
  remember: boolean,
): MeResponse {
  const now = Date.now();
  deps.db.update(users).set({ lastLoginAt: now }).where(eq(users.id, user.id)).run();
  const session = createSession(
    deps.db,
    user.id,
    {
      ip: clientIp(c, deps.config.trustProxy),
      userAgent: c.req.header("user-agent"),
      persistent: remember,
    },
    now,
  );
  writeSessionCookie(
    c,
    session.token,
    remember ? session.expiresAt : null,
    deps.config.secureCookies,
  );
  return { user: toPublicUser({ ...user, lastLoginAt: now }) };
}

export function verifySecondFactor(
  deps: Pick<AppDeps, "db" | "secrets">,
  user: User,
  code: string,
): "totp" | "recovery" | null {
  if (!user.totpSecret || user.totpEnabledAt === null) {
    return null;
  }
  const step = matchTotp(deps.secrets.decrypt(user.totpSecret), code, user.totpLastStep);
  if (step !== null) {
    deps.db.update(users).set({ totpLastStep: step }).where(eq(users.id, user.id)).run();
    return "totp";
  }
  const hash = hashRecoveryCode(code);
  if (code.length >= 10 && user.recoveryCodes.includes(hash)) {
    deps.db
      .update(users)
      .set({ recoveryCodes: user.recoveryCodes.filter((item) => item !== hash) })
      .where(eq(users.id, user.id))
      .run();
    return "recovery";
  }
  return null;
}

export function authRoutes(deps: AppDeps) {
  const { db, config, secrets } = deps;
  const perAccount = new RateLimiter(10, FIFTEEN_MINUTES);
  const perIp = new RateLimiter(50, FIFTEEN_MINUTES);
  const passwordChanges = new RateLimiter(10, FIFTEEN_MINUTES);
  const twoFactorChecks = new RateLimiter(10, FIFTEEN_MINUTES);
  const tickets = new Map<string, LoginTicket>();
  const pendingSecrets = new Map<string, { secret: string; expiresAt: number }>();

  function sweep(now = Date.now()) {
    for (const [key, ticket] of tickets) {
      if (ticket.expiresAt < now) {
        tickets.delete(key);
      }
    }
    for (const [key, pending] of pendingSecrets) {
      if (pending.expiresAt < now) {
        pendingSecrets.delete(key);
      }
    }
  }

  async function confirmPassword(user: User, password: string) {
    const limit = passwordChanges.hit(user.id);
    if (!limit.allowed) {
      throw new AppError(429, "too_many_attempts", "Too many attempts, try again later");
    }
    if (!(await verifyPassword(user.passwordHash, password))) {
      throw new AppError(400, "invalid_password", "Password is incorrect");
    }
    passwordChanges.reset(user.id);
  }

  function issueRecoveryCodes(userId: string): string[] {
    const codes = generateRecoveryCodes();
    db.update(users)
      .set({ recoveryCodes: codes.map(hashRecoveryCode) })
      .where(eq(users.id, userId))
      .run();
    return codes;
  }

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
      if (user.totpEnabledAt !== null) {
        sweep();
        const ticket = randomBytes(24).toString("base64url");
        tickets.set(ticket, {
          userId: user.id,
          remember,
          expiresAt: Date.now() + TICKET_TTL_MS,
          attempts: 0,
        });
        return c.json<LoginResponse>({ twoFactorRequired: true, ticket });
      }
      const result = startSession(c, deps, user, remember);
      recordAudit(db, { userId: user.id, action: "auth.login", ip });
      return c.json<LoginResponse>(result);
    })
    .post("/login/2fa", validateJson(loginTwoFactorSchema), async (c) => {
      const { ticket: ticketId, code } = c.req.valid("json");
      const ip = clientIp(c, config.trustProxy);
      const limit = perIp.hit(ip);
      if (!limit.allowed) {
        c.header("Retry-After", String(Math.ceil(limit.retryAfterMs / 1000)));
        throw new AppError(429, "too_many_attempts", "Too many login attempts, try again later");
      }
      const ticket = tickets.get(ticketId);
      if (!ticket || ticket.expiresAt < Date.now()) {
        tickets.delete(ticketId);
        throw new AppError(401, "login_expired", "The sign-in expired, enter your password again");
      }
      const user = db.select().from(users).where(eq(users.id, ticket.userId)).get();
      const method = user ? verifySecondFactor(deps, user, code) : null;
      if (!user || !method) {
        ticket.attempts += 1;
        if (ticket.attempts >= MAX_TICKET_ATTEMPTS) {
          tickets.delete(ticketId);
        }
        recordAudit(db, { userId: ticket.userId, action: "auth.2fa_failed", ip });
        throw new AppError(401, "invalid_code", "That code is not valid");
      }
      tickets.delete(ticketId);
      const result = startSession(c, deps, user, ticket.remember);
      recordAudit(db, {
        userId: user.id,
        action: "auth.login",
        meta: method === "recovery" ? { recoveryCode: true } : undefined,
        ip,
      });
      return c.json<LoginResponse>(result);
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
    .post("/2fa/setup", requireAuth, (c) => {
      const { user } = authOf(c);
      if (user.totpEnabledAt !== null) {
        throw new AppError(409, "2fa_enabled", "Two-factor authentication is already on");
      }
      sweep();
      const secret = generateTotpSecret();
      pendingSecrets.set(user.id, { secret, expiresAt: Date.now() + SETUP_TTL_MS });
      return c.json<TwoFactorSetupResponse>({
        secret,
        otpauthUrl: otpauthUrl(secret, user.username, APP_NAME),
      });
    })
    .post("/2fa/enable", requireAuth, validateJson(enableTwoFactorSchema), (c) => {
      const { user } = authOf(c);
      const pending = pendingSecrets.get(user.id);
      if (!pending || pending.expiresAt < Date.now()) {
        throw new AppError(409, "2fa_setup_expired", "Start the setup again");
      }
      if (!twoFactorChecks.hit(user.id).allowed) {
        throw new AppError(429, "too_many_attempts", "Too many attempts, try again later");
      }
      const step = matchTotp(pending.secret, c.req.valid("json").code, null);
      if (step === null) {
        throw new AppError(
          400,
          "invalid_code",
          "That code is not valid. Check the time on your phone.",
        );
      }
      pendingSecrets.delete(user.id);
      db.update(users)
        .set({
          totpSecret: secrets.encrypt(pending.secret),
          totpEnabledAt: Date.now(),
          totpLastStep: step,
        })
        .where(eq(users.id, user.id))
        .run();
      const recoveryCodes = issueRecoveryCodes(user.id);
      recordAudit(db, {
        userId: user.id,
        action: "auth.2fa_enabled",
        ip: clientIp(c, config.trustProxy),
      });
      return c.json<RecoveryCodesResponse>({ recoveryCodes });
    })
    .post("/2fa/disable", requireAuth, validateJson(confirmPasswordSchema), async (c) => {
      const { user } = authOf(c);
      await confirmPassword(user, c.req.valid("json").password);
      db.update(users)
        .set({ totpSecret: null, totpEnabledAt: null, totpLastStep: null, recoveryCodes: [] })
        .where(eq(users.id, user.id))
        .run();
      recordAudit(db, {
        userId: user.id,
        action: "auth.2fa_disabled",
        ip: clientIp(c, config.trustProxy),
      });
      return c.body(null, 204);
    })
    .post("/2fa/recovery-codes", requireAuth, validateJson(confirmPasswordSchema), async (c) => {
      const { user } = authOf(c);
      if (user.totpEnabledAt === null) {
        throw new AppError(409, "2fa_disabled", "Turn on two-factor authentication first");
      }
      await confirmPassword(user, c.req.valid("json").password);
      const recoveryCodes = issueRecoveryCodes(user.id);
      recordAudit(db, {
        userId: user.id,
        action: "auth.recovery_codes_regenerated",
        ip: clientIp(c, config.trustProxy),
      });
      return c.json<RecoveryCodesResponse>({ recoveryCodes });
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
