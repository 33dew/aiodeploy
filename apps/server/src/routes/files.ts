import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import {
  deleteFilesSchema,
  type FileContentResponse,
  type FileListResponse,
  type FileUsageResponse,
  type FileWriteResponse,
  pathBodySchema,
  renameFileSchema,
  writeFileSchema,
} from "@aiodeploy/shared";
import { type Context, Hono } from "hono";
import type { AppDeps, AppEnv } from "../context.ts";
import { recordAudit } from "../lib/audit.ts";
import { clientIp } from "../lib/client-ip.ts";
import { validateJson } from "../lib/validate.ts";
import { authOf } from "../middleware.ts";

function contentDisposition(name: string): string {
  const fallback = name.replace(/[^\x20-\x7e]|["\\]/g, "_");
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

export function fileRoutes({ db, config, apps, files }: AppDeps) {
  const appOf = (c: Context<AppEnv>) => apps.findApp(c.req.param("id") ?? "");
  const audit = (
    c: Context<AppEnv>,
    action: string,
    target: string,
    meta: Record<string, unknown>,
  ) =>
    recordAudit(db, {
      userId: authOf(c).user.id,
      action,
      target,
      meta,
      ip: clientIp(c, config.trustProxy),
    });

  return new Hono<AppEnv>()
    .get("/", async (c) => {
      const app = appOf(c);
      return c.json<FileListResponse>(await files.list(app.id, c.req.query("path") ?? ""));
    })
    .get("/usage", async (c) => c.json<FileUsageResponse>(await files.usage(appOf(c).id)))
    .get("/content", async (c) => {
      const app = appOf(c);
      return c.json<FileContentResponse>(await files.read(app.id, c.req.query("path") ?? ""));
    })
    .put("/content", validateJson(writeFileSchema), async (c) => {
      const app = appOf(c);
      const { path, content, expectedModifiedAt } = c.req.valid("json");
      const result = await files.write(app.id, path, content, expectedModifiedAt);
      audit(c, "app.file_written", app.name, { path: result.path });
      return c.json<FileWriteResponse>(result);
    })
    .put("/upload", async (c) => {
      const app = appOf(c);
      const result = await files.upload(app.id, c.req.query("path") ?? "", c.req.raw);
      audit(c, "app.file_uploaded", app.name, { path: result.path, size: result.size });
      return c.json<FileWriteResponse>(result, 201);
    })
    .get("/download", async (c) => {
      const app = appOf(c);
      const file = await files.download(app.id, c.req.query("path") ?? "");
      return new Response(Readable.toWeb(createReadStream(file.abs)) as ReadableStream, {
        headers: {
          "Content-Type": "application/octet-stream",
          "Content-Length": String(file.size),
          "Content-Disposition": contentDisposition(file.name),
          "Cache-Control": "no-store",
        },
      });
    })
    .post("/mkdir", validateJson(pathBodySchema), async (c) => {
      const app = appOf(c);
      return c.json(await files.mkdir(app.id, c.req.valid("json").path), 201);
    })
    .post("/rename", validateJson(renameFileSchema), async (c) => {
      const app = appOf(c);
      const { from, to } = c.req.valid("json");
      const result = await files.rename(app.id, from, to);
      audit(c, "app.file_renamed", app.name, { from, to: result.path });
      return c.json(result);
    })
    .post("/delete", validateJson(deleteFilesSchema), async (c) => {
      const app = appOf(c);
      const result = await files.remove(app.id, c.req.valid("json").paths);
      audit(c, "app.files_deleted", app.name, { paths: result.removed });
      return c.json(result);
    })
    .post("/extract", validateJson(pathBodySchema), async (c) => {
      const app = appOf(c);
      const result = await files.extract(app.id, c.req.valid("json").path);
      audit(c, "app.file_extracted", app.name, { path: result.path });
      return c.json(result);
    });
}
