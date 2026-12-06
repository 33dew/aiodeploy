import { createReadStream } from "node:fs";
import { lstat, readdir, readlink } from "node:fs/promises";
import { join } from "node:path";
import { Readable } from "node:stream";

const BLOCK = 512;

export type VirtualFile = { path: string; content: string | Buffer; mode?: number };

export type TarSourceOptions = {
  root: string;
  ignore?: (relativePath: string, isDir: boolean) => boolean;
  extraFiles?: VirtualFile[];
  maxBytes?: number;
};

type Entry = {
  path: string;
  type: "file" | "dir" | "symlink";
  mode: number;
  size: number;
  mtime: number;
  linkTarget?: string;
};

function octal(value: number, length: number): string {
  return value.toString(8).padStart(length - 1, "0");
}

function writeString(buffer: Buffer, value: string, offset: number, length: number) {
  buffer.write(value, offset, Math.min(length, Buffer.byteLength(value)), "utf8");
}

function header(fields: {
  name: string;
  mode: number;
  size: number;
  mtime: number;
  type: string;
  linkName?: string;
}): Buffer {
  const block = Buffer.alloc(BLOCK);
  writeString(block, fields.name, 0, 100);
  writeString(block, octal(fields.mode & 0o7777, 8), 100, 8);
  writeString(block, octal(0, 8), 108, 8);
  writeString(block, octal(0, 8), 116, 8);
  writeString(block, octal(fields.size, 12), 124, 12);
  writeString(block, octal(Math.floor(fields.mtime / 1000), 12), 136, 12);
  block.fill(" ", 148, 156);
  writeString(block, fields.type, 156, 1);
  if (fields.linkName) {
    writeString(block, fields.linkName, 157, 100);
  }
  writeString(block, "ustar", 257, 6);
  writeString(block, "00", 263, 2);
  let sum = 0;
  for (const byte of block) {
    sum += byte;
  }
  writeString(block, `${octal(sum, 7)}\0`, 148, 8);
  return block;
}

function paxRecord(key: string, value: string): string {
  const body = ` ${key}=${value}\n`;
  let length = Buffer.byteLength(body);
  let total = length + String(length).length;
  while (total !== length + String(total).length) {
    length = total;
    total = Buffer.byteLength(body) + String(total).length;
  }
  return `${total}${body}`;
}

function padding(size: number): Buffer {
  const remainder = size % BLOCK;
  return remainder === 0 ? Buffer.alloc(0) : Buffer.alloc(BLOCK - remainder);
}

function* entryHeaders(entry: Entry): Generator<Buffer> {
  const name = entry.type === "dir" ? `${entry.path}/` : entry.path;
  const records: string[] = [];
  if (Buffer.byteLength(name) > 100) {
    records.push(paxRecord("path", name));
  }
  if (entry.linkTarget && Buffer.byteLength(entry.linkTarget) > 100) {
    records.push(paxRecord("linkpath", entry.linkTarget));
  }
  if (records.length > 0) {
    const body = Buffer.from(records.join(""), "utf8");
    yield header({
      name: "PaxHeader",
      mode: 0o644,
      size: body.length,
      mtime: entry.mtime,
      type: "x",
    });
    yield body;
    yield padding(body.length);
  }
  yield header({
    name: name.slice(0, 100),
    mode: entry.mode,
    size: entry.type === "file" ? entry.size : 0,
    mtime: entry.mtime,
    type: entry.type === "file" ? "0" : entry.type === "dir" ? "5" : "2",
    linkName: entry.linkTarget?.slice(0, 100),
  });
}

async function* walk(
  root: string,
  relative: string,
  ignore: TarSourceOptions["ignore"],
): AsyncGenerator<Entry> {
  const names = (await readdir(join(root, relative))).sort();
  for (const name of names) {
    const path = relative ? `${relative}/${name}` : name;
    const full = join(root, path);
    const stats = await lstat(full);
    const isDir = stats.isDirectory();
    if (ignore?.(path, isDir)) {
      continue;
    }
    if (stats.isSymbolicLink()) {
      yield {
        path,
        type: "symlink",
        mode: 0o777,
        size: 0,
        mtime: stats.mtimeMs,
        linkTarget: await readlink(full),
      };
    } else if (isDir) {
      yield { path, type: "dir", mode: stats.mode, size: 0, mtime: stats.mtimeMs };
      yield* walk(root, path, ignore);
    } else if (stats.isFile()) {
      yield { path, type: "file", mode: stats.mode, size: stats.size, mtime: stats.mtimeMs };
    }
  }
}

export class TarLimitError extends Error {}

export function createTarStream(options: TarSourceOptions): Readable {
  const { root, ignore, extraFiles = [], maxBytes = Number.POSITIVE_INFINITY } = options;
  async function* generate(): AsyncGenerator<Buffer> {
    let total = 0;
    const extraPaths = new Set(extraFiles.map((file) => file.path));
    for await (const entry of walk(root, "", ignore)) {
      if (extraPaths.has(entry.path)) {
        continue;
      }
      total += entry.size;
      if (total > maxBytes) {
        throw new TarLimitError(
          `Build context is larger than ${Math.round(maxBytes / 1024 / 1024)} MB`,
        );
      }
      yield* entryHeaders(entry);
      if (entry.type === "file") {
        let written = 0;
        for await (const chunk of createReadStream(join(root, entry.path))) {
          const buffer = chunk as Buffer;
          const slice = buffer.subarray(0, Math.max(0, entry.size - written));
          written += slice.length;
          yield slice;
        }
        if (written < entry.size) {
          yield Buffer.alloc(entry.size - written);
        }
        yield padding(entry.size);
      }
    }
    for (const file of extraFiles) {
      const content = typeof file.content === "string" ? Buffer.from(file.content) : file.content;
      yield* entryHeaders({
        path: file.path,
        type: "file",
        mode: file.mode ?? 0o644,
        size: content.length,
        mtime: Date.now(),
      });
      yield content;
      yield padding(content.length);
    }
    yield Buffer.alloc(BLOCK * 2);
  }
  return Readable.from(generate());
}

export function singleFileTar(
  name: string,
  source: Readable,
  size: number,
  mode = 0o644,
): Readable {
  return Readable.from(
    (async function* () {
      yield header({ name, mode, size, mtime: Date.now(), type: "0" });
      let written = 0;
      for await (const chunk of source) {
        written += (chunk as Buffer).length;
        yield chunk as Buffer;
      }
      if (written !== size) {
        throw new Error(`File size changed while packing ${name}`);
      }
      yield padding(size);
      yield Buffer.alloc(BLOCK * 2);
    })(),
  );
}
