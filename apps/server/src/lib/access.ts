import { APP_PERMISSIONS, type AppPermission } from "@aiodeploy/shared";
import { and, eq } from "drizzle-orm";
import { createMiddleware } from "hono/factory";
import type { AppEnv } from "../context.ts";
import type { Db } from "../db/index.ts";
import { appPermissions, type User } from "../db/schema.ts";
import { AppError } from "./errors.ts";

export function isManager(user: Pick<User, "role">): boolean {
  return user.role === "owner" || user.role === "admin";
}

export function normalizePermissions(list: readonly AppPermission[]): AppPermission[] {
  if (list.length === 0) {
    return [];
  }
  const set = new Set<AppPermission>([...list, "view"]);
  return APP_PERMISSIONS.filter((permission) => set.has(permission));
}

export function permissionsFor(db: Db, user: User, appId: string): AppPermission[] {
  if (isManager(user)) {
    return [...APP_PERMISSIONS];
  }
  const row = db
    .select({ permissions: appPermissions.permissions })
    .from(appPermissions)
    .where(and(eq(appPermissions.userId, user.id), eq(appPermissions.appId, appId)))
    .get();
  return row ? normalizePermissions(row.permissions) : [];
}

export function visibleAppIds(db: Db, user: User): Set<string> | null {
  if (isManager(user)) {
    return null;
  }
  return new Set(
    db
      .select({ appId: appPermissions.appId, permissions: appPermissions.permissions })
      .from(appPermissions)
      .where(eq(appPermissions.userId, user.id))
      .all()
      .filter((row) => row.permissions.length > 0)
      .map((row) => row.appId),
  );
}

export function assertAppPermission(db: Db, user: User, appId: string, permission: AppPermission) {
  const granted = permissionsFor(db, user, appId);
  if (granted.length === 0) {
    throw new AppError(404, "app_not_found", "App not found");
  }
  if (!granted.includes(permission)) {
    throw new AppError(403, "forbidden", "You do not have permission to do this");
  }
}

export function requireAppPermission(db: Db, permission: AppPermission) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const auth = c.get("auth");
    if (!auth) {
      throw new AppError(401, "unauthenticated", "Authentication required");
    }
    assertAppPermission(db, auth.user, c.req.param("id") ?? "", permission);
    await next();
  });
}

export function hasAnyAppPermission(db: Db, user: User, permission: AppPermission): boolean {
  if (isManager(user)) {
    return true;
  }
  return db
    .select({ permissions: appPermissions.permissions })
    .from(appPermissions)
    .where(eq(appPermissions.userId, user.id))
    .all()
    .some((row) => row.permissions.includes(permission));
}
