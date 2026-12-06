import type { DatabaseCredentials, DatabaseDetail, DatabaseResponse } from "@aiodeploy/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { Copy, Eye, EyeOff, Square, Trash2, Unlink } from "lucide-react";
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { BackupsSummaryCard } from "@/components/databases/backups-summary-card";
import { ConnectAppDialog } from "@/components/databases/connect-app-dialog";
import { useCurrentDatabase } from "@/components/databases/database-context";
import { useDatabaseAction } from "@/components/databases/use-database-action";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { TextField } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { formatMemoryLimit } from "@/lib/apps";
import { credentialsQuery, ENGINE_VIEWS, isDatabaseUp } from "@/lib/databases";
import { errorMessage } from "@/lib/form-errors";
import { formatDateTime } from "@/lib/format";
import { useCopy } from "@/lib/use-copy";

export function DatabaseOverviewPage() {
  const database = useCurrentDatabase();
  return (
    <div className="split">
      <div className="main">
        <ConnectionCard database={database} />
        <VariablesCard database={database} />
      </div>
      <aside className="side">
        <ConnectedAppsCard database={database} />
        <BackupsSummaryCard database={database} />
        <DetailsCard database={database} />
        <DangerZone database={database} />
      </aside>
    </div>
  );
}

function useCredentials(databaseId: string) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const cached = useQuery({ ...credentialsQuery(databaseId), enabled: false });
  const [loading, setLoading] = useState(false);

  async function load(): Promise<DatabaseCredentials | undefined> {
    setLoading(true);
    try {
      return await queryClient.fetchQuery(credentialsQuery(databaseId));
    } catch (error) {
      toast.show({
        tone: "err",
        title: "Could not load the password",
        description: errorMessage(error),
      });
      return undefined;
    } finally {
      setLoading(false);
    }
  }

  return { data: cached.data, loading, load };
}

function CopyRow({
  label,
  masked,
  reveal,
  hint,
  credentials,
  loading,
  onLoad,
}: {
  label: string;
  masked: string;
  reveal: (credentials: DatabaseCredentials) => string;
  hint: ReactNode;
  credentials: DatabaseCredentials | undefined;
  loading: boolean;
  onLoad: () => Promise<DatabaseCredentials | undefined>;
}) {
  const copy = useCopy();
  const [shown, setShown] = useState(false);

  async function copyReal() {
    const value = credentials ?? (await onLoad());
    if (value) {
      await copy(reveal(value), "Connection string copied");
    }
  }

  async function toggle() {
    if (!shown && !credentials && !(await onLoad())) {
      return;
    }
    setShown((value) => !value);
  }

  return (
    <div className="field">
      <span className="flabel">{label}</span>
      <div className="copy mono" style={{ fontSize: 12 }}>
        <span className="v">{shown && credentials ? reveal(credentials) : masked}</span>
        <Button
          size="sm"
          variant="ghost"
          icon
          aria-label={shown ? "Hide password" : "Show password"}
          disabled={loading}
          onClick={() => void toggle()}
        >
          {shown ? <EyeOff strokeWidth={1.7} /> : <Eye strokeWidth={1.7} />}
        </Button>
        <Button size="sm" variant="pri" disabled={loading} onClick={() => void copyReal()}>
          <Copy strokeWidth={1.7} />
          Copy
        </Button>
      </div>
      <span className="hint">{hint}</span>
    </div>
  );
}

function ConnectionCard({ database }: { database: DatabaseDetail }) {
  const credentials = useCredentials(database.id);

  return (
    <section className="card card-b flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="h2">Connection</h2>
        <span className="tag">internal only</span>
      </div>
      <CopyRow
        label="From your apps"
        masked={database.internalUrl}
        reveal={(value) => value.internalUrl}
        credentials={credentials.data}
        loading={credentials.loading}
        onLoad={credentials.load}
        hint={
          <>
            Apps on this server reach it at host{" "}
            <span className="mono">{database.containerName}</span>, port{" "}
            <span className="mono">{database.internalPort}</span>. Connecting an app sets this for
            you.
          </>
        }
      />
      <CopyRow
        label="From the server or an SSH tunnel"
        masked={database.externalUrl}
        reveal={(value) => value.externalUrl}
        credentials={credentials.data}
        loading={credentials.loading}
        onLoad={credentials.load}
        hint={
          <>
            For a desktop client:{" "}
            <span className="mono">
              ssh -L {database.internalPort}:127.0.0.1:{database.hostPort} root@your-server
            </span>
            , then connect to <span className="mono">localhost:{database.internalPort}</span>.
          </>
        }
      />
    </section>
  );
}

function VariablesCard({ database }: { database: DatabaseDetail }) {
  return (
    <section className="card">
      <div className="card-h">
        <h2 className="h2">Variables for connected apps</h2>
      </div>
      <div className="card-b flex flex-col gap-3">
        <span className="muted">
          Each connected app gets these on every deploy. A variable with the same name in the app’s
          Environment tab wins.
        </span>
        <div className="flex flex-wrap gap-1.5">
          {database.envKeys.map((key) => (
            <span key={key} className="tag mono">
              {key}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}

function ConnectedAppsCard({ database }: { database: DatabaseDetail }) {
  const [connecting, setConnecting] = useState(false);
  const queryClient = useQueryClient();
  const toast = useToast();
  const detach = useMutation({
    mutationFn: (app: { id: string; name: string }) =>
      api<DatabaseResponse>(`/databases/${database.id}/links/${app.id}`, { method: "DELETE" }),
    onSuccess: (_result, app) => {
      void queryClient.invalidateQueries({ queryKey: ["databases"] });
      void queryClient.invalidateQueries({ queryKey: ["apps"] });
      toast.show({
        tone: "ok",
        title: `Detached from ${app.name}`,
        description: "The app is redeployed without the database variables.",
      });
    },
    onError: (error, app) =>
      toast.show({
        tone: "err",
        title: `Could not detach ${app.name}`,
        description: errorMessage(error),
      }),
  });

  return (
    <section className="card">
      <div className="card-h">
        <h2 className="h2">Connected apps</h2>
        <Button size="sm" variant="ghost" onClick={() => setConnecting(true)}>
          Connect to app
        </Button>
      </div>
      {database.apps.length === 0 ? (
        <div className="card-b faint">No apps use this database yet.</div>
      ) : (
        database.apps.map((app) => (
          <div key={app.id} className="flex items-center gap-3 border-t px-4 py-3">
            <Link
              to="/apps/$appId"
              params={{ appId: app.id }}
              className="mono trunc flex-1 font-medium"
            >
              {app.name}
            </Link>
            <Button
              size="sm"
              variant="ghost"
              disabled={detach.isPending}
              onClick={() => detach.mutate(app)}
            >
              <Unlink strokeWidth={1.7} />
              Detach
            </Button>
          </div>
        ))
      )}
      {connecting ? (
        <ConnectAppDialog database={database} onClose={() => setConnecting(false)} />
      ) : null}
    </section>
  );
}

function DetailsCard({ database }: { database: DatabaseDetail }) {
  return (
    <section className="card card-b">
      <dl className="kv m-0">
        <dt>Engine</dt>
        <dd>{ENGINE_VIEWS[database.engine].label}</dd>
        <dt>Container</dt>
        <dd className="mono wrap-any" style={{ fontSize: 12 }}>
          {database.containerName}
        </dd>
        <dt>User</dt>
        <dd className="mono wrap-any" style={{ fontSize: 12 }}>
          {database.username}
        </dd>
        {database.databaseName ? (
          <>
            <dt>Database</dt>
            <dd className="mono wrap-any" style={{ fontSize: 12 }}>
              {database.databaseName}
            </dd>
          </>
        ) : null}
        <dt>Memory limit</dt>
        <dd className="mono" style={{ fontSize: 12 }}>
          {formatMemoryLimit(database.memoryMb)}
        </dd>
        <dt>Created</dt>
        <dd style={{ fontSize: 12.5 }}>{formatDateTime(database.createdAt)}</dd>
      </dl>
    </section>
  );
}

function DangerZone({ database }: { database: DatabaseDetail }) {
  const [deleting, setDeleting] = useState(false);
  const action = useDatabaseAction(database);
  return (
    <section
      className="card"
      style={{ borderColor: "color-mix(in srgb, var(--err) 40%, var(--bd))" }}
    >
      <div className="card-h">
        <h2 className="h2" style={{ color: "var(--err)" }}>
          Danger zone
        </h2>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3.5">
        <span className="flex flex-col gap-0.5">
          <span className="font-medium">Stop database</span>
          <span className="faint" style={{ fontSize: 12.5 }}>
            Connected apps lose access until you start it again.
          </span>
        </span>
        <Button
          disabled={
            action.isPending || !(isDatabaseUp(database.status) || database.status === "restarting")
          }
          onClick={() => action.mutate("stop")}
        >
          <Square strokeWidth={1.7} />
          Stop
        </Button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
        <span className="flex flex-col gap-0.5">
          <span className="font-medium">Delete database</span>
          <span className="faint" style={{ fontSize: 12.5 }}>
            Removes the container and all of its data.
          </span>
        </span>
        <Button
          variant="danger"
          disabled={database.status === "creating"}
          onClick={() => setDeleting(true)}
        >
          <Trash2 strokeWidth={1.7} />
          Delete
        </Button>
      </div>
      {deleting ? (
        <DeleteDatabaseDialog database={database} onClose={() => setDeleting(false)} />
      ) : null}
    </section>
  );
}

function DeleteDatabaseDialog({
  database,
  onClose,
}: {
  database: DatabaseDetail;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const [typed, setTyped] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const remove = useMutation({
    mutationFn: () => api<void>(`/databases/${database.id}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: ["databases", database.id] });
      void queryClient.invalidateQueries({ queryKey: ["databases"] });
      void queryClient.invalidateQueries({ queryKey: ["apps"] });
      toast.show({ tone: "ok", title: `${database.name} deleted` });
      void navigate({ to: "/databases" });
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (typed === database.name) {
      remove.mutate();
    }
  }

  return (
    <div className="overlay">
      <button
        type="button"
        tabIndex={-1}
        aria-label="Close dialog"
        className="absolute inset-0 cursor-default"
        onClick={onClose}
      />
      <form
        className="modal relative flex max-w-[440px] flex-col gap-4 p-5"
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-database-title"
        onSubmit={submit}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            onClose();
          }
        }}
      >
        <div className="flex flex-col gap-1.5">
          <h2 id="delete-database-title" className="h2">
            Delete {database.name}?
          </h2>
          <span className="muted">
            The container and every table, key or document in it are removed for good.
            {database.apps.length > 0
              ? ` ${database.apps.map((app) => app.name).join(", ")} will be redeployed without it.`
              : ""}
          </span>
        </div>
        <TextField
          ref={inputRef}
          label={
            <>
              Type <span className="mono">{database.name}</span> to confirm
            </>
          }
          mono
          autoComplete="off"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
        />
        {remove.isError ? (
          <Callout tone="err">
            {errorMessage(remove.error) ?? "Could not delete the database."}
          </Callout>
        ) : null}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose} disabled={remove.isPending}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="danger-solid"
            disabled={typed !== database.name || remove.isPending}
          >
            {remove.isPending ? "Deleting…" : "Delete database"}
          </Button>
        </div>
      </form>
    </div>
  );
}
