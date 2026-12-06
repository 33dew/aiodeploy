import type { DatabaseDetail, DatabaseResponse } from "@aiodeploy/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, Outlet } from "@tanstack/react-router";
import {
  Archive,
  Database,
  Gauge,
  KeyRound,
  Link2,
  Play,
  RotateCcw,
  Table2,
  Terminal,
} from "lucide-react";
import { useState } from "react";
import { ConnectAppDialog } from "@/components/databases/connect-app-dialog";
import { DatabaseContext } from "@/components/databases/database-context";
import { DatabaseTile } from "@/components/databases/database-tile";
import { useDatabaseAction } from "@/components/databases/use-database-action";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClass } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { useToast } from "@/components/ui/toast";
import { ApiError, api } from "@/lib/api";
import {
  credentialsQuery,
  DATA_LABELS,
  databaseQuery,
  databaseStatusView,
  isDatabaseUp,
} from "@/lib/databases";
import { errorMessage } from "@/lib/form-errors";
import { formatBytes } from "@/lib/format";

export function DatabaseLayout({ databaseId }: { databaseId: string }) {
  const query = useQuery(databaseQuery(databaseId));
  const [dialog, setDialog] = useState<"connect" | "reset" | null>(null);

  if (query.error instanceof ApiError && query.error.status === 404) {
    return (
      <section className="card">
        <EmptyState
          icon={Database}
          title="Database not found"
          description="It may have been deleted, or the link is wrong."
        >
          <Link to="/databases" className={buttonClass({ variant: "pri" })}>
            Back to databases
          </Link>
        </EmptyState>
      </section>
    );
  }

  if (!query.data) {
    return query.isError ? (
      <Callout tone="err">Could not load this database. Retrying…</Callout>
    ) : (
      <div className="flex flex-col gap-3.5">
        <div className="flex items-center gap-3.5">
          <span className="skel size-11 rounded-[11px]" />
          <span className="flex flex-col gap-2">
            <span className="skel" style={{ height: 16, width: 180 }} />
            <span className="skel" style={{ height: 12, width: 240 }} />
          </span>
        </div>
        <span className="skel" style={{ height: 38 }} />
      </div>
    );
  }

  const database = query.data.database;
  const labels = DATA_LABELS[database.capabilities.console];
  const tabs = [
    { to: "/databases/$databaseId", label: "Overview", icon: Gauge, exact: true },
    { to: "/databases/$databaseId/data", label: labels.data, icon: Table2, exact: false },
    { to: "/databases/$databaseId/console", label: labels.console, icon: Terminal, exact: false },
    { to: "/databases/$databaseId/backups", label: "Backups", icon: Archive, exact: false },
  ] as const;

  return (
    <DatabaseContext.Provider value={database}>
      <div className="flex flex-col gap-3.5">
        <Header database={database} onDialog={setDialog} />
        <nav className="tabs" aria-label="Database sections">
          {tabs.map((tab) => (
            <Link
              key={tab.to}
              to={tab.to}
              params={{ databaseId }}
              className="tab"
              activeOptions={{ exact: tab.exact }}
              activeProps={{ className: "on", "aria-current": "page" }}
            >
              <tab.icon size={14} strokeWidth={1.7} aria-hidden="true" />
              {tab.label}
            </Link>
          ))}
        </nav>
      </div>
      {database.error && !isDatabaseUp(database.status) ? (
        <Callout tone="err">{database.error}</Callout>
      ) : null}
      <Outlet />
      {dialog === "connect" ? (
        <ConnectAppDialog database={database} onClose={() => setDialog(null)} />
      ) : null}
      {dialog === "reset" ? (
        <ResetPasswordDialog database={database} onClose={() => setDialog(null)} />
      ) : null}
    </DatabaseContext.Provider>
  );
}

function Header({
  database,
  onDialog,
}: {
  database: DatabaseDetail;
  onDialog: (dialog: "connect" | "reset") => void;
}) {
  const action = useDatabaseAction(database);
  const view = databaseStatusView(database.status);
  const busy = action.isPending || database.status === "creating";
  const up = isDatabaseUp(database.status) || database.status === "restarting";

  return (
    <div className="flex flex-wrap items-start justify-between gap-3.5">
      <div className="flex min-w-0 items-start gap-3.5">
        <DatabaseTile engine={database.engine} size={44} />
        <div className="flex min-w-0 flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="h1 mono trunc" style={{ fontSize: 20, fontWeight: 600 }}>
              {database.name}
            </h1>
            <Badge tone={view.tone} indicator={view.indicator}>
              {view.label}
            </Badge>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <span className="tag">{database.versionLabel}</span>
            <span className="tag">Docker</span>
            <span className="tag mono">127.0.0.1:{database.hostPort}</span>
            {database.sizeBytes !== null ? (
              <span className="tag">{formatBytes(database.sizeBytes)}</span>
            ) : null}
          </div>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy || !isDatabaseUp(database.status)} onClick={() => onDialog("reset")}>
          <KeyRound strokeWidth={1.7} />
          Reset password
        </Button>
        {up ? (
          <Button disabled={busy} onClick={() => action.mutate("restart")}>
            <RotateCcw strokeWidth={1.7} />
            Restart
          </Button>
        ) : (
          <Button disabled={busy} onClick={() => action.mutate("start")}>
            <Play strokeWidth={1.7} />
            Start
          </Button>
        )}
        <Button variant="pri" onClick={() => onDialog("connect")}>
          <Link2 strokeWidth={1.7} />
          Connect to app
        </Button>
      </div>
    </div>
  );
}

function ResetPasswordDialog({
  database,
  onClose,
}: {
  database: DatabaseDetail;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const reset = useMutation({
    mutationFn: () =>
      api<DatabaseResponse>(`/databases/${database.id}/reset-password`, { method: "POST" }),
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: credentialsQuery(database.id).queryKey });
      void queryClient.invalidateQueries({ queryKey: ["databases"] });
      void queryClient.invalidateQueries({ queryKey: ["apps"] });
      toast.show({
        tone: "ok",
        title: "Password changed",
        description:
          database.apps.length > 0
            ? "Connected apps are being redeployed with the new password."
            : undefined,
      });
      onClose();
    },
  });

  const restartNote =
    database.engine === "redis" ? " Redis is restarted to apply it, which takes a second." : "";

  return (
    <Dialog
      title={`Reset the password of ${database.name}?`}
      description={
        <>
          A new random password is set for <span className="mono">{database.username}</span>.
          {restartNote}{" "}
          {database.apps.length > 0
            ? `${database.apps.map((app) => app.name).join(", ")} will be redeployed with it. Anything else using the old password will stop working.`
            : "Anything using the old password will stop working."}
        </>
      }
      submitLabel="Reset password"
      busy={reset.isPending}
      error={errorMessage(reset.error)}
      onSubmit={() => reset.mutate()}
      onClose={onClose}
    />
  );
}
