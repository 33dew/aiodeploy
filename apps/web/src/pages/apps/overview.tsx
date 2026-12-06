import type { AppDetail } from "@aiodeploy/shared";
import { Link } from "@tanstack/react-router";
import { Copy, Lock, Terminal } from "lucide-react";
import { useCurrentApp } from "@/components/apps/app-context";
import { LogLine } from "@/components/apps/log-lines";
import { useIsManager } from "@/components/current-user";
import { DatabaseTile } from "@/components/databases/database-tile";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClass } from "@/components/ui/button";
import { Sparkline } from "@/components/ui/sparkline";
import {
  deploymentView,
  endpointOf,
  formatDuration,
  formatLimits,
  isUp,
  sourceLabel,
  statusView,
  TRIGGER_LABELS,
} from "@/lib/apps";
import { formatBytes, formatPercent, formatRelative } from "@/lib/format";
import { useAppLogs } from "@/lib/use-app-logs";
import { useCopy } from "@/lib/use-copy";

function statusLine(app: AppDetail): string {
  if (isUp(app.status) && app.startedAt) {
    const restarts = `${app.restartCount} ${app.restartCount === 1 ? "restart" : "restarts"}`;
    return `Up ${formatDuration(Date.now() - app.startedAt)} · ${restarts}`;
  }
  if (app.status === "crashed") {
    const code = app.exitCode === null ? "" : ` with code ${app.exitCode}`;
    return `Exited${code}${app.stoppedAt ? ` ${formatRelative(app.stoppedAt)}` : ""}`;
  }
  if (app.status === "deploying") {
    return "A deployment is in progress";
  }
  if (app.status === "missing") {
    return "The container is gone. Redeploy to recreate it.";
  }
  if (app.status === "unknown") {
    return "Docker is not reachable right now";
  }
  return app.stoppedAt ? `Stopped ${formatRelative(app.stoppedAt)}` : "Not running";
}

export function AppOverviewPage() {
  const app = useCurrentApp();
  const manager = useIsManager();
  const canSettings = app.permissions.includes("settings");
  const copy = useCopy();
  const logs = useAppLogs(app.id);
  const view = statusView(app.status);
  const usage = app.usage;
  const memoryLimit = usage?.memoryLimitBytes || (app.memoryMb ?? 0) * 1024 * 1024;
  const memoryHistoryMax = memoryLimit
    ? memoryLimit
    : Math.max(...app.history.memory, usage?.memoryBytes ?? 0, 1);
  const deployment = app.lastDeployment;
  const preview = logs.lines.slice(-8);

  return (
    <div className="split">
      <div className="main">
        <section className="card overflow-hidden">
          <div className="flex flex-wrap">
            <div className="flex flex-[1_1_260px] flex-col gap-2.5 border-r p-5">
              <span className="label">Status</span>
              <div className="flex items-center gap-3">
                <span
                  className="size-3.5 rounded-full"
                  style={{
                    background: view.color,
                    boxShadow: `0 0 0 5px color-mix(in srgb, ${view.color} 16%, transparent)`,
                  }}
                />
                <span style={{ fontSize: 28, fontWeight: 600, letterSpacing: "-0.02em" }}>
                  {view.label}
                </span>
              </div>
              <span className="muted">{statusLine(app)}</span>
            </div>
            <div className="flex flex-[1_1_220px] flex-col gap-2.5 border-r p-5">
              <span className="label">Internal port</span>
              {app.hostPort ? (
                <div className="copy mono" style={{ fontSize: 13 }}>
                  <span className="v">{endpointOf(app)}</span>
                  <Button
                    variant="ghost"
                    size="sm"
                    icon
                    aria-label="Copy address"
                    onClick={() => void copy(endpointOf(app))}
                  >
                    <Copy strokeWidth={1.7} />
                  </Button>
                </div>
              ) : (
                <div className="copy mono" style={{ fontSize: 13 }}>
                  <span className="v faint">No public port</span>
                </div>
              )}
              <span className="faint" style={{ fontSize: 12 }}>
                {app.hostPort
                  ? `Assigned automatically · container port ${app.internalPort}`
                  : "This app does not listen on a port"}
              </span>
            </div>
            <div className="flex flex-[1_1_220px] flex-col gap-2.5 p-5">
              <span className="label">Public URL</span>
              {app.domains[0] ? (
                <a
                  href={`https://${app.domains[0]}`}
                  target="_blank"
                  rel="noreferrer"
                  className="mono trunc flex h-[34px] items-center gap-1.5 text-tx"
                  style={{ fontSize: 13 }}
                >
                  <Lock size={14} strokeWidth={1.7} className="text-ok" aria-hidden="true" />
                  {app.domains[0]}
                </a>
              ) : (
                <span
                  className="mono faint flex h-[34px] items-center gap-1.5"
                  style={{ fontSize: 13 }}
                >
                  <Lock size={14} strokeWidth={1.7} aria-hidden="true" />
                  No domain yet
                </span>
              )}
              <span className="faint" style={{ fontSize: 12 }}>
                {!canSettings ? (
                  app.domains.length > 1 ? (
                    `+${app.domains.length - 1} more`
                  ) : null
                ) : app.hostPort ? (
                  <Link to="/apps/$appId/domains" params={{ appId: app.id }} className="link">
                    {app.domains.length > 1
                      ? `+${app.domains.length - 1} more · manage domains`
                      : app.domains.length === 1
                        ? "Manage domains"
                        : "Add a domain with automatic SSL"}
                  </Link>
                ) : (
                  "Apps without a port cannot have a domain"
                )}
              </span>
            </div>
          </div>
        </section>

        <section className="card">
          <div className="card-h">
            <h2 className="h2">Resources</h2>
            <span className="faint" style={{ fontSize: 12 }}>
              Last 5 minutes
            </span>
          </div>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-6 p-4">
            <div className="flex flex-col gap-2">
              <div className="flex justify-between">
                <span className="muted">CPU</span>
                <span className="mono">
                  <b className="font-semibold">{usage ? formatPercent(usage.cpuPercent) : "—"}</b>{" "}
                  <span className="faint">{app.cpus ? `/ ${app.cpus} vCPU` : "/ no limit"}</span>
                </span>
              </div>
              <Sparkline
                height={120}
                max={Math.max(10, ...app.history.cpu)}
                series={[{ values: app.history.cpu, color: "var(--ac)", fill: "var(--acbg)" }]}
              />
            </div>
            <div className="flex flex-col gap-2">
              <div className="flex justify-between">
                <span className="muted">Memory</span>
                <span className="mono">
                  <b className="font-semibold">{usage ? formatBytes(usage.memoryBytes, 0) : "—"}</b>{" "}
                  <span className="faint">
                    {memoryLimit ? `/ ${formatBytes(memoryLimit, 0)}` : "/ no limit"}
                  </span>
                </span>
              </div>
              <Sparkline
                height={120}
                max={memoryHistoryMax}
                series={[
                  {
                    values: app.history.memory,
                    color: "var(--info)",
                    fill: "color-mix(in srgb, var(--info) 12%, transparent)",
                  },
                ]}
              />
            </div>
          </div>
        </section>

        <section className="card">
          <div className="card-h">
            <h2 className="h2">Live logs</h2>
            <Link
              to="/apps/$appId/console"
              params={{ appId: app.id }}
              className={buttonClass({ size: "sm" })}
            >
              <Terminal strokeWidth={1.7} />
              Open console
            </Link>
          </div>
          <div
            className="term min-h-[120px] rounded-t-none border-0"
            style={{ padding: "12px 16px" }}
          >
            {preview.length === 0 ? (
              <div className="t">
                {logs.connection === "live" ? "No output yet." : "Connecting to logs…"}
              </div>
            ) : (
              preview.map((line) => <LogLine key={line.id} line={line} />)
            )}
          </div>
        </section>
      </div>

      <aside className="side">
        <section className="card">
          <div className="card-h">
            <h2 className="h2">Latest deploy</h2>
            {deployment ? (
              <Badge
                tone={deploymentView(deployment.status).tone}
                indicator={deploymentView(deployment.status).indicator}
              >
                {deploymentView(deployment.status).label}
              </Badge>
            ) : null}
          </div>
          <div className="card-b flex flex-col gap-3">
            {deployment ? (
              <>
                <div className="flex flex-col gap-1">
                  <span>{deployment.commit?.message || TRIGGER_LABELS[deployment.trigger]}</span>
                  <span className="faint" style={{ fontSize: 12 }}>
                    <span className="mono text-ac2">
                      {deployment.commit ? deployment.commit.sha.slice(0, 7) : deployment.image}
                    </span>
                    {deployment.triggeredBy ? ` · ${deployment.triggeredBy}` : ""} ·{" "}
                    {formatRelative(deployment.createdAt)}
                    {deployment.finishedAt
                      ? ` · ${formatDuration(deployment.finishedAt - deployment.createdAt)}`
                      : ""}
                  </span>
                </div>
                <div className="flex gap-2">
                  <Link
                    to="/apps/$appId/deployments"
                    params={{ appId: app.id }}
                    search={{ open: deployment.id }}
                    className={buttonClass({ size: "sm" })}
                  >
                    Deploy log
                  </Link>
                </div>
              </>
            ) : (
              <span className="faint">Never deployed</span>
            )}
          </div>
        </section>

        <section className="card">
          <div className="card-h">
            <h2 className="h2">Databases</h2>
            {manager ? (
              <Link to="/databases" className={buttonClass({ size: "sm", variant: "ghost" })}>
                {app.databases.length > 0 ? "All databases" : "Add one"}
              </Link>
            ) : null}
          </div>
          {app.databases.length === 0 ? (
            <div className="card-b faint">
              {manager
                ? "None connected. Open a database and use Connect to app."
                : "None connected."}
            </div>
          ) : (
            app.databases.map((database) => {
              const body = (
                <>
                  <DatabaseTile engine={database.engine} size={28} />
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="mono trunc font-medium">{database.name}</span>
                    <span className="faint mono wrap-any" style={{ fontSize: 11.5 }}>
                      {database.envKeys[0]}
                      {database.envKeys.length > 1 ? ` +${database.envKeys.length - 1}` : ""}
                    </span>
                  </span>
                </>
              );
              return manager ? (
                <Link
                  key={database.id}
                  to="/databases/$databaseId"
                  params={{ databaseId: database.id }}
                  className="flex items-center gap-3 border-t px-4 py-3 text-tx hover:no-underline"
                >
                  {body}
                </Link>
              ) : (
                <div key={database.id} className="flex items-center gap-3 border-t px-4 py-3">
                  {body}
                </div>
              );
            })
          )}
        </section>

        <section className="card card-b">
          <dl className="kv m-0">
            <dt>Source</dt>
            <dd className="mono wrap-any" style={{ fontSize: 12 }} title={sourceLabel(app.source)}>
              {sourceLabel(app.source)}
            </dd>
            {app.source.type !== "image" && app.source.rootDir ? (
              <>
                <dt>Root</dt>
                <dd className="mono wrap-any" style={{ fontSize: 12 }}>
                  {app.source.rootDir}
                </dd>
              </>
            ) : null}
            <dt>Start</dt>
            <dd className="mono wrap-any" style={{ fontSize: 12 }}>
              {app.command ?? (app.source.type === "image" ? "Image default" : "Detected")}
            </dd>
            <dt>Container</dt>
            <dd className="mono wrap-any" style={{ fontSize: 12 }}>
              {app.containerName}
            </dd>
            <dt>Limits</dt>
            <dd className="mono" style={{ fontSize: 12 }}>
              {formatLimits(app)}
            </dd>
            <dt>Auto-restart</dt>
            <dd>
              {app.autoRestart ? (
                <Badge tone="run" indicator="none">
                  On failure
                </Badge>
              ) : (
                <Badge tone="stop" indicator="none">
                  Off
                </Badge>
              )}
            </dd>
          </dl>
        </section>
      </aside>
    </div>
  );
}
