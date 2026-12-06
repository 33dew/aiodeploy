import type {
  BackupResponse,
  BackupSettings,
  BackupsResponse,
  DatabaseBackup,
  DatabaseDetail,
} from "@aiodeploy/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, Download, History, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { useCurrentDatabase } from "@/components/databases/database-context";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClass } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { backupsQuery, formatHour, isDatabaseUp, TRIGGER_LABELS } from "@/lib/databases";
import { errorMessage } from "@/lib/form-errors";
import { formatBytes, formatDateTime } from "@/lib/format";

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
const KEEP_OPTIONS = [3, 7, 14, 30, 60, 90];

export function DatabaseBackupsPage() {
  const database = useCurrentDatabase();
  const query = useQuery(backupsQuery(database.id));
  const [restoring, setRestoring] = useState<DatabaseBackup | null>(null);
  const create = useCreateBackup(database);

  const data = query.data;
  const up = database.status === "running" || database.status === "unhealthy";
  const busy = data !== undefined && data.activity !== null;

  return (
    <div className="split">
      <div className="main">
        {data?.activity === "restore" ? (
          <Callout tone="warn">
            Restoring {database.name}. Apps may see errors until it finishes.
          </Callout>
        ) : null}
        <section className="card">
          <div className="card-h">
            <h2 className="h2">Backups</h2>
            <Button
              size="sm"
              disabled={!up || busy || create.isPending}
              onClick={() => create.mutate()}
            >
              <Plus strokeWidth={1.7} />
              {data?.activity === "backup" ? "Backing up…" : "Create backup"}
            </Button>
          </div>
          {!isDatabaseUp(database.status) ? (
            <div className="border-b px-4 py-3">
              <Callout tone="info">Start the database to create or restore backups.</Callout>
            </div>
          ) : null}
          {query.isError ? (
            <div className="card-b">
              <Callout tone="err">{errorMessage(query.error) ?? "Could not load backups."}</Callout>
            </div>
          ) : data === undefined ? (
            <div className="card-b flex flex-col gap-3">
              <span className="skel" style={{ height: 34 }} />
              <span className="skel" style={{ height: 34 }} />
            </div>
          ) : data.backups.length === 0 ? (
            <EmptyState
              icon={Archive}
              title="No backups yet"
              description="Create one now, or let the nightly schedule take care of it."
            />
          ) : (
            data.backups.map((backup) => (
              <BackupRow
                key={backup.id}
                database={database}
                backup={backup}
                canRestore={up && !busy}
                onRestore={() => setRestoring(backup)}
              />
            ))
          )}
        </section>
      </div>
      <aside className="side">
        {data ? (
          <ScheduleCard key={JSON.stringify(data.settings)} database={database} data={data} />
        ) : null}
        <section className="card card-b flex flex-col gap-2" style={{ fontSize: 12.5 }}>
          <h2 className="h2">How backups work</h2>
          <span className="muted">
            {database.engine === "postgres"
              ? "pg_dump in custom format, restored with pg_restore."
              : database.engine === "mysql"
                ? "A gzipped SQL dump of the whole database, with routines and triggers."
                : database.engine === "mongodb"
                  ? "A gzipped mongodump archive of the database."
                  : "A point-in-time RDB snapshot of all keys."}
          </span>
          <span className="muted">
            Files are kept on this server. Download the important ones so you have a copy elsewhere.
            Every restore takes a safety backup first.
          </span>
        </section>
      </aside>
      {restoring ? (
        <RestoreDialog database={database} backup={restoring} onClose={() => setRestoring(null)} />
      ) : null}
    </div>
  );
}

function useCreateBackup(database: DatabaseDetail) {
  const queryClient = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: () => api<BackupResponse>(`/databases/${database.id}/backups`, { method: "POST" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: backupsQuery(database.id).queryKey });
      toast.show({ tone: "ok", title: "Backup started" });
    },
    onError: (error) =>
      toast.show({
        tone: "err",
        title: "Could not start a backup",
        description: errorMessage(error),
      }),
  });
}

function BackupRow({
  database,
  backup,
  canRestore,
  onRestore,
}: {
  database: DatabaseDetail;
  backup: DatabaseBackup;
  canRestore: boolean;
  onRestore: () => void;
}) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const remove = useMutation({
    mutationFn: () =>
      api<void>(`/databases/${database.id}/backups/${backup.id}`, { method: "DELETE" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: backupsQuery(database.id).queryKey });
      toast.show({ tone: "ok", title: "Backup deleted" });
    },
    onError: (error) =>
      toast.show({
        tone: "err",
        title: "Could not delete the backup",
        description: errorMessage(error),
      }),
  });

  const meta = [
    TRIGGER_LABELS[backup.trigger],
    backup.sizeBytes !== null ? formatBytes(backup.sizeBytes) : null,
    backup.createdBy,
  ].filter(Boolean);

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t px-4 py-3">
      <Archive size={15} strokeWidth={1.7} className="faint flex-none" aria-hidden="true" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex flex-wrap items-center gap-2">
          <span style={{ fontSize: 13 }} title={formatDateTime(backup.createdAt)}>
            {formatDateTime(backup.createdAt)}
          </span>
          {backup.status === "running" ? (
            <Badge tone="dep" indicator="spin">
              Running
            </Badge>
          ) : backup.status === "failed" ? (
            <Badge tone="err">Failed</Badge>
          ) : null}
        </span>
        <span className="faint mono wrap-any" style={{ fontSize: 11.5 }}>
          {meta.join(" · ")} · {backup.fileName}
        </span>
        {backup.error ? (
          <span className="wrap-any" style={{ fontSize: 12, color: "var(--err)" }}>
            {backup.error}
          </span>
        ) : null}
      </span>
      <span className="flex items-center gap-1">
        {backup.status === "succeeded" ? (
          <>
            <Button size="sm" variant="ghost" disabled={!canRestore} onClick={onRestore}>
              <History strokeWidth={1.7} />
              Restore
            </Button>
            <a
              href={`/api/databases/${database.id}/backups/${backup.id}/download`}
              download
              className={buttonClass({ size: "sm", variant: "ghost", icon: true })}
              aria-label={`Download backup from ${formatDateTime(backup.createdAt)}`}
              title="Download"
            >
              <Download strokeWidth={1.7} />
            </a>
          </>
        ) : null}
        {backup.status !== "running" ? (
          <Button
            size="sm"
            variant="ghost"
            icon
            aria-label={`Delete backup from ${formatDateTime(backup.createdAt)}`}
            title="Delete"
            disabled={remove.isPending}
            onClick={() => remove.mutate()}
          >
            <Trash2 strokeWidth={1.7} />
          </Button>
        ) : null}
      </span>
    </div>
  );
}

function ScheduleCard({ database, data }: { database: DatabaseDetail; data: BackupsResponse }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [draft, setDraft] = useState<BackupSettings>(data.settings);
  const saved = data.settings;

  const save = useMutation({
    mutationFn: (settings: BackupSettings) =>
      api<BackupsResponse>(`/databases/${database.id}/backups/settings`, {
        method: "PUT",
        body: settings,
      }),
    onSuccess: (result) => {
      queryClient.setQueryData(backupsQuery(database.id).queryKey, result);
      toast.show({ tone: "ok", title: "Backup schedule saved" });
    },
    onError: (error) =>
      toast.show({
        tone: "err",
        title: "Could not save the schedule",
        description: errorMessage(error),
      }),
  });

  const dirty =
    draft.schedule !== saved.schedule || draft.hour !== saved.hour || draft.keep !== saved.keep;
  const enabled = draft.schedule === "daily";

  return (
    <section className="card card-b flex flex-col gap-3.5">
      <div className="flex items-center justify-between gap-3">
        <span className="flex flex-col gap-0.5">
          <h2 className="h2">Nightly backups</h2>
          <span className="faint" style={{ fontSize: 12 }}>
            {saved.schedule === "daily" && data.nextRunAt
              ? `Next run ${formatDateTime(data.nextRunAt)}`
              : "Off"}
          </span>
        </span>
        <Switch
          label="Nightly backups"
          checked={enabled}
          onChange={(checked) => setDraft({ ...draft, schedule: checked ? "daily" : "off" })}
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <label className="field">
          <span className="flabel">Time (server)</span>
          <select
            className="input mono"
            disabled={!enabled}
            value={draft.hour}
            onChange={(event) => setDraft({ ...draft, hour: Number(event.target.value) })}
          >
            {HOURS.map((hour) => (
              <option key={hour} value={hour}>
                {formatHour(hour)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="flabel">Keep</span>
          <select
            className="input"
            disabled={!enabled}
            value={draft.keep}
            onChange={(event) => setDraft({ ...draft, keep: Number(event.target.value) })}
          >
            {[...new Set([...KEEP_OPTIONS, draft.keep])]
              .sort((a, b) => a - b)
              .map((keep) => (
                <option key={keep} value={keep}>
                  {keep} backups
                </option>
              ))}
          </select>
        </label>
      </div>
      <span className="faint" style={{ fontSize: 12 }}>
        Older nightly backups are removed. Manual backups stay until you delete them.
      </span>
      <div className="flex justify-end">
        <Button
          size="sm"
          variant="pri"
          disabled={!dirty || save.isPending}
          onClick={() => save.mutate(draft)}
        >
          Save
        </Button>
      </div>
    </section>
  );
}

function RestoreDialog({
  database,
  backup,
  onClose,
}: {
  database: DatabaseDetail;
  backup: DatabaseBackup;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const restore = useMutation({
    mutationFn: () =>
      api<BackupResponse>(`/databases/${database.id}/backups/${backup.id}/restore`, {
        method: "POST",
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["databases", database.id] });
      toast.show({
        tone: "ok",
        title: `${database.name} restored`,
        description: `Data is back to ${formatDateTime(backup.createdAt)}.`,
      });
      onClose();
    },
    onSettled: () =>
      void queryClient.invalidateQueries({ queryKey: backupsQuery(database.id).queryKey }),
  });

  return (
    <Dialog
      title={`Restore ${database.name}?`}
      description={
        <>
          Everything in the database is replaced with the backup from{" "}
          <strong>{formatDateTime(backup.createdAt)}</strong>. A safety backup of the current data
          is taken first, so you can undo this.
          {database.engine === "redis"
            ? " Redis is stopped for a moment while the snapshot is swapped in."
            : ""}
        </>
      }
      submitLabel={restore.isPending ? "Restoring…" : "Restore"}
      danger
      busy={restore.isPending}
      error={errorMessage(restore.error)}
      onSubmit={() => restore.mutate()}
      onClose={onClose}
    />
  );
}
