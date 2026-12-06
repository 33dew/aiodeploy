import type { AuditResponse } from "@aiodeploy/shared";
import { desc, eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { AppDeps, AppEnv } from "../context.ts";
import { auditLog, users } from "../db/schema.ts";
import { requireRole } from "../middleware.ts";

const querySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).catch(20),
});

export function auditRoutes(deps: AppDeps) {
  const { db } = deps;

  return new Hono<AppEnv>().get("/", requireRole("owner", "admin"), (c) => {
    const { limit } = querySchema.parse({ limit: c.req.query("limit") });
    const rows = db
      .select({ event: auditLog, username: users.username })
      .from(auditLog)
      .leftJoin(users, eq(auditLog.userId, users.id))
      .orderBy(desc(auditLog.createdAt), desc(auditLog.id))
      .limit(limit)
      .all();
    return c.json<AuditResponse>({
      events: rows.map(({ event, username }) => ({
        id: event.id,
        action: event.action,
        target: event.target,
        meta: event.meta ?? null,
        username,
        ip: event.ip,
        createdAt: event.createdAt,
      })),
    });
  });
}
