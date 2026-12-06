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
import { recordAudit } from "../lib/audit.ts";
import { clientIp } from "../lib/client-ip.ts";
import { AppError } from "../lib/errors.ts";
import { validateJson } from "../lib/validate.ts";
import { authOf, requireRole } from "../middleware.ts";
import { appDomainRoutes } from "./domains.ts";
import { fileRoutes } from "./files.ts";

export function appRoutes(deps: AppDeps, logsSocket: MiddlewareHandler<AppEnv>) {
  const { db, config, apps, domains } = deps;
  const canManage = requireRole("owner", "admin");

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
    .use(canManage)
    .get("/", async (c) => c.json<AppsResponse>(await apps.list()))
    .post("/", validateJson(createAppSchema), async (c) => {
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
    .get("/:id", async (c) => c.json<AppResponse>({ app: await apps.get(c.req.param("id")) }))
    .patch("/:id", validateJson(updateAppSchema), async (c) => {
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
    .delete("/:id", async (c) => {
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
    .post("/:id/:action{start|stop|restart|redeploy}", async (c) => {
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
    .put("/:id/source", validateJson(appSourceSchema), async (c) => {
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
    .post("/:id/deployments/:deploymentId/rollback", async (c) => {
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
    .route("/:id/files", fileRoutes(deps))
    .route("/:id/domains", appDomainRoutes(deps))
    .get("/:id/env", (c) => c.json<EnvResponse>({ env: apps.getEnv(c.req.param("id")) }))
    .put("/:id/env", validateJson(replaceEnvSchema), async (c) => {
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
    .get("/:id/deployments", (c) =>
      c.json<DeploymentsResponse>({ deployments: apps.deployments(c.req.param("id")) }),
    )
    .get("/:id/deployments/:deploymentId", (c) =>
      c.json<DeploymentResponse>({
        deployment: apps.deployment(c.req.param("id"), c.req.param("deploymentId")),
      }),
    )
    .get("/:id/logs", wsOrigin, logsSocket);
}
