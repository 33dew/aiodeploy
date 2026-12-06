import { createWriteStream } from "node:fs";
import { type FileHandle, mkdir, open } from "node:fs/promises";
import { dirname, join, posix } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createInflateRaw } from "node:zlib";

export class ZipError extends Error {}

export type ZipEntry = {
  name: string;
  isDir: boolean;
  isSymlink: boolean;
  method: number;
  compressedSize: number;
  size: number;
  localHeaderOffset: number;
  flags: number;
};

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;

async function readAt(handle: FileHandle, position: number, length: number): Promise<Buffer> {
  const buffer = Buffer.alloc(length);
  const { bytesRead } = await handle.read(buffer, 0, length, position);
  return buffer.subarray(0, bytesRead);
}

export async function readZipEntries(handle: FileHandle): Promise<ZipEntry[]> {
  const { size } = await handle.stat();
  const tailLength = Math.min(size, 65_557);
  const tail = await readAt(handle, size - tailLength, tailLength);
  let eocd = -1;
  for (let index = tail.length - 22; index >= 0; index--) {
    if (tail.readUInt32LE(index) === EOCD_SIGNATURE) {
      eocd = index;
      break;
    }
  }
  if (eocd < 0) {
    throw new ZipError("Not a valid ZIP file");
  }
  const count = tail.readUInt16LE(eocd + 10);
  const centralSize = tail.readUInt32LE(eocd + 12);
  const centralOffset = tail.readUInt32LE(eocd + 16);
  if (centralOffset === 0xffffffff || count === 0xffff) {
    throw new ZipError("ZIP64 archives are not supported");
  }
  const central = await readAt(handle, centralOffset, centralSize);
  const entries: ZipEntry[] = [];
  let offset = 0;
  for (let index = 0; index < count; index++) {
    if (central.readUInt32LE(offset) !== CENTRAL_SIGNATURE) {
      throw new ZipError("Corrupted ZIP central directory");
    }
    const versionMadeBy = central.readUInt16LE(offset + 4);
    const flags = central.readUInt16LE(offset + 8);
    const method = central.readUInt16LE(offset + 10);
    const compressedSize = central.readUInt32LE(offset + 20);
    const uncompressedSize = central.readUInt32LE(offset + 24);
    const nameLength = central.readUInt16LE(offset + 28);
    const extraLength = central.readUInt16LE(offset + 30);
    const commentLength = central.readUInt16LE(offset + 32);
    const externalAttributes = central.readUInt32LE(offset + 38);
    const localHeaderOffset = central.readUInt32LE(offset + 42);
    const name = central.toString("utf8", offset + 46, offset + 46 + nameLength);
    const unixMode = versionMadeBy >> 8 === 3 ? externalAttributes >>> 16 : 0;
    entries.push({
      name,
      isDir: name.endsWith("/"),
      isSymlink: (unixMode & 0o170000) === 0o120000,
      method,
      compressedSize,
      size: uncompressedSize,
      localHeaderOffset,
      flags,
    });
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

export function safeEntryPath(name: string): string | null {
  const normalized = posix.normalize(`/${name.replace(/\\/g, "/")}`).replace(/^\/+/, "");
  if (!normalized || normalized === "." || normalized.includes("\0")) {
    return null;
  }
  if (normalized.split("/").some((part) => part === "..")) {
    return null;
  }
  return normalized.replace(/\/+$/, "");
}

function commonRoot(paths: string[]): string | null {
  const roots = new Set(paths.map((path) => path.split("/")[0]));
  if (roots.size !== 1 || paths.every((path) => !path.includes("/"))) {
    return null;
  }
  return [...roots][0] ?? null;
}

export type ExtractOptions = {
  stripSingleRoot?: boolean;
  maxBytes?: number;
  maxEntries?: number;
};

export async function extractZip(
  zipPath: string,
  destination: string,
  options: ExtractOptions = {},
): Promise<{ files: number; bytes: number }> {
  const { stripSingleRoot = false, maxBytes = 2 * 1024 ** 3, maxEntries = 50_000 } = options;
  const handle = await open(zipPath, "r");
  try {
    const entries = (await readZipEntries(handle)).filter((entry) => !entry.isSymlink);
    if (entries.length > maxEntries) {
      throw new ZipError(`ZIP has more than ${maxEntries} entries`);
    }
    const resolved = entries.flatMap((entry) => {
      const path = safeEntryPath(entry.name);
      return path && !path.split("/").includes("__MACOSX") ? [{ entry, path }] : [];
    });
    const root = stripSingleRoot ? commonRoot(resolved.map((item) => item.path)) : null;
    let bytes = 0;
    let files = 0;
    for (const { entry, path } of resolved) {
      const relative = root ? path.slice(root.length + 1) : path;
      if (!relative) {
        continue;
      }
      const target = join(destination, relative);
      if (entry.isDir) {
        await mkdir(target, { recursive: true });
        continue;
      }
      if (entry.flags & 0x1) {
        throw new ZipError("Encrypted ZIP files are not supported");
      }
      if (entry.method !== 0 && entry.method !== 8) {
        throw new ZipError(`Unsupported compression in ${relative}`);
      }
      const local = await readAt(handle, entry.localHeaderOffset, 30);
      if (local.readUInt32LE(0) !== LOCAL_SIGNATURE) {
        throw new ZipError("Corrupted ZIP entry");
      }
      const dataStart =
        entry.localHeaderOffset + 30 + local.readUInt16LE(26) + local.readUInt16LE(28);
      await mkdir(dirname(target), { recursive: true });
      let written = 0;
      const limiter = new Transform({
        transform(chunk: Buffer, _encoding, callback) {
          written += chunk.length;
          if (written > entry.size || bytes + written > maxBytes) {
            callback(new ZipError("ZIP content is larger than allowed"));
            return;
          }
          callback(null, chunk);
        },
      });
      const raw =
        entry.compressedSize === 0
          ? Readable.from([])
          : handle.createReadStream({
              start: dataStart,
              end: dataStart + entry.compressedSize - 1,
              autoClose: false,
            });
      if (entry.method === 8) {
        await pipeline(raw, createInflateRaw(), limiter, createWriteStream(target));
      } else {
        await pipeline(raw, limiter, createWriteStream(target));
      }
      bytes += written;
      files += 1;
    }
    return { files, bytes };
  } finally {
    await handle.close();
  }
}

export async function isZipFile(path: string): Promise<boolean> {
  const handle = await open(path, "r");
  try {
    const head = await readAt(handle, 0, 4);
    return (
      head.length === 4 &&
      (head.readUInt32LE(0) === LOCAL_SIGNATURE || head.readUInt32LE(0) === EOCD_SIGNATURE)
    );
  } finally {
    await handle.close();
  }
}
