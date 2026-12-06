import type { ApiErrorBody } from "@aiodeploy/shared";
import { createNodeWebSocket } from "@hono/node-ws";
import { Hono } from "hono";
import { secureHeaders } from "hono/secure-headers";
import type { AppDeps, AppEnv } from "./context.ts";
import { permissionsFor } from "./lib/access.ts";
import { AppError } from "./lib/errors.ts";
import { originCheck, sessionLoader } from "./middleware.ts";
import { appRoutes } from "./routes/apps.ts";
import { auditRoutes } from "./routes/audit.ts";
import { authRoutes } from "./routes/auth.ts";
import { databaseRoutes } from "./routes/databases.ts";
import { domainRoutes } from "./routes/domains.ts";
import { healthRoutes } from "./routes/health.ts";
import { inviteRoutes } from "./routes/invites.ts";
import { serverRoutes } from "./routes/server.ts";
import { setupRoutes } from "./routes/setup.ts";
import { uploadRoutes } from "./routes/uploads.ts";
import { userRoutes } from "./routes/users.ts";
import { mountWebUi } from "./static.ts";
import { appLogsSocket } from "./ws/app-logs.ts";

export type CreateAppOptions = AppDeps & { webUiDir?: string };

function errorBody(code: string, message: string): ApiErrorBody {
  return { error: { code, message } };
}

export function createApp(options: CreateAppOptions) {
  const { webUiDir, ...deps } = options;
  const app = new Hono<AppEnv>();
  const { upgradeWebSocket, injectWebSocket } = createNodeWebSocket({ app });

  const api = new Hono<AppEnv>()
    .use(originCheck(deps))
    .use(sessionLoader(deps))
    .route("/health", healthRoutes())
    .route("/setup", setupRoutes(deps))
    .route("/auth", authRoutes(deps))
    .route("/audit", auditRoutes(deps))
    .route("/server", serverRoutes(deps))
    .route("/uploads", uploadRoutes(deps))
    .route("/domains", domainRoutes(deps))
    .route("/databases", databaseRoutes(deps))
    .route(
      "/apps",
      appRoutes(
        deps,
        appLogsSocket(upgradeWebSocket, deps.apps, deps.driver, (c) => {
          const auth = c.get("auth");
          return auth
            ? permissionsFor(deps.db, auth.user, c.req.param("id") ?? "").includes("console")
            : false;
        }),
      ),
    )
    .route("/users", userRoutes(deps))
    .route("/invites", inviteRoutes(deps))
    .all("*", (c) => c.json(errorBody("not_found", "Not found"), 404));

  app.use(secureHeaders());
  app.route("/api", api);

  app.onError((err, c) => {
    if (err instanceof AppError) {
      return c.json(errorBody(err.code, err.message), err.status);
    }
    console.error(err);
    return c.json(errorBody("internal_error", "Internal server error"), 500);
  });

  if (webUiDir) {
    mountWebUi(app, webUiDir);
  }

  return { app, injectWebSocket };
}
