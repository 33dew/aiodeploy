import {
  APP_PERMISSIONS,
  type AppPermissions,
  createInviteSchema,
  type InviteResponse,
  type PendingInvite,
  replacePermissionsSchema,
  type UserPermissionsResponse,
  type UsersResponse,
  updateUserSchema,
} from "@aiodeploy/shared";
import { and, asc, desc, eq, gt, isNull } from "drizzle-orm";
import { Hono } from "hono";
import type { AppDeps, AppEnv } from "../context.ts";
import type { Db } from "../db/index.ts";
import { appPermissions, apps, type InviteRow, invites, type User, users } from "../db/schema.ts";
import { isManager, normalizePermissions } from "../lib/access.ts";
import { recordAudit } from "../lib/audit.ts";
import { clientIp } from "../lib/client-ip.ts";
import { AppError } from "../lib/errors.ts";
import { generateInviteToken, hashInviteToken } from "../lib/invites.ts";
import { toPublicUser } from "../lib/users.ts";
import { validateJson } from "../lib/validate.ts";
import { authOf, requireRole } from "../middleware.ts";

const HOUR_MS = 60 * 60 * 1000;

function revokePendingInvites(tx: Pick<Db, "delete">, userId: string) {
  tx.delete(invites)
    .where(and(eq(invites.createdBy, userId), isNull(invites.usedAt)))
    .run();
}

export function userRoutes(deps: AppDeps) {
  const { db, config, secrets } = deps;

  function findUser(id: string): User {
    const user = db.select().from(users).where(eq(users.id, id)).get();
    if (!user) {
      throw new AppError(404, "user_not_found", "User not found");
    }
    return user;
  }

  function assertCanManage(actor: User, target: User) {
    if (actor.id === target.id) {
      throw new AppError(400, "self", "Change your own account on the Account page");
    }
    if (target.role === "owner") {
      throw new AppError(403, "forbidden", "The owner cannot be changed");
    }
    if (target.role === "admin" && actor.role !== "owner") {
      throw new AppError(403, "forbidden", "Only the owner can manage admins");
    }
  }

  function cleanPermissions(input: AppPermissions): AppPermissions {
    const known = new Set(
      db
        .select({ id: apps.id })
        .from(apps)
        .all()
        .map((app) => app.id),
    );
    const result: AppPermissions = {};
    for (const [appId, list] of Object.entries(input)) {
      const normalized = normalizePermissions(list);
      if (known.has(appId) && normalized.length > 0) {
        result[appId] = normalized;
      }
    }
    return result;
  }

  function toInvite(row: InviteRow, createdBy: string | null): PendingInvite {
    return {
      id: row.id,
      role: row.role,
      token: secrets.decrypt(row.token),
      createdBy,
      createdAt: row.createdAt,
      expiresAt: row.expiresAt,
      appCount: Object.keys(row.permissions).length,
    };
  }

  return new Hono<AppEnv>()
    .use(requireRole("owner", "admin"))
    .get("/", (c) => {
      const { user: actor } = authOf(c);
      const totalApps = db.select({ id: apps.id }).from(apps).all().length;
      const granted = new Map<string, number>();
      for (const row of db.select().from(appPermissions).all()) {
        if (row.permissions.length > 0) {
          granted.set(row.userId, (granted.get(row.userId) ?? 0) + 1);
        }
      }
      const list = db
        .select()
        .from(users)
        .orderBy(asc(users.createdAt))
        .all()
        .map((user) => ({
          ...toPublicUser(user),
          apps: isManager(user)
            ? ("all" as const)
            : { granted: granted.get(user.id) ?? 0, total: totalApps },
          current: user.id === actor.id,
        }));
      const pending = db
        .select({ invite: invites, createdBy: users.username })
        .from(invites)
        .leftJoin(users, eq(invites.createdBy, users.id))
        .where(and(isNull(invites.usedAt), gt(invites.expiresAt, Date.now())))
        .orderBy(desc(invites.createdAt))
        .all()
        .map(({ invite, createdBy }) => toInvite(invite, createdBy));
      return c.json<UsersResponse>({ users: list, invites: pending });
    })
    .post("/invites", validateJson(createInviteSchema), (c) => {
      const { user: actor } = authOf(c);
      const input = c.req.valid("json");
      if (input.role === "admin" && actor.role !== "owner") {
        throw new AppError(403, "forbidden", "Only the owner can invite admins");
      }
      const token = generateInviteToken();
      const row = db
        .insert(invites)
        .values({
          tokenHash: hashInviteToken(token),
          token: secrets.encrypt(token),
          role: input.role,
          permissions: input.role === "member" ? cleanPermissions(input.permissions) : {},
          createdBy: actor.id,
          expiresAt: Date.now() + input.expiresInHours * HOUR_MS,
        })
        .returning()
        .get();
      recordAudit(db, {
        userId: actor.id,
        action: "user.invited",
        meta: { role: input.role, expiresInHours: input.expiresInHours },
        ip: clientIp(c, config.trustProxy),
      });
      return c.json<InviteResponse>({ invite: toInvite(row, actor.username) }, 201);
    })
    .delete("/invites/:inviteId", (c) => {
      const { user: actor } = authOf(c);
      const row = db
        .select()
        .from(invites)
        .where(eq(invites.id, c.req.param("inviteId")))
        .get();
      if (!row || row.usedAt !== null) {
        throw new AppError(404, "invite_not_found", "Invite not found");
      }
      if (row.role === "admin" && actor.role !== "owner") {
        throw new AppError(403, "forbidden", "Only the owner can revoke admin invites");
      }
      db.delete(invites).where(eq(invites.id, row.id)).run();
      recordAudit(db, {
        userId: actor.id,
        action: "user.invite_revoked",
        meta: { role: row.role },
        ip: clientIp(c, config.trustProxy),
      });
      return c.body(null, 204);
    })
    .patch("/:userId", validateJson(updateUserSchema), (c) => {
      const { user: actor } = authOf(c);
      const target = findUser(c.req.param("userId"));
      assertCanManage(actor, target);
      const { role } = c.req.valid("json");
      if (role === "admin" && actor.role !== "owner") {
        throw new AppError(403, "forbidden", "Only the owner can make someone an admin");
      }
      db.transaction((tx) => {
        tx.update(users).set({ role }).where(eq(users.id, target.id)).run();
        if (role === "member") {
          revokePendingInvites(tx, target.id);
        }
      });
      recordAudit(db, {
        userId: actor.id,
        action: "user.role_changed",
        target: target.username,
        meta: { from: target.role, to: role },
        ip: clientIp(c, config.trustProxy),
      });
      return c.json({ user: toPublicUser({ ...target, role }) });
    })
    .delete("/:userId", (c) => {
      const { user: actor } = authOf(c);
      const target = findUser(c.req.param("userId"));
      assertCanManage(actor, target);
      db.transaction((tx) => {
        revokePendingInvites(tx, target.id);
        tx.delete(users).where(eq(users.id, target.id)).run();
      });
      recordAudit(db, {
        userId: actor.id,
        action: "user.deleted",
        target: target.username,
        ip: clientIp(c, config.trustProxy),
      });
      return c.body(null, 204);
    })
    .post("/:userId/reset-2fa", (c) => {
      const { user: actor } = authOf(c);
      const target = findUser(c.req.param("userId"));
      assertCanManage(actor, target);
      db.update(users)
        .set({ totpSecret: null, totpEnabledAt: null, totpLastStep: null, recoveryCodes: [] })
        .where(eq(users.id, target.id))
        .run();
      recordAudit(db, {
        userId: actor.id,
        action: "user.2fa_reset",
        target: target.username,
        ip: clientIp(c, config.trustProxy),
      });
      return c.body(null, 204);
    })
    .get("/:userId/permissions", (c) => {
      const target = findUser(c.req.param("userId"));
      const granted = new Map(
        db
          .select()
          .from(appPermissions)
          .where(eq(appPermissions.userId, target.id))
          .all()
          .map((row) => [row.appId, row.permissions]),
      );
      const rows = db
        .select({ id: apps.id, name: apps.name, desiredState: apps.desiredState })
        .from(apps)
        .orderBy(asc(apps.name))
        .all()
        .map((app) => ({
          id: app.id,
          name: app.name,
          status: app.desiredState,
          permissions: isManager(target)
            ? [...APP_PERMISSIONS]
            : normalizePermissions(granted.get(app.id) ?? []),
        }));
      return c.json<UserPermissionsResponse>({ apps: rows });
    })
    .put("/:userId/permissions", validateJson(replacePermissionsSchema), (c) => {
      const { user: actor } = authOf(c);
      const target = findUser(c.req.param("userId"));
      if (target.role !== "member") {
        throw new AppError(400, "not_member", "Owners and admins already have full access");
      }
      const permissions = cleanPermissions(c.req.valid("json").permissions);
      db.transaction((tx) => {
        tx.delete(appPermissions).where(eq(appPermissions.userId, target.id)).run();
        const values = Object.entries(permissions).map(([appId, list]) => ({
          userId: target.id,
          appId,
          permissions: list,
        }));
        if (values.length > 0) {
          tx.insert(appPermissions).values(values).run();
        }
      });
      recordAudit(db, {
        userId: actor.id,
        action: "user.permissions_changed",
        target: target.username,
        meta: { apps: Object.keys(permissions).length },
        ip: clientIp(c, config.trustProxy),
      });
      return c.body(null, 204);
    });
}
