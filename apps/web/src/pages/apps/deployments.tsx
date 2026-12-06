import type { ActionResponse, DeploymentSummary } from "@aiodeploy/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, Copy, History, Upload } from "lucide-react";
import { Fragment } from "react";
import { useCurrentApp } from "@/components/apps/app-context";
import { DeployLog } from "@/components/apps/deploy-log";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { deploymentView, formatDuration, repoName, TRIGGER_LABELS } from "@/lib/apps";
import { errorMessage } from "@/lib/form-errors";
import { avatarColor, formatRelative, initials } from "@/lib/format";
import { deploymentQuery, deploymentsQuery } from "@/lib/queries";
import { useAppAction } from "@/lib/use-app-action";
import { useCopy } from "@/lib/use-copy";
import { cn } from "@/lib/utils";

export function AppDeploymentsPage({
  open,
  onOpenChange,
}: {
  open: string | undefined;
  onOpenChange: (id: string | undefined) => void;
}) {
  const app = useCurrentApp();
  const list = useQuery(deploymentsQuery(app.id));
  const action = useAppAction();
  const deployments = list.data?.deployments ?? [];
  const live = deployments.find((item) => item.status === "succeeded")?.id;

  return (
    <>
      <div className="callout flex-wrap items-center justify-between">
        <span>
          {app.source.type === "git" ? (
            <>
              Each deploy fetches the latest commit of{" "}
              <span className="mono">
                {repoName(app.source.url)}@{app.source.branch}
              </span>
              , builds an image and swaps the container.
            </>
          ) : app.source.type === "zip" ? (
            <>
              Redeploys rebuild from the files in <span className="mono">source/</span>. Upload a
              new ZIP in Settings.
            </>
          ) : (
            <>
              Deployments pull <span className="mono">{app.source.image}</span> and recreate the
              container.
            </>
          )}{" "}
          The last 3 images are kept for rollback.
        </span>
        <Button
          size="sm"
          disabled={app.status === "deploying" || action.isPending}
          onClick={() => action.mutate({ id: app.id, name: app.name, action: "redeploy" })}
        >
          <Upload strokeWidth={1.7} />
          Redeploy
        </Button>
      </div>

      {list.isError ? <Callout tone="err">Could not load deployments. Retrying…</Callout> : null}

      <section className="card overflow-hidden">
        <div
          className="dep bg-s1 text-tx3"
          style={{ padding: "9px 16px", fontSize: 12, fontWeight: 500 }}
        >
          <span />
          <span>Deployment</span>
          <span className="hm">By</span>
          <span className="hm">Duration</span>
          <span>Status</span>
          <span className="hm text-right">When</span>
        </div>
        {list.data && deployments.length === 0 ? (
          <p className="faint m-0 p-6 text-center">No deployments yet.</p>
        ) : null}
        {!list.data && !list.isError
          ? [0, 1, 2].map((key) => (
              <div key={key} className="dep">
                <span />
                <span className="skel" style={{ height: 12, width: "60%" }} />
              </div>
            ))
          : null}
        {deployments.map((deployment) => (
          <Fragment key={deployment.id}>
            <DeploymentRow
              deployment={deployment}
              live={deployment.id === live}
              expanded={deployment.id === open}
              onToggle={() => onOpenChange(deployment.id === open ? undefined : deployment.id)}
            />
            {deployment.id === open ? (
              <DeploymentLogPanel
                appId={app.id}
                appName={app.name}
                deployment={deployment}
                busy={app.status === "deploying"}
              />
            ) : null}
          </Fragment>
        ))}
      </section>
    </>
  );
}

function DeploymentRow({
  deployment,
  live,
  expanded,
  onToggle,
}: {
  deployment: DeploymentSummary;
  live: boolean;
  expanded: boolean;
  onToggle: () => void;
}) {
  const view = deploymentView(deployment.status);
  const Chevron = expanded ? ChevronDown : ChevronRight;
  return (
    <button
      type="button"
      className={cn(
        "dep w-full cursor-pointer border-x-0 border-t-0 text-left text-tx",
        expanded ? "bg-s2" : "bg-transparent hover:bg-s1",
      )}
      style={{ font: "inherit" }}
      aria-expanded={expanded}
      onClick={onToggle}
    >
      <Chevron
        size={14}
        strokeWidth={1.7}
        className={expanded ? undefined : "text-tx3"}
        aria-hidden="true"
      />
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="trunc">
          {deployment.commit?.message || TRIGGER_LABELS[deployment.trigger]}
        </span>
        <span className="faint mono trunc" style={{ fontSize: 11.5 }}>
          {deployment.commit ? (
            <span className="text-ac2">{deployment.commit.sha.slice(0, 7)}</span>
          ) : null}
          {deployment.commit ? " · " : null}
          {deployment.commit ? TRIGGER_LABELS[deployment.trigger].toLowerCase() : null}
          {deployment.commit ? null : <span className="text-ac2">{deployment.image}</span>}
        </span>
      </span>
      <span className="hm flex min-w-0 items-center gap-2">
        {deployment.triggeredBy ? (
          <>
            <span
              className="avatar"
              style={{
                width: 22,
                height: 22,
                fontSize: 10,
                background: avatarColor(deployment.triggeredBy),
              }}
            >
              {initials(deployment.triggeredBy)}
            </span>
            <span className="trunc">{deployment.triggeredBy}</span>
          </>
        ) : (
          <span className="faint">System</span>
        )}
      </span>
      <span className="mono muted hm">
        {deployment.finishedAt ? formatDuration(deployment.finishedAt - deployment.createdAt) : "—"}
      </span>
      <span>
        {live ? (
          <Badge tone="run">Live</Badge>
        ) : (
          <Badge
            tone={deployment.status === "succeeded" ? "stop" : view.tone}
            indicator={view.indicator}
          >
            {view.label}
          </Badge>
        )}
      </span>
      <span className="faint hm text-right">{formatRelative(deployment.createdAt)}</span>
    </button>
  );
}

function DeploymentLogPanel({
  appId,
  appName,
  deployment: summary,
  busy,
}: {
  appId: string;
  appName: string;
  deployment: DeploymentSummary;
  busy: boolean;
}) {
  const query = useQuery(deploymentQuery(appId, summary.id));
  const queryClient = useQueryClient();
  const toast = useToast();
  const copy = useCopy();
  const deployment = query.data?.deployment;
  const running = deployment?.status === "running" || deployment?.status === "pending";
  const rollback = useMutation({
    mutationFn: () =>
      api<ActionResponse>(`/apps/${appId}/deployments/${summary.id}/rollback`, { method: "POST" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["apps"] });
      toast.show({ tone: "ok", title: `Rolling back ${appName}` });
    },
    onError: (error) =>
      toast.show({ tone: "err", title: "Rollback failed", description: errorMessage(error) }),
  });
  return (
    <div className="border-b bg-s2 px-4 pb-4">
      <div
        className="term-bar rounded-t-[10px] border border-b-0"
        style={{ borderColor: "#1e242c" }}
      >
        <span className="lv-dbg trunc">
          Deploy log{summary.commit?.author ? ` · ${summary.commit.author}` : ""} · {summary.image}
        </span>
        <span className="flex gap-1.5">
          {summary.canRollback ? (
            <Button
              size="sm"
              className="term-btn"
              disabled={busy || rollback.isPending}
              onClick={() => rollback.mutate()}
            >
              <History strokeWidth={1.7} />
              Roll back to this
            </Button>
          ) : null}
          <Button
            size="sm"
            className="term-btn"
            disabled={!deployment?.log}
            onClick={() => void copy(deployment?.log ?? "", "Log copied")}
          >
            <Copy strokeWidth={1.7} />
            Copy
          </Button>
        </span>
      </div>
      {deployment ? (
        <DeployLog log={deployment.log} live={running} className="rounded-t-none" />
      ) : (
        <div className="term rounded-t-none" style={{ padding: "12px 16px" }}>
          <span className="t">Loading…</span>
        </div>
      )}
    </div>
  );
}
