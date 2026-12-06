import type { DatabaseEngine, DatabaseSummary } from "@aiodeploy/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Copy, Plus } from "lucide-react";
import { useState } from "react";
import { CreateDatabaseDialog } from "@/components/databases/create-database-dialog";
import { DatabaseTile } from "@/components/databases/database-tile";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClass } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { PageHeader } from "@/components/ui/page-header";
import { useToast } from "@/components/ui/toast";
import {
  credentialsQuery,
  databaseStatusView,
  databasesQuery,
  ENGINE_ORDER,
  ENGINE_VIEWS,
} from "@/lib/databases";
import { errorMessage } from "@/lib/form-errors";
import { formatBytes } from "@/lib/format";
import { serverStatsQuery } from "@/lib/queries";
import { useCopy } from "@/lib/use-copy";

export function DatabasesListPage() {
  const query = useQuery(databasesQuery);
  const stats = useQuery(serverStatsQuery);
  const [creating, setCreating] = useState<DatabaseEngine | null>(null);
  const list = query.data?.databases ?? [];
  const memory = stats.data?.stats.memory;
  const freeBytes = memory ? memory.totalBytes - memory.usedBytes : null;

  return (
    <>
      <PageHeader
        title="Databases"
        subtitle={<span>Managed containers, reachable from your apps and bound to 127.0.0.1.</span>}
        actions={
          <Button variant="pri" onClick={() => setCreating("postgres")}>
            <Plus strokeWidth={2} />
            New database
          </Button>
        }
      />

      {query.isError ? <Callout tone="err">Could not load databases.</Callout> : null}

      {list.length > 0 ? (
        <section className="card overflow-x-auto">
          <table className="tbl" style={{ minWidth: 760 }}>
            <thead>
              <tr>
                <th>Name</th>
                <th>Engine</th>
                <th>Status</th>
                <th>Size</th>
                <th>Connected apps</th>
                <th style={{ width: 170 }} />
              </tr>
            </thead>
            <tbody>
              {list.map((database) => (
                <DatabaseRow key={database.id} database={database} />
              ))}
            </tbody>
          </table>
        </section>
      ) : null}

      {!query.data && !query.isError ? (
        <section className="card card-b flex flex-col gap-3">
          {[0, 1].map((key) => (
            <div key={key} className="flex items-center gap-3">
              <span className="skel size-[34px] rounded-lg" />
              <span className="flex flex-1 flex-col gap-1.5">
                <span className="skel" style={{ height: 12, width: "30%" }} />
                <span className="skel" style={{ height: 10, width: "18%" }} />
              </span>
            </div>
          ))}
        </section>
      ) : null}

      <section className="flex flex-col gap-3">
        <div className="flex flex-col gap-0.5">
          <h2 className="h2">
            {list.length > 0 ? "Create a database" : "Create your first database"}
          </h2>
          <span className="faint" style={{ fontSize: 12.5 }}>
            One click. Credentials are generated and can be injected into any app.
          </span>
        </div>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-3">
          {ENGINE_ORDER.map((engine) => (
            <button key={engine} type="button" className="eng" onClick={() => setCreating(engine)}>
              <DatabaseTile engine={engine} />
              <span className="flex flex-col gap-0.5">
                <span className="font-semibold">{ENGINE_VIEWS[engine].label}</span>
                <span className="faint" style={{ fontSize: 12 }}>
                  {ENGINE_VIEWS[engine].versions}
                </span>
              </span>
            </button>
          ))}
        </div>
      </section>

      {freeBytes !== null && freeBytes < 1024 ** 3 ? (
        <Callout tone="warn">
          Your server has <b className="font-semibold">{formatBytes(freeBytes)}</b> of free RAM. A
          new PostgreSQL needs about 120 MB when idle.
        </Callout>
      ) : null}

      {creating ? (
        <CreateDatabaseDialog
          initialEngine={creating}
          takenNames={list.map((database) => database.name)}
          onClose={() => setCreating(null)}
        />
      ) : null}
    </>
  );
}

function DatabaseRow({ database }: { database: DatabaseSummary }) {
  const copy = useCopy();
  const queryClient = useQueryClient();
  const toast = useToast();
  const view = databaseStatusView(database.status);

  async function copyUrl() {
    try {
      const credentials = await queryClient.fetchQuery(credentialsQuery(database.id));
      await copy(credentials.internalUrl, "Connection string copied");
    } catch (error) {
      toast.show({
        tone: "err",
        title: "Could not load the connection string",
        description: errorMessage(error),
      });
    }
  }

  return (
    <tr>
      <td>
        <Link
          to="/databases/$databaseId"
          params={{ databaseId: database.id }}
          className="flex items-center gap-3 text-tx hover:no-underline"
        >
          <DatabaseTile engine={database.engine} />
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="mono trunc font-medium">{database.name}</span>
            <span className="faint mono" style={{ fontSize: 11.5 }}>
              127.0.0.1:{database.hostPort}
            </span>
          </span>
        </Link>
      </td>
      <td>
        <span className="flex flex-col gap-0.5">
          <span>{ENGINE_VIEWS[database.engine].label}</span>
          <span className="faint mono" style={{ fontSize: 11.5 }}>
            {database.versionLabel}
          </span>
        </span>
      </td>
      <td>
        <Badge tone={view.tone} indicator={view.indicator}>
          {view.label}
        </Badge>
      </td>
      <td className="mono muted">
        {database.sizeBytes === null ? "—" : formatBytes(database.sizeBytes)}
      </td>
      <td>
        {database.apps.length > 0 ? (
          <span className="flex flex-wrap gap-1">
            {database.apps.map((app) => (
              <Link
                key={app.id}
                to="/apps/$appId"
                params={{ appId: app.id }}
                className="tag mono hover:no-underline"
              >
                {app.name}
              </Link>
            ))}
          </span>
        ) : (
          <span className="faint">—</span>
        )}
      </td>
      <td className="whitespace-nowrap text-right">
        <span className="inline-flex gap-1.5">
          <Button size="sm" onClick={() => void copyUrl()}>
            <Copy strokeWidth={1.7} />
            Copy URL
          </Button>
          <Link
            to="/databases/$databaseId"
            params={{ databaseId: database.id }}
            className={buttonClass({ size: "sm", variant: "ghost" })}
          >
            Open
          </Link>
        </span>
      </td>
    </tr>
  );
}
