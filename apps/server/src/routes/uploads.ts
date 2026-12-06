import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import type { UploadResponse } from "@aiodeploy/shared";
import { Hono } from "hono";
import type { AppDeps, AppEnv } from "../context.ts";
import { writeBodyToFile } from "../lib/body.ts";
import { AppError } from "../lib/errors.ts";
import { isZipFile } from "../lib/zip.ts";
import { requireRole } from "../middleware.ts";

const MAX_ZIP_BYTES = 200 * 1024 * 1024;

export function uploadRoutes({ workspace }: AppDeps) {
  return new Hono<AppEnv>().use(requireRole("owner", "admin")).post("/", async (c) => {
    await workspace.ensureUploads();
    await workspace.cleanupUploads();
    const uploadId = randomUUID();
    const path = workspace.uploadPath(uploadId);
    const size = await writeBodyToFile(c.req.raw, path, MAX_ZIP_BYTES);
    if (!(await isZipFile(path))) {
      await rm(path, { force: true });
      throw new AppError(400, "invalid_zip", "This is not a ZIP file");
    }
    return c.json<UploadResponse>({ uploadId, size }, 201);
  });
}
