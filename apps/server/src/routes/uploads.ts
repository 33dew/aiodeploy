import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import type { UploadResponse } from "@aiodeploy/shared";
import { Hono } from "hono";
import type { AppDeps, AppEnv } from "../context.ts";
import { hasAnyAppPermission } from "../lib/access.ts";
import { writeBodyToFile } from "../lib/body.ts";
import { AppError } from "../lib/errors.ts";
import { isZipFile } from "../lib/zip.ts";
import { authOf, requireAuth } from "../middleware.ts";

const MAX_ZIP_BYTES = 200 * 1024 * 1024;

export function uploadRoutes({ db, workspace }: AppDeps) {
  return new Hono<AppEnv>().use(requireAuth).post("/", async (c) => {
    if (!hasAnyAppPermission(db, authOf(c).user, "settings")) {
      throw new AppError(403, "forbidden", "You do not have permission to do this");
    }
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
