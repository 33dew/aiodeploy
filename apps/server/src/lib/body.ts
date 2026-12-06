import { createWriteStream } from "node:fs";
import { rm } from "node:fs/promises";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import { AppError } from "./errors.ts";

export async function writeBodyToFile(
  request: Request,
  path: string,
  maxBytes: number,
): Promise<number> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > maxBytes) {
    throw new AppError(
      413,
      "too_large",
      `File is larger than ${Math.round(maxBytes / 1024 / 1024)} MB`,
    );
  }
  if (!request.body) {
    throw new AppError(400, "empty_body", "No file was sent");
  }
  let size = 0;
  const limiter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      size += chunk.length;
      if (size > maxBytes) {
        callback(
          new AppError(
            413,
            "too_large",
            `File is larger than ${Math.round(maxBytes / 1024 / 1024)} MB`,
          ),
        );
        return;
      }
      callback(null, chunk);
    },
  });
  try {
    await pipeline(
      Readable.fromWeb(request.body as unknown as WebReadableStream),
      limiter,
      createWriteStream(path, { mode: 0o600 }),
    );
    return size;
  } catch (error) {
    await rm(path, { force: true });
    throw error instanceof AppError
      ? error
      : new AppError(400, "upload_failed", "The upload was interrupted");
  }
}
