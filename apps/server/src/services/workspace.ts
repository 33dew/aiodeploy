import { mkdir, readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";

const UPLOAD_TTL_MS = 60 * 60 * 1000;

export type Workspace = ReturnType<typeof createWorkspace>;

export function createWorkspace(dataDir: string) {
  const appsRoot = join(dataDir, "apps");
  const uploadsRoot = join(dataDir, "uploads");

  const appDir = (appId: string) => join(appsRoot, appId);

  return {
    appDir,
    sourceDir: (appId: string) => join(appDir(appId), "source"),
    dataDir: (appId: string) => join(appDir(appId), "data"),
    uploadPath: (uploadId: string) => join(uploadsRoot, `${uploadId}.zip`),
    uploadsRoot,

    async ensureApp(appId: string, withSource: boolean): Promise<void> {
      await mkdir(join(appDir(appId), "data"), { recursive: true, mode: 0o755 });
      if (withSource) {
        await mkdir(join(appDir(appId), "source"), { recursive: true, mode: 0o755 });
      }
    },

    async removeApp(appId: string): Promise<void> {
      await rm(appDir(appId), { recursive: true, force: true });
    },

    async ensureUploads(): Promise<void> {
      await mkdir(uploadsRoot, { recursive: true, mode: 0o700 });
    },

    async cleanupUploads(now = Date.now()): Promise<void> {
      const names = await readdir(uploadsRoot).catch(() => [] as string[]);
      await Promise.all(
        names.map(async (name) => {
          const path = join(uploadsRoot, name);
          const info = await stat(path).catch(() => null);
          if (info && now - info.mtimeMs > UPLOAD_TTL_MS) {
            await rm(path, { force: true });
          }
        }),
      );
    },
  };
}
