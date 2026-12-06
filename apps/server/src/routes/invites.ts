import { acceptInviteSchema, type InviteInfoResponse, type LoginResponse } from "@aiodeploy/shared";
import { and, eq, gt, isNull } from "drizzle-orm";
import { Hono } from "hono";
import { hashPassword } from "../auth/password.ts";
import type { AppDeps, AppEnv } from "../context.ts";
import { appPermissions, apps, type InviteRow, invites, users } from "../db/schema.ts";
import { recordAudit } from "../lib/audit.ts";
import { clientIp } from "../lib/client-ip.ts";
import { AppError } from "../lib/errors.ts";
import { hashInviteToken } from "../lib/invites.ts";
import { RateLimiter } from "../lib/rate-limit.ts";
import { validateJson } from "../lib/validate.ts";
import { startSession } from "./auth.ts";

const FIFTEEN_MINUTES = 15 * 60 * 1000;

export function inviteRoutes(deps: AppDeps) {
  const { db, config } = deps;
  const perIp = new RateLimiter(30, FIFTEEN_MINUTES);

  function findInvite(token: string, ip: string): InviteRow {
    const limit = perIp.hit(ip);
    if (!limit.allowed) {
      throw new AppError(429, "too_many_attempts", "Too many attempts, try again later");
    }
    const row = db
      .select()
      .from(invites)
      .where(eq(invites.tokenHash, hashInviteToken(token)))
      .get();
    if (!row) {
      throw new AppError(404, "invite_not_found", "This invite link is not valid");
    }
    if (row.usedAt !== null) {
      throw new AppError(410, "invite_used", "This invite link was already used");
    }
    if (row.expiresAt <= Date.now()) {
      throw new AppError(410, "invite_expired", "This invite link has expired");
    }
    return row;
  }

  return new Hono<AppEnv>()
    .get("/:token", (c) => {
      const row = findInvite(c.req.param("token"), clientIp(c, config.trustProxy));
      const inviter = row.createdBy
        ? db
            .select({ username: users.username })
            .from(users)
            .where(eq(users.id, row.createdBy))
            .get()
        : undefined;
      return c.json<InviteInfoResponse>({
        invite: { role: row.role, invitedBy: inviter?.username ?? null, expiresAt: row.expiresAt },
      });
    })
    .post("/:token/accept", validateJson(acceptInviteSchema), async (c) => {
      const ip = clientIp(c, config.trustProxy);
      const row = findInvite(c.req.param("token"), ip);
      const { username, password } = c.req.valid("json");
      if (db.select({ id: users.id }).from(users).where(eq(users.username, username)).get()) {
        throw new AppError(409, "username_taken", "This username is taken");
      }
      const passwordHash = await hashPassword(password);
      const user = db.transaction((tx) => {
        const claimed = tx
          .update(invites)
          .set({ usedAt: Date.now() })
          .where(
            and(eq(invites.id, row.id), isNull(invites.usedAt), gt(invites.expiresAt, Date.now())),
          )
          .returning()
          .get();
        if (!claimed) {
          throw new AppError(410, "invite_used", "This invite link was already used");
        }
        const created = tx
          .insert(users)
          .values({ username, passwordHash, role: row.role })
          .returning()
          .get();
        tx.update(invites).set({ usedBy: created.id }).where(eq(invites.id, row.id)).run();
        const existing = new Set(
          tx
            .select({ id: apps.id })
            .from(apps)
            .all()
            .map((app) => app.id),
        );
        const values = Object.entries(row.permissions)
          .filter(([appId]) => existing.has(appId))
          .map(([appId, permissions]) => ({
            userId: created.id,
            appId,
            permissions,
          }));
        if (row.role === "member" && values.length > 0) {
          tx.insert(appPermissions).values(values).onConflictDoNothing().run();
        }
        return created;
      });
      const result = startSession(c, deps, user, true);
      recordAudit(db, {
        userId: user.id,
        action: "user.invite_accepted",
        meta: { role: user.role },
        ip,
      });
      return c.json<LoginResponse>(result, 201);
    });
}
