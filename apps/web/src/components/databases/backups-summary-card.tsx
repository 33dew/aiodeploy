import type { DatabaseDetail } from "@aiodeploy/shared";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Archive } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { backupsQuery, formatHour, TRIGGER_LABELS } from "@/lib/databases";
import { formatBytes, formatDateTime } from "@/lib/format";

export function BackupsSummaryCard({ database }: { database: DatabaseDetail }) {
  const { data } = useQuery(backupsQuery(database.id));
  const recent = data?.backups.filter((backup) => backup.status === "succeeded").slice(0, 3) ?? [];

  return (
    <section className="card">
      <div className="card-h">
        <h2 className="h2">Backups</h2>
        <Link
          to="/databases/$databaseId/backups"
          params={{ databaseId: database.id }}
          className={buttonClass({ size: "sm", variant: "ghost" })}
        >
          Manage
        </Link>
      </div>
      {data === undefined ? (
        <div className="card-b">
          <span className="skel" style={{ height: 14, width: "70%" }} />
        </div>
      ) : recent.length === 0 ? (
        <div className="card-b faint">No backups yet.</div>
      ) : (
        recent.map((backup) => (
          <div key={backup.id} className="flex items-center gap-2.5 border-t px-4 py-2.5">
            <Archive size={14} strokeWidth={1.7} className="faint flex-none" aria-hidden="true" />
            <span className="flex min-w-0 flex-1 flex-col gap-px">
              <span style={{ fontSize: 12.5 }}>{formatDateTime(backup.createdAt)}</span>
              <span className="faint mono trunc" style={{ fontSize: 11 }}>
                {TRIGGER_LABELS[backup.trigger]}
                {backup.sizeBytes !== null ? ` · ${formatBytes(backup.sizeBytes)}` : ""}
              </span>
            </span>
          </div>
        ))
      )}
      {data ? (
        <div className="faint border-t px-4 py-2.5" style={{ fontSize: 12 }}>
          {data.settings.schedule === "daily"
            ? `Nightly at ${formatHour(data.settings.hour)} · keeps ${data.settings.keep}`
            : "Nightly backups are off"}
        </div>
      ) : null}
    </section>
  );
}
