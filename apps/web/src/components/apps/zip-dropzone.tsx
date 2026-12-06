import type { UploadResponse } from "@aiodeploy/shared";
import { FileArchive, Upload, X } from "lucide-react";
import { type DragEvent, useId, useRef, useState } from "react";
import { formatBytes } from "@/lib/format";
import { type UploadHandle, uploadFile } from "@/lib/upload";
import { cn } from "@/lib/utils";
import { Button } from "../ui/button";

export type UploadedZip = { uploadId: string; name: string; size: number };

const MAX_BYTES = 200 * 1024 * 1024;

export function ZipDropzone({
  value,
  onChange,
  error,
}: {
  value: UploadedZip | null;
  onChange: (value: UploadedZip | null) => void;
  error?: string;
}) {
  const inputId = useId();
  const [dragging, setDragging] = useState(false);
  const [progress, setProgress] = useState<{ name: string; share: number } | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const handle = useRef<UploadHandle<UploadResponse> | null>(null);

  function start(file: File) {
    setFailure(null);
    if (!/\.zip$/i.test(file.name)) {
      setFailure("Choose a .zip file");
      return;
    }
    if (file.size > MAX_BYTES) {
      setFailure("The ZIP is larger than 200 MB");
      return;
    }
    setProgress({ name: file.name, share: 0 });
    const upload = uploadFile<UploadResponse>("/uploads", file, {
      contentType: "application/zip",
      onProgress: (share) => setProgress({ name: file.name, share }),
    });
    handle.current = upload;
    upload.promise
      .then((result) => onChange({ uploadId: result.uploadId, name: file.name, size: result.size }))
      .catch((reason: unknown) => {
        setFailure(reason instanceof Error ? reason.message : "Upload failed");
      })
      .finally(() => {
        setProgress(null);
        handle.current = null;
      });
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files[0];
    if (file) {
      start(file);
    }
  }

  const message = failure ?? error;

  if (progress) {
    return (
      <div className="callout items-center gap-3">
        <FileArchive size={18} strokeWidth={1.7} className="text-ac2" aria-hidden="true" />
        <span className="flex min-w-0 flex-1 flex-col gap-1.5">
          <span className="flex justify-between gap-2">
            <span className="mono trunc" style={{ fontSize: 12 }}>
              {progress.name}
            </span>
            <span className="mono faint" style={{ fontSize: 11.5 }}>
              {Math.round(progress.share * 100)}%
            </span>
          </span>
          <span className="bar" style={{ height: 4 }}>
            <i style={{ width: `${progress.share * 100}%` }} />
          </span>
        </span>
        <Button
          variant="ghost"
          size="sm"
          icon
          aria-label="Cancel upload"
          onClick={() => handle.current?.abort()}
        >
          <X strokeWidth={1.7} />
        </Button>
      </div>
    );
  }

  if (value) {
    return (
      <div className="callout items-center gap-3">
        <FileArchive size={18} strokeWidth={1.7} className="text-ac2" aria-hidden="true" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="mono trunc" style={{ fontSize: 12.5 }}>
            {value.name}
          </span>
          <span className="faint" style={{ fontSize: 12 }}>
            {formatBytes(value.size)} · uploaded
          </span>
        </span>
        <Button variant="ghost" size="sm" onClick={() => onChange(null)}>
          Replace
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1.5">
      <label
        htmlFor={inputId}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={cn(
          "flex cursor-pointer flex-col items-center justify-center gap-2.5 rounded-xl border-[1.5px] border-dashed bg-s1 px-6 py-10 text-center",
          dragging ? "border-ac" : "border-bd2",
        )}
      >
        <span className="tile ac size-11">
          <Upload size={20} strokeWidth={1.7} aria-hidden="true" />
        </span>
        <span className="font-medium">
          Drop a .zip here or <span className="text-ac2">browse</span>
        </span>
        <span className="faint" style={{ fontSize: 12 }}>
          Up to 200 MB · a single top-level folder is unpacked automatically
        </span>
        <input
          id={inputId}
          type="file"
          accept=".zip,application/zip"
          className="sr-only"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) {
              start(file);
            }
            event.target.value = "";
          }}
        />
      </label>
      {message ? <span className="field-error">{message}</span> : null}
    </div>
  );
}
