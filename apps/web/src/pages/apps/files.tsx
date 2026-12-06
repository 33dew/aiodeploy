import type { FileContentResponse, FileEntry, FileWriteResponse } from "@aiodeploy/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowUp,
  Download,
  File,
  FileArchive,
  FilePlus,
  Folder,
  FolderPlus,
  Link2,
  Pencil,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { useCurrentApp } from "@/components/apps/app-context";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { Dialog } from "@/components/ui/dialog";
import { TextField } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { ApiError, api } from "@/lib/api";
import { errorMessage } from "@/lib/form-errors";
import { formatBytes, formatRelative } from "@/lib/format";
import { filesQuery, fileUsageQuery } from "@/lib/queries";
import { uploadFile } from "@/lib/upload";
import { cn } from "@/lib/utils";

const CodeEditor = lazy(() => import("@/components/apps/code-editor"));

type OpenFile = { path: string; content: string; original: string; modifiedAt: number };

type DialogState =
  | { kind: "file" }
  | { kind: "folder" }
  | { kind: "rename"; path: string }
  | { kind: "delete"; paths: string[] }
  | { kind: "close"; path: string };

type UploadState = { id: number; name: string; share: number };

function join(dir: string, name: string): string {
  return dir ? `${dir}/${name}` : name;
}

function parentOf(path: string): string {
  return path.split("/").slice(0, -1).join("/");
}

function nameOf(path: string): string {
  return path.split("/").pop() ?? path;
}

function EntryIcon({ entry }: { entry: FileEntry }) {
  const Icon =
    entry.type === "dir"
      ? Folder
      : entry.type === "symlink"
        ? Link2
        : /\.zip$/i.test(entry.name)
          ? FileArchive
          : File;
  return (
    <Icon
      size={15}
      strokeWidth={1.7}
      className={entry.type === "dir" ? "text-ac2" : "text-tx3"}
      aria-hidden="true"
    />
  );
}

let uploadCounter = 0;

export function AppFilesPage({
  path,
  onPathChange,
}: {
  path: string;
  onPathChange: (path: string) => void;
}) {
  const app = useCurrentApp();
  const queryClient = useQueryClient();
  const toast = useToast();
  const list = useQuery(filesQuery(app.id, path));
  const usage = useQuery(fileUsageQuery(app.id));
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [tabs, setTabs] = useState<OpenFile[]>([]);
  const [activePath, setActivePath] = useState<string | null>(null);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [dialogValue, setDialogValue] = useState("");
  const [uploads, setUploads] = useState<UploadState[]>([]);
  const [language, setLanguage] = useState("");
  const [conflict, setConflict] = useState(false);
  const [dragging, setDragging] = useState(false);

  const base = `/apps/${app.id}/files`;
  const entries = list.data?.entries ?? [];
  const active = tabs.find((tab) => tab.path === activePath) ?? null;
  const parts = path ? path.split("/") : [];

  function refresh() {
    void queryClient.invalidateQueries({ queryKey: ["apps", app.id, "files"] });
    void queryClient.invalidateQueries({ queryKey: ["apps", app.id, "files-usage"] });
  }

  function navigate(next: string) {
    setSelected(new Set());
    onPathChange(next);
  }

  const action = useMutation({
    mutationFn: async (run: () => Promise<unknown>) => run(),
    onSuccess: () => {
      refresh();
      setDialog(null);
    },
  });

  async function openFile(filePath: string) {
    const existing = tabs.find((tab) => tab.path === filePath);
    if (existing) {
      setActivePath(filePath);
      return;
    }
    try {
      const file = await api<FileContentResponse>(
        `${base}/content?path=${encodeURIComponent(filePath)}`,
      );
      setTabs((current) => [
        ...current,
        {
          path: file.path,
          content: file.content,
          original: file.content,
          modifiedAt: file.modifiedAt,
        },
      ]);
      setActivePath(file.path);
      setConflict(false);
    } catch (error) {
      if (error instanceof ApiError && error.code === "not_a_file") {
        navigate(filePath);
        return;
      }
      toast.show({
        tone: "err",
        title: `Cannot open ${nameOf(filePath)}`,
        description: errorMessage(error),
      });
    }
  }

  const save = useMutation({
    mutationFn: ({ file, force }: { file: OpenFile; force?: boolean }) =>
      api<FileWriteResponse>(`${base}/content`, {
        method: "PUT",
        body: {
          path: file.path,
          content: file.content,
          ...(force ? {} : { expectedModifiedAt: file.modifiedAt }),
        },
      }),
    onSuccess: (result, { file }) => {
      setConflict(false);
      setTabs((current) =>
        current.map((tab) =>
          tab.path === file.path
            ? { ...tab, original: file.content, modifiedAt: result.modifiedAt }
            : tab,
        ),
      );
      refresh();
      toast.show({ tone: "ok", title: `Saved ${nameOf(file.path)}` });
    },
    onError: (error) => {
      if (error instanceof ApiError && error.code === "file_changed") {
        setConflict(true);
        return;
      }
      toast.show({ tone: "err", title: "Could not save", description: errorMessage(error) });
    },
  });

  async function reloadActive() {
    if (!active) {
      return;
    }
    const file = await api<FileContentResponse>(
      `${base}/content?path=${encodeURIComponent(active.path)}`,
    );
    setTabs((current) =>
      current.map((tab) =>
        tab.path === active.path
          ? { ...tab, content: file.content, original: file.content, modifiedAt: file.modifiedAt }
          : tab,
      ),
    );
    setConflict(false);
  }

  function closeTab(tabPath: string, force = false) {
    const tab = tabs.find((item) => item.path === tabPath);
    if (!force && tab && tab.content !== tab.original) {
      setDialog({ kind: "close", path: tabPath });
      return;
    }
    const remaining = tabs.filter((item) => item.path !== tabPath);
    setTabs(remaining);
    if (activePath === tabPath) {
      setActivePath(remaining.at(-1)?.path ?? null);
      setConflict(false);
    }
  }

  function startUploads(files: FileList | File[]) {
    for (const file of Array.from(files)) {
      uploadCounter += 1;
      const id = uploadCounter;
      setUploads((current) => [...current, { id, name: file.name, share: 0 }]);
      const target = join(path, file.name);
      uploadFile<FileWriteResponse>(`${base}/upload?path=${encodeURIComponent(target)}`, file, {
        method: "PUT",
        onProgress: (share) =>
          setUploads((current) =>
            current.map((item) => (item.id === id ? { ...item, share } : item)),
          ),
      })
        .promise.then(() => refresh())
        .catch((error: unknown) =>
          toast.show({
            tone: "err",
            title: `Upload of ${file.name} failed`,
            description: error instanceof Error ? error.message : undefined,
          }),
        )
        .finally(() => setUploads((current) => current.filter((item) => item.id !== id)));
    }
  }

  function openDialog(next: DialogState) {
    action.reset();
    setDialog(next);
    setDialogValue(next.kind === "rename" ? nameOf(next.path) : "");
  }

  function submitDialog() {
    if (!dialog) {
      return;
    }
    if (dialog.kind === "close") {
      closeTab(dialog.path, true);
      setDialog(null);
      return;
    }
    const value = dialogValue.trim();
    if (dialog.kind === "file") {
      const target = join(path, value);
      action.mutate(async () => {
        await api(`${base}/content`, { method: "PUT", body: { path: target, content: "" } });
        await openFile(target);
      });
    } else if (dialog.kind === "folder") {
      action.mutate(() =>
        api(`${base}/mkdir`, { method: "POST", body: { path: join(path, value) } }),
      );
    } else if (dialog.kind === "rename") {
      const to = join(parentOf(dialog.path), value);
      action.mutate(async () => {
        await api(`${base}/rename`, { method: "POST", body: { from: dialog.path, to } });
        setTabs((current) =>
          current.map((tab) => (tab.path === dialog.path ? { ...tab, path: to } : tab)),
        );
        if (activePath === dialog.path) {
          setActivePath(to);
        }
      });
    } else if (dialog.kind === "delete") {
      action.mutate(async () => {
        await api(`${base}/delete`, { method: "POST", body: { paths: dialog.paths } });
        setSelected(new Set());
        setTabs((current) =>
          current.filter(
            (tab) =>
              !dialog.paths.some(
                (removed) => tab.path === removed || tab.path.startsWith(`${removed}/`),
              ),
          ),
        );
      });
    }
  }

  function extract(entryPath: string) {
    action.mutate(async () => {
      await api(`${base}/extract`, { method: "POST", body: { path: entryPath } });
      toast.show({ tone: "ok", title: `Extracted ${nameOf(entryPath)}` });
    });
  }

  function toggle(entryPath: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(entryPath)) {
        next.delete(entryPath);
      } else {
        next.add(entryPath);
      }
      return next;
    });
  }

  const protectedRoot = (name: string) => !path && (name === "source" || name === "data");
  const selectable = entries.filter((entry) => !protectedRoot(entry.name));
  const allSelected =
    selectable.length > 0 && selectable.every((entry) => selected.has(join(path, entry.name)));
  const dirty = active ? active.content !== active.original : false;

  return (
    <>
      {!path ? (
        <Callout>
          <span className="mono">data/</span> is mounted at <span className="mono">/data</span> in
          the container and survives redeploys.
          {app.source.type !== "image" ? (
            <>
              {" "}
              <span className="mono">source/</span> is what gets built
              {app.source.type === "git" ? " and is reset to the repository on every deploy" : ""}.
            </>
          ) : null}
        </Callout>
      ) : null}

      <section
        className={cn("card overflow-hidden", dragging && "border-ac")}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          if (event.dataTransfer.files.length > 0) {
            startUploads(event.dataTransfer.files);
          }
        }}
        aria-label="Files"
      >
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b px-3.5 py-2.5">
          <nav
            aria-label="Path"
            className="mono flex min-w-0 flex-wrap items-center gap-1"
            style={{ fontSize: 12.5 }}
          >
            <button
              type="button"
              className={cn(
                "cursor-pointer border-0 bg-transparent p-0 font-[inherit]",
                parts.length ? "text-tx3 hover:text-tx" : "text-tx",
              )}
              onClick={() => navigate("")}
            >
              {app.name}
            </button>
            {parts.map((part, index) => {
              const target = parts.slice(0, index + 1).join("/");
              const last = index === parts.length - 1;
              return (
                <span key={target} className="flex items-center gap-1">
                  <span className="faint">/</span>
                  <button
                    type="button"
                    className={cn(
                      "cursor-pointer border-0 bg-transparent p-0 font-[inherit]",
                      last ? "text-tx" : "text-tx3 hover:text-tx",
                    )}
                    aria-current={last ? "page" : undefined}
                    onClick={() => navigate(target)}
                  >
                    {part}
                  </button>
                </span>
              );
            })}
          </nav>
          <div className="flex flex-wrap items-center gap-1.5">
            {usage.data ? (
              <span className="faint mono mr-1.5 max-sm:hidden" style={{ fontSize: 11.5 }}>
                {formatBytes(usage.data.bytes)} · {usage.data.files.toLocaleString()} files
              </span>
            ) : null}
            {selected.size > 0 ? (
              <Button
                size="sm"
                variant="danger"
                onClick={() => openDialog({ kind: "delete", paths: [...selected] })}
              >
                <Trash2 strokeWidth={1.7} />
                Delete {selected.size}
              </Button>
            ) : null}
            <Button
              size="sm"
              disabled={!path}
              onClick={() => openDialog({ kind: "file" })}
              title={path ? undefined : "Open source or data first"}
            >
              <FilePlus strokeWidth={1.7} />
              New file
            </Button>
            <Button
              size="sm"
              disabled={!path}
              onClick={() => openDialog({ kind: "folder" })}
              title={path ? undefined : "Open source or data first"}
            >
              <FolderPlus strokeWidth={1.7} />
              New folder
            </Button>
            <label
              className={cn("btn sm", !path && "pointer-events-none opacity-50")}
              aria-disabled={!path}
            >
              <Upload strokeWidth={1.7} />
              Upload
              <input
                type="file"
                multiple
                className="sr-only"
                disabled={!path}
                onChange={(event) => {
                  if (event.target.files) {
                    startUploads(event.target.files);
                  }
                  event.target.value = "";
                }}
              />
            </label>
          </div>
        </div>

        {uploads.map((upload) => (
          <div key={upload.id} className="flex items-center gap-3 border-b bg-acbg px-3.5 py-2.5">
            <Upload size={14} strokeWidth={1.7} className="text-ac2" aria-hidden="true" />
            <span className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="flex justify-between gap-2">
                <span className="mono trunc" style={{ fontSize: 12 }}>
                  {upload.name} → {path}
                </span>
                <span className="mono faint" style={{ fontSize: 11.5 }}>
                  {Math.round(upload.share * 100)}%
                </span>
              </span>
              <span className="bar" style={{ height: 4 }}>
                <i style={{ width: `${upload.share * 100}%` }} />
              </span>
            </span>
          </div>
        ))}

        {list.isError ? (
          <div className="p-4">
            <Callout tone="err">
              {errorMessage(list.error) ?? "Could not load this folder."}
            </Callout>
          </div>
        ) : null}

        <div className="overflow-x-auto">
          <table className="tbl">
            <thead>
              <tr>
                <th style={{ width: 28 }}>
                  <input
                    type="checkbox"
                    aria-label="Select all files"
                    checked={allSelected}
                    disabled={selectable.length === 0}
                    onChange={() =>
                      setSelected(
                        allSelected
                          ? new Set()
                          : new Set(selectable.map((entry) => join(path, entry.name))),
                      )
                    }
                  />
                </th>
                <th>Name</th>
                <th className="text-right">Size</th>
                <th className="max-sm:hidden">Modified</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {path ? (
                <tr>
                  <td />
                  <td colSpan={4}>
                    <button
                      type="button"
                      className="mono flex cursor-pointer items-center gap-2 border-0 bg-transparent p-0 text-tx2 hover:text-tx"
                      style={{ fontSize: 12.5 }}
                      onClick={() => navigate(parentOf(path))}
                    >
                      <ArrowUp size={15} strokeWidth={1.7} aria-hidden="true" />
                      ..
                    </button>
                  </td>
                </tr>
              ) : null}
              {entries.map((entry) => {
                const entryPath = join(path, entry.name);
                const isProtected = protectedRoot(entry.name);
                const isOpen = tabs.some((tab) => tab.path === entryPath);
                return (
                  <tr key={entry.name} className={selected.has(entryPath) ? "bg-s2" : undefined}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Select ${entry.name}`}
                        checked={selected.has(entryPath)}
                        disabled={isProtected}
                        onChange={() => toggle(entryPath)}
                      />
                    </td>
                    <td>
                      <button
                        type="button"
                        className="mono flex max-w-full cursor-pointer items-center gap-2 border-0 bg-transparent p-0 text-left text-tx hover:text-ac2"
                        style={{ fontSize: 12.5 }}
                        onClick={() =>
                          entry.type === "dir" ? navigate(entryPath) : void openFile(entryPath)
                        }
                      >
                        <EntryIcon entry={entry} />
                        <span className="trunc">
                          {entry.name}
                          {entry.type === "dir" ? "/" : ""}
                        </span>
                        {isOpen ? (
                          <span
                            className="badge st-ac"
                            style={{ height: 18, fontSize: 10.5, padding: "0 6px" }}
                          >
                            open
                          </span>
                        ) : null}
                      </button>
                    </td>
                    <td className="mono muted text-right">
                      {entry.type === "file" ? formatBytes(entry.size) : "—"}
                    </td>
                    <td className="faint max-sm:hidden">{formatRelative(entry.modifiedAt)}</td>
                    <td className="text-right whitespace-nowrap">
                      {/\.zip$/i.test(entry.name) && entry.type === "file" ? (
                        <Button
                          size="sm"
                          disabled={action.isPending}
                          onClick={() => extract(entryPath)}
                        >
                          Extract
                        </Button>
                      ) : null}
                      {entry.type === "file" ? (
                        <a
                          className="btn ghost sm icon"
                          href={`/api${base}/download?path=${encodeURIComponent(entryPath)}`}
                          download={entry.name}
                          aria-label={`Download ${entry.name}`}
                          title="Download"
                        >
                          <Download strokeWidth={1.7} />
                        </a>
                      ) : null}
                      {!isProtected ? (
                        <>
                          <Button
                            variant="ghost"
                            size="sm"
                            icon
                            aria-label={`Rename ${entry.name}`}
                            title="Rename"
                            onClick={() => openDialog({ kind: "rename", path: entryPath })}
                          >
                            <Pencil strokeWidth={1.7} />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            icon
                            aria-label={`Delete ${entry.name}`}
                            title="Delete"
                            onClick={() => openDialog({ kind: "delete", paths: [entryPath] })}
                          >
                            <Trash2 strokeWidth={1.7} />
                          </Button>
                        </>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
              {list.data && entries.length === 0 ? (
                <tr>
                  <td colSpan={5} className="faint py-6 text-center">
                    Empty folder. Drop files here to upload them.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>

        {active ? (
          <div className="flex flex-col border-t" style={{ background: "#07090b" }}>
            <div
              className="flex items-stretch overflow-x-auto"
              style={{ background: "#0c0f13", borderBottom: "1px solid #1e242c" }}
            >
              {tabs.map((tab) => {
                const isActive = tab.path === active.path;
                const changed = tab.content !== tab.original;
                return (
                  <span
                    key={tab.path}
                    className="mono flex h-9 flex-none items-center gap-1.5 pr-1.5 pl-3.5"
                    style={{
                      fontSize: 12,
                      color: isActive ? "#e7eaee" : "#8a94a0",
                      background: isActive ? "#07090b" : undefined,
                      borderRight: "1px solid #1e242c",
                      borderTop: isActive ? "2px solid var(--ac)" : "2px solid transparent",
                    }}
                  >
                    <button
                      type="button"
                      className="cursor-pointer border-0 bg-transparent p-0 font-[inherit] text-inherit"
                      title={tab.path}
                      onClick={() => {
                        setActivePath(tab.path);
                        setConflict(false);
                      }}
                    >
                      {nameOf(tab.path)}
                    </button>
                    {changed ? (
                      <span
                        className="size-[7px] rounded-full"
                        style={{ background: "#f2b84b" }}
                        title="Unsaved changes"
                      />
                    ) : null}
                    <button
                      type="button"
                      className="term-btn inline-flex size-5 cursor-pointer items-center justify-center rounded border-0 bg-transparent"
                      aria-label={`Close ${nameOf(tab.path)}`}
                      onClick={() => closeTab(tab.path)}
                    >
                      <X size={12} strokeWidth={1.7} />
                    </button>
                  </span>
                );
              })}
              <span className="flex-1" />
              <span
                className="flex flex-none items-center gap-2 px-2.5"
                style={{ fontSize: 11.5, color: "#8a94a0" }}
              >
                <span className="max-sm:hidden">{language} · UTF-8</span>
                <Button
                  size="sm"
                  className="term-btn"
                  disabled={!dirty}
                  onClick={() =>
                    setTabs((current) =>
                      current.map((tab) =>
                        tab.path === active.path ? { ...tab, content: tab.original } : tab,
                      ),
                    )
                  }
                >
                  Discard
                </Button>
                <Button
                  size="sm"
                  variant="pri"
                  disabled={!dirty || save.isPending}
                  onClick={() => save.mutate({ file: active })}
                >
                  {save.isPending ? "Saving…" : "Save"}{" "}
                  <span className="kbd max-sm:hidden">⌘S</span>
                </Button>
              </span>
            </div>
            {conflict ? (
              <div className="term-bar">
                <span className="lv-warn">This file changed on disk since you opened it.</span>
                <span className="flex gap-1.5">
                  <Button size="sm" className="term-btn" onClick={() => void reloadActive()}>
                    Reload
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => save.mutate({ file: active, force: true })}
                  >
                    Overwrite
                  </Button>
                </span>
              </div>
            ) : null}
            <Suspense
              fallback={
                <div className="t p-4" style={{ color: "#5f6a76" }}>
                  Loading editor…
                </div>
              }
            >
              <CodeEditor
                path={active.path}
                value={active.content}
                onLanguage={setLanguage}
                onChange={(content) =>
                  setTabs((current) =>
                    current.map((tab) => (tab.path === active.path ? { ...tab, content } : tab)),
                  )
                }
                onSave={() => {
                  const current = tabs.find((tab) => tab.path === activePath);
                  if (current && current.content !== current.original) {
                    save.mutate({ file: current });
                  }
                }}
              />
            </Suspense>
          </div>
        ) : null}
      </section>

      {dialog?.kind === "file" || dialog?.kind === "folder" || dialog?.kind === "rename" ? (
        <Dialog
          title={
            dialog.kind === "file"
              ? "New file"
              : dialog.kind === "folder"
                ? "New folder"
                : `Rename ${nameOf(dialog.path)}`
          }
          submitLabel={dialog.kind === "rename" ? "Rename" : "Create"}
          busy={action.isPending}
          error={action.isError ? errorMessage(action.error) : undefined}
          disabled={!dialogValue.trim() || dialogValue.includes("/")}
          onSubmit={submitDialog}
          onClose={() => setDialog(null)}
        >
          <TextField
            label="Name"
            mono
            value={dialogValue}
            onChange={(event) => setDialogValue(event.target.value)}
            hint={`In ${app.name}/${dialog.kind === "rename" ? parentOf(dialog.path) : path}`}
          />
        </Dialog>
      ) : null}
      {dialog?.kind === "delete" ? (
        <Dialog
          title={
            dialog.paths.length === 1
              ? `Delete ${nameOf(dialog.paths[0] ?? "")}?`
              : `Delete ${dialog.paths.length} items?`
          }
          description="Folders are deleted with everything inside. This cannot be undone."
          submitLabel="Delete"
          danger
          busy={action.isPending}
          error={action.isError ? errorMessage(action.error) : undefined}
          onSubmit={submitDialog}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog?.kind === "close" ? (
        <Dialog
          title={`Discard changes to ${nameOf(dialog.path)}?`}
          description="Your unsaved edits will be lost."
          submitLabel="Discard"
          danger
          onSubmit={submitDialog}
          onClose={() => setDialog(null)}
        />
      ) : null}
    </>
  );
}
