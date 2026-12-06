import type { ApiErrorBody } from "@aiodeploy/shared";
import { ApiError } from "./api";

export type UploadHandle<T> = { promise: Promise<T>; abort: () => void };

export function uploadFile<T>(
  path: string,
  file: Blob,
  options: { method?: "POST" | "PUT"; contentType?: string; onProgress?: (share: number) => void },
): UploadHandle<T> {
  const xhr = new XMLHttpRequest();
  const promise = new Promise<T>((resolve, reject) => {
    xhr.open(options.method ?? "POST", `/api${path}`);
    xhr.withCredentials = true;
    xhr.setRequestHeader("Content-Type", options.contentType ?? "application/octet-stream");
    xhr.setRequestHeader("Accept", "application/json");
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        options.onProgress?.(event.loaded / event.total);
      }
    };
    xhr.onload = () => {
      let data: unknown = null;
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        data = null;
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(data as T);
        return;
      }
      const error = (data as ApiErrorBody | null)?.error;
      reject(
        new ApiError(
          xhr.status,
          error?.code ?? "upload_failed",
          error?.message ?? `Upload failed with status ${xhr.status}`,
        ),
      );
    };
    xhr.onerror = () =>
      reject(new ApiError(0, "network_error", "Upload failed. Check your connection."));
    xhr.onabort = () => reject(new ApiError(0, "aborted", "Upload cancelled"));
    xhr.send(file);
  });
  return { promise, abort: () => xhr.abort() };
}
