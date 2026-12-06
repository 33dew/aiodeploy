import type { Role } from "@aiodeploy/shared";
import { createMiddleware } from "hono/factory";
import { clearSessionCookie, readSessionCookie, writeSessionCookie } from "./auth/cookies.ts";
import { validateSession } from "./auth/sessions.ts";
import type { AppDeps, AppEnv } from "./context.ts";
import { AppError } from "./lib/errors.ts";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function originCheck(deps: AppDeps) {
  return createMiddleware<AppEnv>(async (c, next) => {
    if (!SAFE_METHODS.has(c.req.method)) {
      const origin = c.req.header("origin");
      if (origin) {
        const expectedHost =
          (deps.config.trustProxy ? c.req.header("x-forwarded-host") : undefined) ??
          c.req.header("host");
        let originHost: string | undefined;
        try {
          originHost = new URL(origin).host;
        } catch {
          originHost = undefined;
        }
        if (!expectedHost || originHost !== expectedHost) {
          throw new AppError(403, "origin_mismatch", "Cross-origin request rejected");
        }
      }
    }
    await next();
  });
}

export function sessionLoader(deps: AppDeps) {
  return createMiddleware<AppEnv>(async (c, next) => {
    c.set("auth", null);
    const token = readSessionCookie(c);
    if (token) {
      const result = validateSession(deps.db, token);
      if (result) {
        c.set("auth", { user: result.user, session: result.session, token });
        if (result.renewed) {
          writeSessionCookie(
            c,
            token,
            result.session.persistent ? result.session.expiresAt : null,
            deps.config.secureCookies,
          );
        }
      } else {
        clearSessionCookie(c, deps.config.secureCookies);
      }
    }
    await next();
  });
}

export const requireAuth = createMiddleware<AppEnv>(async (c, next) => {
  if (!c.get("auth")) {
    throw new AppError(401, "unauthenticated", "Authentication required");
  }
  await next();
});

export function requireRole(...roles: Role[]) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const auth = c.get("auth");
    if (!auth) {
      throw new AppError(401, "unauthenticated", "Authentication required");
    }
    if (!roles.includes(auth.user.role)) {
      throw new AppError(403, "forbidden", "You do not have permission to do this");
    }
    await next();
  });
}

export function authOf(c: { get: (key: "auth") => AppEnv["Variables"]["auth"] }) {
  const auth = c.get("auth");
  if (!auth) {
    throw new AppError(401, "unauthenticated", "Authentication required");
  }
  return auth;
}
