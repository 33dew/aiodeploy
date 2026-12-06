import type { AppSummary } from "@aiodeploy/shared";
import { Link } from "@tanstack/react-router";
import { Play, RotateCw, Square, Terminal } from "lucide-react";
import { isUp } from "@/lib/apps";
import { useAppAction } from "@/lib/use-app-action";
import { Button, buttonClass } from "../ui/button";

export function AppQuickActions({ app, toggle = true }: { app: AppSummary; toggle?: boolean }) {
  const action = useAppAction();
  const busy = app.status === "deploying" || action.isPending;
  const up = isUp(app.status);
  return (
    <span className="inline-flex items-center gap-0.5 whitespace-nowrap">
      <Link
        to="/apps/$appId/console"
        params={{ appId: app.id }}
        className={buttonClass({ variant: "ghost", size: "sm", icon: true })}
        aria-label={`Open console for ${app.name}`}
        title="Console"
      >
        <Terminal strokeWidth={1.7} />
      </Link>
      <Button
        variant="ghost"
        size="sm"
        icon
        aria-label={`Restart ${app.name}`}
        title="Restart"
        disabled={busy}
        onClick={() => action.mutate({ id: app.id, name: app.name, action: "restart" })}
      >
        <RotateCw strokeWidth={1.7} />
      </Button>
      {toggle ? (
        <Button
          variant="ghost"
          size="sm"
          icon
          aria-label={`${up ? "Stop" : "Start"} ${app.name}`}
          title={up ? "Stop" : "Start"}
          disabled={busy}
          onClick={() =>
            action.mutate({ id: app.id, name: app.name, action: up ? "stop" : "start" })
          }
        >
          {up ? <Square strokeWidth={1.7} /> : <Play strokeWidth={1.7} />}
        </Button>
      ) : null}
    </span>
  );
}
