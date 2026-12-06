import type { AppDetail } from "@aiodeploy/shared";
import { useQuery } from "@tanstack/react-query";
import { Link, Outlet } from "@tanstack/react-router";
import {
  FolderOpen,
  Gauge,
  Globe,
  History,
  KeyRound,
  Layers,
  Play,
  RotateCw,
  Settings,
  Square,
  Terminal,
  Upload,
} from "lucide-react";
import { AppContext } from "@/components/apps/app-context";
import { AppStatusBadge } from "@/components/apps/app-status";
import { AppTile } from "@/components/apps/app-tile";
import { Button, buttonClass } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { EmptyState } from "@/components/ui/empty-state";
import { ApiError } from "@/lib/api";
import { endpointOf, isUp, sourceKind, sourceLabel, TEMPLATES } from "@/lib/apps";
import { appQuery } from "@/lib/queries";
import { useAppAction } from "@/lib/use-app-action";

const TABS = [
  { to: "/apps/$appId", label: "Overview", icon: Gauge, exact: true, permission: "view" },
  {
    to: "/apps/$appId/console",
    label: "Console",
    icon: Terminal,
    exact: false,
    permission: "view",
  },
  { to: "/apps/$appId/files", label: "Files", icon: FolderOpen, exact: false, permission: "files" },
  {
    to: "/apps/$appId/deployments",
    label: "Deployments",
    icon: History,
    exact: false,
    permission: "view",
  },
  {
    to: "/apps/$appId/environment",
    label: "Environment",
    icon: KeyRound,
    exact: false,
    permission: "settings",
  },
  {
    to: "/apps/$appId/domains",
    label: "Domains",
    icon: Globe,
    exact: false,
    permission: "settings",
  },
  {
    to: "/apps/$appId/settings",
    label: "Settings",
    icon: Settings,
    exact: false,
    permission: "settings",
  },
] as const;

export function AppLayout({ appId }: { appId: string }) {
  const query = useQuery(appQuery(appId));

  if (query.error instanceof ApiError && query.error.status === 404) {
    return (
      <section className="card">
        <EmptyState
          icon={Layers}
          title="App not found"
          description="It may have been deleted, or the link is wrong."
        >
          <Link to="/apps" className={buttonClass({ variant: "pri" })}>
            Back to apps
          </Link>
        </EmptyState>
      </section>
    );
  }

  if (!query.data) {
    return query.isError ? (
      <Callout tone="err">Could not load this app. Retrying…</Callout>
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

  const app = query.data.app;
  return (
    <AppContext.Provider value={app}>
      <div className="flex flex-col gap-3.5">
        <AppHeader app={app} />
        <nav className="tabs" aria-label="App sections">
          {TABS.filter((tab) => app.permissions.includes(tab.permission)).map((tab) => (
            <Link
              key={tab.to}
              to={tab.to}
              params={{ appId }}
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
      <Outlet />
    </AppContext.Provider>
  );
}

function AppHeader({ app }: { app: AppDetail }) {
  const action = useAppAction();
  const busy =
    app.status === "deploying" || action.isPending || !app.permissions.includes("deploy");
  const up = isUp(app.status);
  const failed = app.status === "crashed" || app.status === "missing";
  const run = (name: "start" | "stop" | "restart" | "redeploy") =>
    action.mutate({ id: app.id, name: app.name, action: name });

  return (
    <div className="flex flex-wrap items-start justify-between gap-3.5">
      <div className="flex min-w-0 items-start gap-3.5">
        <AppTile template={app.template} size={44} />
        <div className="flex min-w-0 flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="h1 mono trunc" style={{ fontSize: 20, fontWeight: 600 }}>
              {app.name}
            </h1>
            <AppStatusBadge status={app.status} />
          </div>
          <div className="flex flex-wrap gap-1.5">
            <span className="tag">{TEMPLATES[app.template].label}</span>
            <span className="tag">Docker</span>
            <span className="tag mono" title={sourceLabel(app.source)}>
              {sourceKind(app.source)} · {sourceLabel(app.source)}
            </span>
            <span className="tag mono">{endpointOf(app)}</span>
          </div>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {up || app.status === "deploying" ? (
          <Button disabled={busy} onClick={() => run("stop")}>
            <Square strokeWidth={1.7} />
            Stop
          </Button>
        ) : (
          <Button disabled={busy} onClick={() => run("start")}>
            <Play strokeWidth={1.7} />
            Start
          </Button>
        )}
        <Button variant={failed ? "pri" : "default"} disabled={busy} onClick={() => run("restart")}>
          <RotateCw strokeWidth={1.7} />
          Restart
        </Button>
        <Button disabled={busy} onClick={() => run("redeploy")}>
          <Upload strokeWidth={1.7} />
          Redeploy
        </Button>
      </div>
    </div>
  );
}
