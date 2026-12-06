import {
  type ActionResponse,
  type AppResponse,
  type AppsResponse,
  appSourceSchema,
  type CreateAppResponse,
  createAppSchema,
  type DeploymentResponse,
  type DeploymentsResponse,
  type EnvResponse,
  replaceEnvSchema,
  updateAppSchema,
} from "@aiodeploy/shared";
import { Hono, type MiddlewareHandler } from "hono";
import type { AppDeps, AppEnv } from "../context.ts";
import { permissionsFor, requireAppPermission, visibleAppIds } from "../lib/access.ts";
import { recordAudit } from "../lib/audit.ts";
import { clientIp } from "../lib/client-ip.ts";
import { AppError } from "../lib/errors.ts";
import { validateJson } from "../lib/validate.ts";
import { authOf, requireAuth, requireRole } from "../middleware.ts";
import { appDomainRoutes } from "./domains.ts";
import { fileRoutes } from "./files.ts";

export function appRoutes(deps: AppDeps, logsSocket: MiddlewareHandler<AppEnv>) {
  const { db, config, apps, domains } = deps;
  const canManage = requireRole("owner", "admin");
  const can = {
    view: requireAppPermission(db, "view"),
    files: requireAppPermission(db, "files"),
    deploy: requireAppPermission(db, "deploy"),
    settings: requireAppPermission(db, "settings"),
  };

  const wsOrigin: MiddlewareHandler<AppEnv> = async (c, next) => {
    const origin = c.req.header("origin");
    if (origin) {
      const expected =
        (config.trustProxy ? c.req.header("x-forwarded-host") : undefined) ?? c.req.header("host");
      let host: string | undefined;
      try {
        host = new URL(origin).host;
      } catch {
        host = undefined;
      }
      if (host !== expected) {
        throw new AppError(403, "origin_mismatch", "Cross-origin request rejected");
      }
    }
    await next();
  };

  return new Hono<AppEnv>()
    .use(requireAuth)
    .get("/", async (c) => {
      const result = await apps.list();
      const visible = visibleAppIds(db, authOf(c).user);
      return c.json<AppsResponse>(
        visible ? { ...result, apps: result.apps.filter((app) => visible.has(app.id)) } : result,
      );
    })
    .post("/", canManage, validateJson(createAppSchema), async (c) => {
      const { user } = authOf(c);
      const input = c.req.valid("json");
      const result = await apps.create(input, user.id);
      recordAudit(db, {
        userId: user.id,
        action: "app.created",
        target: input.name,
        meta: { source: input.source.type },
        ip: clientIp(c, config.trustProxy),
      });
      return c.json<CreateAppResponse>(result, 201);
    })
    .get("/:id", can.view, async (c) => {
      const app = await apps.get(c.req.param("id"));
      return c.json<AppResponse>({
        app: { ...app, permissions: permissionsFor(db, authOf(c).user, app.id) },
      });
    })
    .patch("/:id", can.settings, validateJson(updateAppSchema), async (c) => {
      const { user } = authOf(c);
      const result = await apps.update(c.req.param("id"), c.req.valid("json"), user.id);
      await domains.sync();
      recordAudit(db, {
        userId: user.id,
        action: "app.updated",
        target: result.app.name,
        meta: { fields: Object.keys(c.req.valid("json")) },
        ip: clientIp(c, config.trustProxy),
      });
      return c.json<ActionResponse>(result);
    })
    .delete("/:id", canManage, async (c) => {
      const { user } = authOf(c);
      const removed = await apps.remove(c.req.param("id"));
      await domains.sync();
      recordAudit(db, {
        userId: user.id,
        action: "app.deleted",
        target: removed.name,
        ip: clientIp(c, config.trustProxy),
      });
      return c.body(null, 204);
    })
    .post("/:id/:action{start|stop|restart|redeploy}", can.deploy, async (c) => {
      const { user } = authOf(c);
      const id = c.req.param("id");
      const action = c.req.param("action");
      const result =
        action === "start"
          ? await apps.start(id, user.id)
          : action === "stop"
            ? await apps.stop(id)
            : action === "restart"
              ? await apps.restart(id, user.id)
              : await apps.redeploy(id, user.id);
      recordAudit(db, {
        userId: user.id,
        action: `app.${action}`,
        target: result.app.name,
        ip: clientIp(c, config.trustProxy),
      });
      return c.json<ActionResponse>(result);
    })
    .put("/:id/source", can.settings, validateJson(appSourceSchema), async (c) => {
      const { user } = authOf(c);
      const source = c.req.valid("json");
      const result = await apps.updateSource(c.req.param("id"), source, user.id);
      recordAudit(db, {
        userId: user.id,
        action: "app.source_updated",
        target: result.app.name,
        meta: { type: source.type },
        ip: clientIp(c, config.trustProxy),
      });
      return c.json<ActionResponse>(result);
    })
    .post("/:id/deployments/:deploymentId/rollback", can.deploy, async (c) => {
      const { user } = authOf(c);
      const result = await apps.rollback(c.req.param("id"), c.req.param("deploymentId"), user.id);
      recordAudit(db, {
        userId: user.id,
        action: "app.rollback",
        target: result.app.name,
        meta: { deploymentId: c.req.param("deploymentId") },
        ip: clientIp(c, config.trustProxy),
      });
      return c.json<ActionResponse>(result);
    })
    .use("/:id/files", can.files)
    .use("/:id/files/*", can.files)
    .use("/:id/domains", can.settings)
    .use("/:id/domains/*", can.settings)
    .route("/:id/files", fileRoutes(deps))
    .route("/:id/domains", appDomainRoutes(deps))
    .get("/:id/env", can.settings, (c) =>
      c.json<EnvResponse>({ env: apps.getEnv(c.req.param("id")) }),
    )
    .put("/:id/env", can.settings, validateJson(replaceEnvSchema), async (c) => {
      const { user } = authOf(c);
      const { env } = c.req.valid("json");
      const result = await apps.replaceEnv(c.req.param("id"), env, user.id);
      recordAudit(db, {
        userId: user.id,
        action: "app.env_updated",
        target: result.app.name,
        meta: { keys: env.map((item) => item.key) },
        ip: clientIp(c, config.trustProxy),
      });
      return c.json<ActionResponse>(result);
    })
    .get("/:id/deployments", can.view, (c) =>
      c.json<DeploymentsResponse>({ deployments: apps.deployments(c.req.param("id")) }),
    )
    .get("/:id/deployments/:deploymentId", can.view, (c) =>
      c.json<DeploymentResponse>({
        deployment: apps.deployment(c.req.param("id"), c.req.param("deploymentId")),
      }),
    )
    .get("/:id/logs", wsOrigin, can.view, logsSocket);
}
