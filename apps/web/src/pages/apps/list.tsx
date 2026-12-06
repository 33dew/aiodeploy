import type { AppSummary } from "@aiodeploy/shared";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Layers, LayoutGrid, List, Plus, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { AppCard } from "@/components/apps/app-card";
import { AppsTable } from "@/components/apps/apps-table";
import { useIsManager } from "@/components/current-user";
import { buttonClass } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { sourceLabel, statusCounts } from "@/lib/apps";
import { appsQuery } from "@/lib/queries";

type Filter = "all" | "running" | "stopped" | "failed";

const VIEW_KEY = "aio-apps-view";

function readView(): "cards" | "table" {
  try {
    return localStorage.getItem(VIEW_KEY) === "table" ? "table" : "cards";
  } catch {
    return "cards";
  }
}

function matches(app: AppSummary, filter: Filter, query: string): boolean {
  const status = app.status;
  const statusOk =
    filter === "all" ||
    (filter === "running" &&
      (status === "running" || status === "restarting" || status === "deploying")) ||
    (filter === "stopped" && (status === "stopped" || status === "unknown")) ||
    (filter === "failed" && (status === "crashed" || status === "missing"));
  const needle = query.trim().toLowerCase();
  const text = `${app.name} ${sourceLabel(app.source)} ${app.hostPort ?? ""}`.toLowerCase();
  return statusOk && (!needle || text.includes(needle));
}

export function AppsListPage() {
  const manager = useIsManager();
  const apps = useQuery(appsQuery);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [view, setView] = useState<"cards" | "table">(readView);

  const list = apps.data?.apps ?? [];
  const counts = statusCounts(list);
  const visible = useMemo(
    () => list.filter((app) => matches(app, filter, query)),
    [list, filter, query],
  );

  function changeView(next: "cards" | "table") {
    setView(next);
    try {
      localStorage.setItem(VIEW_KEY, next);
    } catch {
      return;
    }
  }

  const summary = [
    `${list.length} ${list.length === 1 ? "app" : "apps"}`,
    counts.running ? `${counts.running} running` : null,
    counts.deploying ? `${counts.deploying} deploying` : null,
    counts.stopped ? `${counts.stopped} stopped` : null,
    counts.failed ? `${counts.failed} failed` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <>
      <PageHeader
        title="Apps"
        subtitle={apps.data ? <span>{summary}</span> : null}
        actions={
          manager ? (
            <Link to="/apps/new" className={buttonClass({ variant: "pri" })}>
              <Plus strokeWidth={2} />
              New app
            </Link>
          ) : null
        }
      />

      {apps.data && !apps.data.docker.available ? (
        <Callout tone="warn">
          Docker is not reachable on this server, so app status is unknown.{" "}
          <span className="mono">{apps.data.docker.error}</span>
        </Callout>
      ) : null}

      {apps.data && list.length === 0 ? (
        <section className="card">
          <EmptyState
            icon={Layers}
            title="No apps yet"
            description={
              manager
                ? "Deploy a bot, site or API from Git, a ZIP or a Docker image. We’ll build it, pick a port and stream its logs."
                : "Nobody has shared an app with you yet. Ask an admin for access."
            }
          >
            {manager ? (
              <Link to="/apps/new" className={buttonClass({ variant: "pri" })}>
                Deploy your first app
              </Link>
            ) : null}
          </EmptyState>
        </section>
      ) : null}

      {list.length > 0 ? (
        <>
          <div className="flex flex-wrap items-center gap-2.5">
            <label className="flex h-[34px] max-w-[360px] flex-[1_1_260px] items-center gap-2 rounded-[7px] border border-bd2 bg-s1 px-2.5">
              <Search size={14} strokeWidth={1.7} className="faint" aria-hidden="true" />
              <span className="sr-only">Filter apps</span>
              <input
                type="search"
                placeholder="Filter by name, source or port"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                className="min-w-0 flex-1 bg-transparent text-tx outline-none placeholder:text-tx3"
              />
            </label>
            <fieldset className="seg" aria-label="Status">
              {(
                [
                  ["all", "All", null],
                  ["running", "Running", "var(--ok)"],
                  ["stopped", "Stopped", "var(--off)"],
                  ["failed", "Failed", "var(--err)"],
                ] as const
              ).map(([value, label, color]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={filter === value}
                  onClick={() => setFilter(value)}
                >
                  {color ? <span className="dot" style={{ color }} /> : null}
                  {label}
                  {value === "all" ? <span className="faint">{list.length}</span> : null}
                </button>
              ))}
            </fieldset>
            <div className="flex-1" />
            <fieldset className="seg" aria-label="View">
              <button
                type="button"
                aria-pressed={view === "cards"}
                onClick={() => changeView("cards")}
              >
                <LayoutGrid strokeWidth={1.7} />
                Cards
              </button>
              <button
                type="button"
                aria-pressed={view === "table"}
                onClick={() => changeView("table")}
              >
                <List strokeWidth={1.7} />
                Table
              </button>
            </fieldset>
          </div>

          {visible.length === 0 ? (
            <p className="faint m-0 py-8 text-center">No apps match these filters.</p>
          ) : view === "cards" ? (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-4">
              {visible.map((app) => (
                <AppCard key={app.id} app={app} />
              ))}
              {manager ? (
                <Link
                  to="/apps/new"
                  className="card flex min-h-[230px] flex-col items-center justify-center gap-2.5 border-dashed bg-transparent text-tx2 hover:no-underline"
                >
                  <span className="tile ac">
                    <Plus size={16} strokeWidth={2} aria-hidden="true" />
                  </span>
                  <span className="font-medium text-tx">Deploy another app</span>
                  <span className="faint" style={{ fontSize: 12 }}>
                    From Git, a ZIP or an image
                  </span>
                </Link>
              ) : null}
            </div>
          ) : (
            <section className="card">
              <AppsTable apps={visible} detailed />
            </section>
          )}
        </>
      ) : null}

      {!apps.data && !apps.isError ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-4">
          {[0, 1, 2].map((key) => (
            <div key={key} className="card card-b flex flex-col gap-3">
              <div className="flex items-center gap-2.5">
                <span className="skel size-8 rounded-lg" />
                <span className="flex flex-1 flex-col gap-1.5">
                  <span className="skel" style={{ height: 12, width: "50%" }} />
                  <span className="skel" style={{ height: 10, width: "32%" }} />
                </span>
              </div>
              <span className="skel" style={{ height: 6 }} />
            </div>
          ))}
        </div>
      ) : null}
    </>
  );
}
