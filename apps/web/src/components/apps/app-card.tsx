import type { AppSummary } from "@aiodeploy/shared";
import { Link } from "@tanstack/react-router";
import { Lock, X } from "lucide-react";
import { endpointOf, sourceKind, TEMPLATES } from "@/lib/apps";
import { formatBytes, formatPercent, formatRelative } from "@/lib/format";
import { AppQuickActions } from "./app-actions";
import { AppStatusBadge } from "./app-status";
import { AppTile } from "./app-tile";

function deployLine(app: AppSummary): string {
  const deployment = app.lastDeployment;
  if (app.status === "crashed" && app.stoppedAt) {
    return `Crashed ${formatRelative(app.stoppedAt)}`;
  }
  if (!deployment) {
    return "Never deployed";
  }
  if (deployment.status === "running" || deployment.status === "pending") {
    return "Deploying…";
  }
  if (deployment.status === "failed") {
    return `Deploy failed ${formatRelative(deployment.createdAt)}`;
  }
  return `Deployed ${formatRelative(deployment.createdAt)}${deployment.triggeredBy ? ` by ${deployment.triggeredBy}` : ""}`;
}

export function AppCard({ app }: { app: AppSummary }) {
  const cpu = app.usage?.cpuPercent ?? 0;
  const memoryLimit = app.usage?.memoryLimitBytes || (app.memoryMb ?? 0) * 1024 * 1024;
  const memoryShare = app.usage && memoryLimit ? (app.usage.memoryBytes / memoryLimit) * 100 : 0;
  const failed = app.status === "crashed" || app.status === "missing";
  return (
    <article
      className="card flex flex-col"
      style={failed ? { borderColor: "color-mix(in srgb, var(--err) 45%, var(--bd))" } : undefined}
    >
      <Link
        to="/apps/$appId"
        params={{ appId: app.id }}
        className="flex flex-col gap-3.5 p-4 text-tx hover:no-underline"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <AppTile template={app.template} />
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="mono trunc" style={{ fontSize: 14, fontWeight: 600 }}>
                {app.name}
              </span>
              <span className="faint" style={{ fontSize: 12 }}>
                {TEMPLATES[app.template].label}
              </span>
            </div>
          </div>
          <AppStatusBadge status={app.status} />
        </div>
        <div className="flex flex-wrap gap-1.5">
          <span className="tag">{sourceKind(app.source)}</span>
          <span className="tag mono">{endpointOf(app)}</span>
        </div>
        <div className="mono trunc flex items-center gap-1.5 text-tx2" style={{ fontSize: 12 }}>
          {app.hostPort ? (
            <Lock size={14} strokeWidth={1.7} className="text-tx3" aria-hidden="true" />
          ) : (
            <X size={14} strokeWidth={1.7} className="text-tx3" aria-hidden="true" />
          )}
          {app.domains[0]
            ? `${app.domains[0]}${app.domains.length > 1 ? ` +${app.domains.length - 1}` : ""}`
            : app.hostPort
              ? "No domain yet"
              : "No public port"}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1">
            <div className="flex justify-between" style={{ fontSize: 11.5 }}>
              <span className="faint">CPU</span>
              <span className="mono muted" style={{ fontSize: 11.5 }}>
                {app.usage ? formatPercent(cpu) : "—"}
              </span>
            </div>
            <div className="bar">
              <i style={{ width: `${Math.min(100, cpu)}%` }} />
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <div className="flex justify-between" style={{ fontSize: 11.5 }}>
              <span className="faint">RAM</span>
              <span className="mono muted" style={{ fontSize: 11.5 }}>
                {app.usage ? formatBytes(app.usage.memoryBytes, 0) : "—"}
              </span>
            </div>
            <div className="bar">
              <i style={{ width: `${Math.min(100, memoryShare)}%`, background: "var(--info)" }} />
            </div>
          </div>
        </div>
      </Link>
      <div className="flex items-center justify-between border-t py-2 pr-2.5 pl-4">
        <span className="faint trunc" style={{ fontSize: 12 }}>
          {deployLine(app)}
        </span>
        <AppQuickActions app={app} toggle={false} />
      </div>
    </article>
  );
}
