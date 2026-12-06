import type { ServerNetworkResponse, ServerStatsResponse } from "@aiodeploy/shared";
import { Hono } from "hono";
import type { AppDeps, AppEnv } from "../context.ts";
import { requireAuth } from "../middleware.ts";
import { VERSION } from "../version.ts";

export function serverRoutes(deps: AppDeps) {
  return new Hono<AppEnv>()
    .get("/stats", requireAuth, (c) =>
      c.json<ServerStatsResponse>({ stats: deps.monitor.snapshot(), version: VERSION }),
    )
    .get("/network", requireAuth, async (c) => {
      const panelDomain = deps.domains.panelDomain();
      return c.json<ServerNetworkResponse>({
        addresses: await deps.domains.addresses(),
        panelDomain,
        panelUrl: panelDomain ? `https://${panelDomain}` : (deps.config.publicUrl ?? null),
        proxy: deps.domains.proxyStatus(),
      });
    });
}
