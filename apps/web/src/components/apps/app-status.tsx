import type { AppStatus } from "@aiodeploy/shared";
import { statusView } from "@/lib/apps";
import { Badge } from "../ui/badge";

export function AppStatusBadge({ status, large }: { status: AppStatus; large?: boolean }) {
  const view = statusView(status);
  return (
    <Badge tone={view.tone} indicator={view.indicator} large={large}>
      {view.label}
    </Badge>
  );
}
