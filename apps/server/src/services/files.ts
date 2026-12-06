import { randomBytes } from "node:crypto";
import type { Stats } from "node:fs";
import {
  lstat,
  mkdir,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join, posix, sep } from "node:path";
import type { FileEntry, FileUsageResponse } from "@aiodeploy/shared";
import { writeBodyToFile } from "../lib/body.ts";
import { AppError } from "../lib/errors.ts";
import { extractZip, ZipError } from "../lib/zip.ts";
import type { Workspace } from "./workspace.ts";

const MAX_EDIT_BYTES = 2 * 1024 * 1024;
const MAX_UPLOAD_BYTES = 200 * 1024 * 1024;
const USAGE_ENTRY_LIMIT = 100_000;
const PROTECTED = new Set(["source", "data"]);

type Target = { root: string; rel: string; abs: string };

export function normalizeRelative(input: string): string {
  if (input.includes("\0")) {
    throw new AppError(400, "invalid_path", "Invalid path");
  }
  return posix
    .normalize(`/${input.replace(/\\/g, "/")}`)
    .replace(/^\/+/, "")
    .replace(/\/+$/, "");
}

function isInside(root: string, path: string): boolean {
  return path === root || path.startsWith(`${root}${sep}`);
}

function notFound(): AppError {
  return new AppError(404, "file_not_found", "File or folder not found");
}

function entryType(info: Stats): FileEntry["type"] | null {
  if (info.isSymbolicLink()) return "symlink";
  if (info.isDirectory()) return "dir";
  if (info.isFile()) return "file";
  return null;
}

export type FileService = ReturnType<typeof createFileService>;

export function createFileService(workspace: Workspace) {
  async function rootOf(appId: string): Promise<string> {
    const root = workspace.appDir(appId);
    await mkdir(root, { recursive: true });
    return realpath(root);
  }

  async function resolveTarget(
    appId: string,
    input: string,
    options: { follow: boolean; mustExist: boolean },
  ): Promise<Target> {
    const root = await rootOf(appId);
    const rel = normalizeRelative(input);
    if (!rel) {
      return { root, rel, abs: root };
    }
    const realParent = await realpath(dirname(join(root, rel))).catch(() => null);
    if (!realParent || !isInside(root, realParent)) {
      throw notFound();
    }
    const abs = join(realParent, basename(rel));
    if (options.follow) {
      const real = await realpath(abs).catch(() => null);
      if (real && !isInside(root, real)) {
        throw new AppError(403, "outside_app", "This link points outside the app folder");
      }
      if (!real) {
        if (options.mustExist || (await lstat(abs).catch(() => null))) {
          throw notFound();
        }
        return { root, rel, abs };
      }
      return { root, rel, abs: real };
    }
    if (options.mustExist && !(await lstat(abs).catch(() => null))) {
      throw notFound();
    }
    return { root, rel, abs };
  }

  function assertMutable(rel: string) {
    if (!rel || (!rel.includes("/") && PROTECTED.has(rel))) {
      throw new AppError(400, "protected_path", "This folder is managed by aiodeploy");
    }
  }

  async function atomicWrite(abs: string, content: string): Promise<void> {
    const temp = join(dirname(abs), `.${basename(abs)}.aio-${randomBytes(4).toString("hex")}`);
    try {
      const existing = await stat(abs).catch(() => null);
      await writeFile(temp, content, { mode: existing ? existing.mode & 0o777 : 0o644 });
      await rename(temp, abs);
    } finally {
      await rm(temp, { force: true });
    }
  }

  return {
    async list(appId: string, path: string): Promise<{ path: string; entries: FileEntry[] }> {
      const target = await resolveTarget(appId, path, { follow: true, mustExist: true });
      const info = await stat(target.abs);
      if (!info.isDirectory()) {
        throw new AppError(400, "not_a_directory", "Not a folder");
      }
      const names = await readdir(target.abs);
      const entries: FileEntry[] = [];
      for (const name of names) {
        const entryInfo = await lstat(join(target.abs, name)).catch(() => null);
        const type = entryInfo ? entryType(entryInfo) : null;
        if (!entryInfo || !type) {
          continue;
        }
        entries.push({
          name,
          type,
          size: type === "file" ? entryInfo.size : 0,
          modifiedAt: Math.floor(entryInfo.mtimeMs),
        });
      }
      entries.sort((a, b) =>
        a.type === "dir" && b.type !== "dir"
          ? -1
          : b.type === "dir" && a.type !== "dir"
            ? 1
            : a.name.localeCompare(b.name),
      );
      return { path: target.rel, entries };
    },

    async read(appId: string, path: string) {
      const target = await resolveTarget(appId, path, { follow: true, mustExist: true });
      const info = await stat(target.abs);
      if (!info.isFile()) {
        throw new AppError(400, "not_a_file", "Not a file");
      }
      if (info.size > MAX_EDIT_BYTES) {
        throw new AppError(
          413,
          "file_too_large",
          "File is too large to edit here. Download it instead.",
        );
      }
      const buffer = await readFile(target.abs);
      if (buffer.subarray(0, 8000).includes(0)) {
        throw new AppError(
          415,
          "binary_file",
          "This looks like a binary file. Download it instead.",
        );
      }
      return {
        path: target.rel,
        content: buffer.toString("utf8"),
        size: info.size,
        modifiedAt: Math.floor(info.mtimeMs),
      };
    },

    async write(appId: string, path: string, content: string, expectedModifiedAt?: number) {
      const target = await resolveTarget(appId, path, { follow: true, mustExist: false });
      assertMutable(target.rel);
      const existing = await stat(target.abs).catch(() => null);
      if (existing?.isDirectory()) {
        throw new AppError(400, "not_a_file", "A folder with this name exists");
      }
      if (
        existing &&
        expectedModifiedAt !== undefined &&
        Math.floor(existing.mtimeMs) !== expectedModifiedAt
      ) {
        throw new AppError(409, "file_changed", "The file was changed since you opened it");
      }
      await atomicWrite(target.abs, content);
      const info = await stat(target.abs);
      return { path: target.rel, size: info.size, modifiedAt: Math.floor(info.mtimeMs) };
    },

    async upload(appId: string, path: string, request: Request) {
      const target = await resolveTarget(appId, path, { follow: true, mustExist: false });
      assertMutable(target.rel);
      const existing = await stat(target.abs).catch(() => null);
      if (existing?.isDirectory()) {
        throw new AppError(400, "not_a_file", "A folder with this name exists");
      }
      const temp = join(
        dirname(target.abs),
        `.${basename(target.abs)}.aio-upload-${randomBytes(4).toString("hex")}`,
      );
      try {
        await writeBodyToFile(request, temp, MAX_UPLOAD_BYTES);
        await rename(temp, target.abs);
      } finally {
        await rm(temp, { force: true });
      }
      const info = await stat(target.abs);
      return { path: target.rel, size: info.size, modifiedAt: Math.floor(info.mtimeMs) };
    },

    async mkdir(appId: string, path: string) {
      const target = await resolveTarget(appId, path, { follow: true, mustExist: false });
      assertMutable(target.rel);
      try {
        await mkdir(target.abs, { mode: 0o755 });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "EEXIST") {
          throw new AppError(409, "already_exists", "Something with this name already exists");
        }
        throw error;
      }
      return { path: target.rel };
    },

    async rename(appId: string, from: string, to: string) {
      const source = await resolveTarget(appId, from, { follow: false, mustExist: true });
      const destination = await resolveTarget(appId, to, { follow: false, mustExist: false });
      assertMutable(source.rel);
      assertMutable(destination.rel);
      if (await lstat(destination.abs).catch(() => null)) {
        throw new AppError(409, "already_exists", "Something with this name already exists");
      }
      await rename(source.abs, destination.abs);
      return { path: destination.rel };
    },

    async remove(appId: string, paths: string[]) {
      const targets = await Promise.all(
        paths.map((path) => resolveTarget(appId, path, { follow: false, mustExist: true })),
      );
      for (const target of targets) {
        assertMutable(target.rel);
      }
      for (const target of targets) {
        await rm(target.abs, { recursive: true, force: true });
      }
      return { removed: targets.map((target) => target.rel) };
    },

    async download(appId: string, path: string) {
      const target = await resolveTarget(appId, path, { follow: true, mustExist: true });
      const info = await stat(target.abs);
      if (!info.isFile()) {
        throw new AppError(400, "not_a_file", "Only files can be downloaded");
      }
      return { abs: target.abs, name: basename(target.abs), size: info.size };
    },

    async extract(appId: string, path: string) {
      const target = await resolveTarget(appId, path, { follow: true, mustExist: true });
      const info = await stat(target.abs);
      if (!info.isFile()) {
        throw new AppError(400, "not_a_file", "Not a file");
      }
      const base = basename(target.abs).replace(/\.zip$/i, "") || "extracted";
      const destination = join(dirname(target.abs), base);
      if (await lstat(destination).catch(() => null)) {
        throw new AppError(409, "already_exists", `A folder named "${base}" already exists`);
      }
      try {
        await mkdir(destination);
        const result = await extractZip(target.abs, destination);
        const root = await rootOf(appId);
        return { path: destination.slice(root.length + 1), ...result };
      } catch (error) {
        await rm(destination, { recursive: true, force: true });
        if (error instanceof ZipError) {
          throw new AppError(400, "invalid_zip", error.message);
        }
        throw error;
      }
    },

    async usage(appId: string): Promise<FileUsageResponse> {
      const root = await rootOf(appId);
      let bytes = 0;
      let files = 0;
      let seen = 0;
      const stack = [root];
      while (stack.length > 0 && seen < USAGE_ENTRY_LIMIT) {
        const dir = stack.pop() as string;
        const names = await readdir(dir).catch(() => [] as string[]);
        for (const name of names) {
          seen += 1;
          const info = await lstat(join(dir, name)).catch(() => null);
          if (info?.isDirectory()) {
            stack.push(join(dir, name));
          } else if (info?.isFile()) {
            bytes += info.size;
            files += 1;
          }
        }
      }
      return { bytes, files, truncated: seen >= USAGE_ENTRY_LIMIT };
    },
  };
}
