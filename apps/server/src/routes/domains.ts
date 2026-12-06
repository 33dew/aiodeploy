import { addDomainSchema, type DomainResponse, type DomainsResponse } from "@aiodeploy/shared";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import type { AppDeps, AppEnv } from "../context.ts";
import { apps } from "../db/schema.ts";
import { recordAudit } from "../lib/audit.ts";
import { clientIp } from "../lib/client-ip.ts";
import { AppError } from "../lib/errors.ts";
import { validateJson } from "../lib/validate.ts";
import { authOf, requireRole } from "../middleware.ts";

export function domainRoutes(deps: AppDeps) {
  const { domains } = deps;
  return new Hono<AppEnv>()
    .use(requireRole("owner", "admin"))
    .get("/", async (c) =>
      c.json<DomainsResponse>({
        domains: domains.list(),
        addresses: await domains.addresses(),
        proxy: domains.proxyStatus(),
      }),
    )
    .post("/:domainId/check", async (c) =>
      c.json<DomainResponse>({ domain: await domains.check(c.req.param("domainId")) }),
    );
}

export function appDomainRoutes(deps: AppDeps) {
  const { db, config, domains } = deps;
  return new Hono<AppEnv>()
    .use(async (c, next) => {
      const app = db
        .select({ id: apps.id })
        .from(apps)
        .where(eq(apps.id, c.req.param("id") ?? ""))
        .get();
      if (!app) {
        throw new AppError(404, "app_not_found", "App not found");
      }
      await next();
    })
    .get("/", async (c) =>
      c.json<DomainsResponse>({
        domains: domains.list(c.req.param("id")),
        addresses: await domains.addresses(),
        proxy: domains.proxyStatus(),
      }),
    )
    .post("/", validateJson(addDomainSchema), async (c) => {
      const { user } = authOf(c);
      const appId = c.req.param("id") ?? "";
      const domain = await domains.add(appId, c.req.valid("json").hostname, user.id);
      recordAudit(db, {
        userId: user.id,
        action: "domain.added",
        target: domain.hostname,
        meta: { app: domain.appName },
        ip: clientIp(c, config.trustProxy),
      });
      return c.json<DomainResponse>({ domain }, 201);
    })
    .post("/:domainId/check", async (c) =>
      c.json<DomainResponse>({
        domain: await domains.check(c.req.param("domainId"), c.req.param("id")),
      }),
    )
    .delete("/:domainId", async (c) => {
      const { user } = authOf(c);
      const domain = await domains.remove(c.req.param("id") ?? "", c.req.param("domainId"));
      recordAudit(db, {
        userId: user.id,
        action: "domain.removed",
        target: domain.hostname,
        meta: { app: domain.appName },
        ip: clientIp(c, config.trustProxy),
      });
      return c.body(null, 204);
    });
}
