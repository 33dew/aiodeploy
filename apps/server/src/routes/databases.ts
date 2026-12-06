import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import {
  type BackupResponse,
  type BackupsResponse,
  type BrowseResponse,
  backupSettingsSchema,
  browseSchema,
  createDatabaseSchema,
  type DatabaseCredentialsResponse,
  type DatabaseResponse,
  type DatabasesResponse,
  linkDatabaseSchema,
  type QueryResponse,
  type RedisKeysResponse,
  type RedisValueResponse,
  redisKeysQuerySchema,
  redisValueQuerySchema,
  runQuerySchema,
  type TablesResponse,
} from "@aiodeploy/shared";
import { Hono } from "hono";
import type { AppDeps, AppEnv } from "../context.ts";
import { recordAudit } from "../lib/audit.ts";
import { clientIp } from "../lib/client-ip.ts";
import { validateJson, validateQuery } from "../lib/validate.ts";
import { authOf, requireRole } from "../middleware.ts";

export function databaseRoutes(deps: AppDeps) {
  const { db, config, databases, backups } = deps;

  return new Hono<AppEnv>()
    .use(requireRole("owner", "admin"))
    .get("/", async (c) => c.json<DatabasesResponse>({ databases: await databases.list() }))
    .post("/", validateJson(createDatabaseSchema), async (c) => {
      const { user } = authOf(c);
      const input = c.req.valid("json");
      const database = await databases.create(input, user.id);
      recordAudit(db, {
        userId: user.id,
        action: "database.created",
        target: database.name,
        meta: { engine: database.engine, version: database.version },
        ip: clientIp(c, config.trustProxy),
      });
      return c.json<DatabaseResponse>({ database }, 201);
    })
    .get("/:id", async (c) =>
      c.json<DatabaseResponse>({ database: await databases.get(c.req.param("id")) }),
    )
    .get("/:id/credentials", async (c) => {
      const { user } = authOf(c);
      const credentials = await databases.credentials(c.req.param("id"));
      recordAudit(db, {
        userId: user.id,
        action: "database.credentials_viewed",
        target: databases.findRow(c.req.param("id")).name,
        ip: clientIp(c, config.trustProxy),
      });
      return c.json<DatabaseCredentialsResponse>({ credentials });
    })
    .post("/:id/:action{start|stop|restart}", async (c) => {
      const { user } = authOf(c);
      const id = c.req.param("id");
      const action = c.req.param("action");
      const database =
        action === "start"
          ? await databases.start(id)
          : action === "stop"
            ? await databases.stop(id)
            : await databases.restart(id);
      recordAudit(db, {
        userId: user.id,
        action: `database.${action}`,
        target: database.name,
        ip: clientIp(c, config.trustProxy),
      });
      return c.json<DatabaseResponse>({ database });
    })
    .get("/:id/tables", async (c) =>
      c.json<TablesResponse>({ tables: await databases.tables(c.req.param("id")) }),
    )
    .post("/:id/browse", validateJson(browseSchema), async (c) =>
      c.json<BrowseResponse>({
        result: await databases.browse(c.req.param("id"), c.req.valid("json")),
      }),
    )
    .post("/:id/query", validateJson(runQuerySchema), async (c) => {
      const { user } = authOf(c);
      const id = c.req.param("id");
      const { query } = c.req.valid("json");
      recordAudit(db, {
        userId: user.id,
        action: "database.query",
        target: databases.findRow(id).name,
        meta: { query: query.length > 500 ? `${query.slice(0, 500)}…` : query },
        ip: clientIp(c, config.trustProxy),
      });
      return c.json<QueryResponse>({ result: await databases.query(id, query) });
    })
    .get("/:id/keys", validateQuery(redisKeysQuerySchema), async (c) => {
      const { pattern, cursor } = c.req.valid("query");
      return c.json<RedisKeysResponse>({
        result: await databases.keys(c.req.param("id"), pattern, cursor),
      });
    })
    .get("/:id/keys/value", validateQuery(redisValueQuerySchema), async (c) =>
      c.json<RedisValueResponse>({
        result: await databases.value(c.req.param("id"), c.req.valid("query").key),
      }),
    )
    .get("/:id/backups", (c) => c.json<BackupsResponse>(backups.list(c.req.param("id"))))
    .post("/:id/backups", async (c) => {
      const { user } = authOf(c);
      const id = c.req.param("id");
      const backup = await backups.create(id, user.id);
      recordAudit(db, {
        userId: user.id,
        action: "database.backup_created",
        target: databases.findRow(id).name,
        meta: { backup: backup.fileName },
        ip: clientIp(c, config.trustProxy),
      });
      return c.json<BackupResponse>({ backup }, 202);
    })
    .put("/:id/backups/settings", validateJson(backupSettingsSchema), async (c) => {
      const { user } = authOf(c);
      const id = c.req.param("id");
      const settings = c.req.valid("json");
      const result = backups.updateSettings(id, settings);
      recordAudit(db, {
        userId: user.id,
        action: "database.backup_settings",
        target: databases.findRow(id).name,
        meta: settings,
        ip: clientIp(c, config.trustProxy),
      });
      return c.json<BackupsResponse>(result);
    })
    .get("/:id/backups/:backupId/download", async (c) => {
      const { user } = authOf(c);
      const id = c.req.param("id");
      const file = await backups.file(id, c.req.param("backupId"));
      recordAudit(db, {
        userId: user.id,
        action: "database.backup_downloaded",
        target: databases.findRow(id).name,
        meta: { backup: file.downloadName },
        ip: clientIp(c, config.trustProxy),
      });
      return new Response(Readable.toWeb(createReadStream(file.path)) as ReadableStream, {
        headers: {
          "content-type": "application/octet-stream",
          "content-length": String(file.size),
          "content-disposition": `attachment; filename="${file.downloadName}"`,
          "cache-control": "no-store",
        },
      });
    })
    .post("/:id/backups/:backupId/restore", async (c) => {
      const { user } = authOf(c);
      const id = c.req.param("id");
      const backup = await backups.restore(id, c.req.param("backupId"), user.id);
      recordAudit(db, {
        userId: user.id,
        action: "database.backup_restored",
        target: databases.findRow(id).name,
        meta: { backup: backup.fileName },
        ip: clientIp(c, config.trustProxy),
      });
      return c.json<BackupResponse>({ backup });
    })
    .delete("/:id/backups/:backupId", async (c) => {
      const { user } = authOf(c);
      const id = c.req.param("id");
      const removed = await backups.remove(id, c.req.param("backupId"));
      recordAudit(db, {
        userId: user.id,
        action: "database.backup_deleted",
        target: databases.findRow(id).name,
        meta: { backup: removed.fileName },
        ip: clientIp(c, config.trustProxy),
      });
      return c.body(null, 204);
    })
    .post("/:id/reset-password", async (c) => {
      const { user } = authOf(c);
      const database = await databases.resetPassword(c.req.param("id"), user.id);
      recordAudit(db, {
        userId: user.id,
        action: "database.password_reset",
        target: database.name,
        ip: clientIp(c, config.trustProxy),
      });
      return c.json<DatabaseResponse>({ database });
    })
    .post("/:id/links", validateJson(linkDatabaseSchema), async (c) => {
      const { user } = authOf(c);
      const { appId } = c.req.valid("json");
      const database = await databases.link(c.req.param("id"), appId, user.id);
      recordAudit(db, {
        userId: user.id,
        action: "database.linked",
        target: database.name,
        meta: { app: database.apps.find((app) => app.id === appId)?.name ?? appId },
        ip: clientIp(c, config.trustProxy),
      });
      return c.json<DatabaseResponse>({ database });
    })
    .delete("/:id/links/:appId", async (c) => {
      const { user } = authOf(c);
      const appId = c.req.param("appId");
      const appName = deps.apps.findApp(appId).name;
      const database = await databases.unlink(c.req.param("id"), appId, user.id);
      recordAudit(db, {
        userId: user.id,
        action: "database.unlinked",
        target: database.name,
        meta: { app: appName },
        ip: clientIp(c, config.trustProxy),
      });
      return c.json<DatabaseResponse>({ database });
    })
    .delete("/:id", async (c) => {
      const { user } = authOf(c);
      const id = c.req.param("id");
      backups.assertIdle(id);
      const removed = await databases.remove(id, user.id);
      await backups.purge(id);
      recordAudit(db, {
        userId: user.id,
        action: "database.deleted",
        target: removed.name,
        ip: clientIp(c, config.trustProxy),
      });
      return c.body(null, 204);
    });
}
