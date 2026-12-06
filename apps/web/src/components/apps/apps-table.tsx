import type { AppSummary } from "@aiodeploy/shared";
import { Link } from "@tanstack/react-router";
import { endpointOf, sourceKind, TEMPLATES } from "@/lib/apps";
import { formatBytes, formatPercent, formatRelative } from "@/lib/format";
import { AppQuickActions } from "./app-actions";
import { AppStatusBadge } from "./app-status";
import { AppTile } from "./app-tile";

export function AppsTable({ apps, detailed }: { apps: AppSummary[]; detailed?: boolean }) {
  return (
    <div className="overflow-x-auto">
      <table className="tbl" style={detailed ? { minWidth: 860 } : undefined}>
        <thead>
          <tr>
            <th>App</th>
            <th>Status</th>
            <th className="max-md:hidden">CPU</th>
            <th className="max-md:hidden">RAM</th>
            <th className="max-md:hidden">Domain / endpoint</th>
            {detailed ? <th className="max-md:hidden">Last deploy</th> : null}
            <th className="text-right">Actions</th>
          </tr>
        </thead>
        <tbody>
          {apps.map((app) => (
            <tr key={app.id}>
              <td>
                <Link
                  to="/apps/$appId"
                  params={{ appId: app.id }}
                  className="flex items-center gap-2.5 text-tx hover:no-underline"
                >
                  <AppTile template={app.template} size={28} />
                  <span className="flex min-w-0 flex-col gap-px">
                    <span className="mono font-medium" style={{ fontSize: 13 }}>
                      {app.name}
                    </span>
                    <span className="faint" style={{ fontSize: 11.5 }}>
                      {TEMPLATES[app.template].label} · {sourceKind(app.source)}
                    </span>
                  </span>
                </Link>
              </td>
              <td>
                <AppStatusBadge status={app.status} />
              </td>
              <td className="mono muted max-md:hidden">
                {app.usage ? formatPercent(app.usage.cpuPercent) : "—"}
              </td>
              <td className="mono muted max-md:hidden">
                {app.usage ? formatBytes(app.usage.memoryBytes, 0) : "—"}
              </td>
              <td className="mono faint trunc max-w-[200px] max-md:hidden">
                {app.domains[0] ?? endpointOf(app)}
              </td>
              {detailed ? (
                <td className="faint max-md:hidden">
                  {app.lastDeployment ? formatRelative(app.lastDeployment.createdAt) : "—"}
                </td>
              ) : null}
              <td className="text-right">
                <AppQuickActions app={app} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
