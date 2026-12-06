import { timingSafeEqual } from "node:crypto";
import { type MeResponse, type SetupStatusResponse, setupSchema } from "@aiodeploy/shared";
import { count } from "drizzle-orm";
import { Hono } from "hono";
import { writeSessionCookie } from "../auth/cookies.ts";
import { hashPassword } from "../auth/password.ts";
import { createSession } from "../auth/sessions.ts";
import type { AppDeps, AppEnv } from "../context.ts";
import type { Db } from "../db/index.ts";
import { users } from "../db/schema.ts";
import { recordAudit } from "../lib/audit.ts";
import { clientIp } from "../lib/client-ip.ts";
import { AppError } from "../lib/errors.ts";
import { toPublicUser } from "../lib/users.ts";
import { validateJson } from "../lib/validate.ts";

export function hasUsers(db: Db): boolean {
  const row = db.select({ value: count() }).from(users).get();
  return (row?.value ?? 0) > 0;
}

function tokensMatch(expected: string, provided: string): boolean {
  const a = Buffer.from(expected);
  const b = Buffer.from(provided);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function setupRoutes(deps: AppDeps) {
  const { db, config, setupToken } = deps;

  return new Hono<AppEnv>()
    .get("/status", (c) => c.json<SetupStatusResponse>({ needsSetup: !hasUsers(db) }))
    .post("/", validateJson(setupSchema), async (c) => {
      const input = c.req.valid("json");
      if (hasUsers(db)) {
        throw new AppError(409, "already_set_up", "The panel is already set up");
      }
      if (!setupToken.current || !tokensMatch(setupToken.current, input.token)) {
        throw new AppError(403, "invalid_setup_token", "Invalid setup token");
      }
      const passwordHash = await hashPassword(input.password);
      const user = db.transaction((tx) => {
        const existing = tx.select({ value: count() }).from(users).get();
        if ((existing?.value ?? 0) > 0) {
          throw new AppError(409, "already_set_up", "The panel is already set up");
        }
        return tx
          .insert(users)
          .values({ username: input.username, passwordHash, role: "owner" })
          .returning()
          .get();
      });
      setupToken.current = null;
      const ip = clientIp(c, config.trustProxy);
      const session = createSession(db, user.id, { ip, userAgent: c.req.header("user-agent") });
      writeSessionCookie(c, session.token, session.expiresAt, config.secureCookies);
      recordAudit(db, { userId: user.id, action: "setup.completed", ip });
      return c.json<MeResponse>({ user: toPublicUser(user) }, 201);
    });
}
