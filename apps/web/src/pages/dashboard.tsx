import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { AlertTriangle, Database, Globe, Layers, Plus, UserPlus } from "lucide-react";
import { ActivityFeed, ActivityFeedSkeleton } from "@/components/activity-feed";
import { AppsTable } from "@/components/apps/apps-table";
import { useIsManager } from "@/components/current-user";
import { ResourceCards, ResourceCardsSkeleton } from "@/components/resource-cards";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { statusCounts } from "@/lib/apps";
import { formatBytes, formatRelative, formatUptime } from "@/lib/format";
import { appsQuery, auditQuery, serverStatsQuery } from "@/lib/queries";

export function DashboardPage() {
  const manager = useIsManager();
  const stats = useQuery(serverStatsQuery);
  const audit = useQuery({ ...auditQuery(8), enabled: manager });
  const server = stats.data?.stats;
  const apps = useQuery(appsQuery);
  const list = apps.data?.apps ?? [];
  const counts = statusCounts(list);
  const crashed = list.filter((app) => app.status === "crashed" || app.status === "missing");

  return (
    <>
      <PageHeader
        title="Dashboard"
        subtitle={
          server ? (
            <>
              <span className="mono">{server.hostname}</span>
              <span className="faint">·</span>
              <span>{server.os}</span>
              <span className="faint">·</span>
              <span>
                {server.cpu.cores} vCPU · {formatBytes(server.memory.totalBytes, 0)} RAM
                {server.disk ? ` · ${formatBytes(server.disk.totalBytes, 0)}` : ""}
              </span>
              <span className="faint">·</span>
              <span>{formatUptime(server.uptimeSeconds)}</span>
            </>
          ) : (
            <span className="skel inline-block" style={{ height: 12, width: 320 }} />
          )
        }
        actions={
          manager ? (
            <>
              <Link to="/databases" className={buttonClass({})}>
                <Database strokeWidth={1.7} />
                New database
              </Link>
              <Link to="/domains" className={buttonClass({})}>
                <Globe strokeWidth={1.7} />
                Add domain
              </Link>
              <Link to="/users" className={buttonClass({})}>
                <UserPlus strokeWidth={1.7} />
                Invite user
              </Link>
              <Link to="/apps/new" className={buttonClass({ variant: "pri" })}>
                <Plus strokeWidth={2} />
                New app
              </Link>
            </>
          ) : null
        }
      />

      {stats.isError ? (
        <Callout tone="err">Could not load server stats. Retrying…</Callout>
      ) : server ? (
        <ResourceCards stats={server} />
      ) : (
        <ResourceCardsSkeleton />
      )}

      <div className="split">
        <div className="main">
          <section className="card">
            <div className="card-h">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="h2">Apps</h2>
                {list.length > 0 ? (
                  <span className="flex flex-wrap gap-1.5">
                    {counts.running ? <Badge tone="run">{counts.running} running</Badge> : null}
                    {counts.deploying ? (
                      <Badge tone="dep" indicator="spin">
                        {counts.deploying} deploying
                      </Badge>
                    ) : null}
                    {counts.stopped ? <Badge tone="stop">{counts.stopped} stopped</Badge> : null}
                    {counts.failed ? <Badge tone="err">{counts.failed} failed</Badge> : null}
                  </span>
                ) : null}
              </div>
              <Link to="/apps" className={buttonClass({ variant: "ghost", size: "sm" })}>
                View all
              </Link>
            </div>
            {apps.data && list.length === 0 ? (
              <EmptyState
                icon={Layers}
                title="No apps yet"
                description="Deploy a bot, site or API from Git, a ZIP or a Docker image. We’ll build it, pick a port and stream its logs."
              >
                {manager ? (
                  <Link to="/apps/new" className={buttonClass({ variant: "pri" })}>
                    Deploy your first app
                  </Link>
                ) : null}
              </EmptyState>
            ) : list.length > 0 ? (
              <AppsTable apps={list.slice(0, 8)} />
            ) : (
              <div className="flex flex-col gap-3 p-4">
                {[0, 1, 2].map((key) => (
                  <span key={key} className="skel" style={{ height: 28 }} />
                ))}
              </div>
            )}
          </section>
        </div>

        <aside className="side">
          {crashed.map((app) => (
            <section
              key={app.id}
              className="card card-b flex flex-col gap-3"
              style={{ borderColor: "color-mix(in srgb, var(--err) 45%, var(--bd))" }}
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle
                  size={16}
                  strokeWidth={1.7}
                  className="mt-0.5 flex-none text-err"
                  aria-hidden="true"
                />
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="font-medium">
                    <span className="mono">{app.name}</span>{" "}
                    {app.status === "crashed" ? "crashed" : "is not deployed"}
                  </span>
                  <span className="faint" style={{ fontSize: 12 }}>
                    {app.exitCode !== null ? `Exit code ${app.exitCode}` : "No container"}
                    {app.stoppedAt ? ` · ${formatRelative(app.stoppedAt)}` : ""}
                  </span>
                </span>
              </div>
              <div className="flex gap-2">
                <Link
                  to="/apps/$appId/console"
                  params={{ appId: app.id }}
                  className={buttonClass({ size: "sm" })}
                >
                  View logs
                </Link>
                <Link
                  to="/apps/$appId"
                  params={{ appId: app.id }}
                  className={buttonClass({ size: "sm", variant: "ghost" })}
                >
                  Open app
                </Link>
              </div>
            </section>
          ))}
          {manager ? (
            <section className="card">
              <div className="card-h">
                <h2 className="h2">Activity</h2>
                <Link to="/server" className={buttonClass({ variant: "ghost", size: "sm" })}>
                  Audit log
                </Link>
              </div>
              {audit.data ? <ActivityFeed events={audit.data.events} /> : <ActivityFeedSkeleton />}
            </section>
          ) : null}
        </aside>
      </div>
    </>
  );
}
