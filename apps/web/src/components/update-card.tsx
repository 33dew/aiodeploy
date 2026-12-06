import type { UpdateInfo, UpdateResponse } from "@aiodeploy/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  ArrowUpCircle,
  ChevronRight,
  Copy,
  ExternalLink,
  RefreshCw,
} from "lucide-react";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/form-errors";
import { formatRelative } from "@/lib/format";
import { updateQuery } from "@/lib/queries";
import { useCopy } from "@/lib/use-copy";
import { useIsManager } from "./current-user";
import { Badge } from "./ui/badge";
import { Button, buttonClass } from "./ui/button";
import { Callout } from "./ui/callout";

const UPDATE_COMMAND = "sudo aio update";

function useUpdate() {
  const manager = useIsManager();
  return useQuery({ ...updateQuery, enabled: manager });
}

export function UpdateNotice() {
  const update = useUpdate().data?.update;
  if (!update?.available || !update.latest) {
    return null;
  }
  return (
    <Link to="/server" className="update-note">
      <ArrowUpCircle size={16} strokeWidth={1.7} aria-hidden="true" />
      <span className="flex min-w-0 flex-1 flex-col gap-px">
        <span className="font-medium" style={{ fontSize: 12.5 }}>
          Update available
        </span>
        <span className="mono trunc" style={{ fontSize: 11 }}>
          v{update.current} → v{update.latest}
        </span>
      </span>
      <ChevronRight size={14} strokeWidth={1.7} aria-hidden="true" />
    </Link>
  );
}

export function UpdateCard() {
  const query = useUpdate();
  const queryClient = useQueryClient();
  const copy = useCopy();
  const check = useMutation({
    mutationFn: () => api<UpdateResponse>("/server/update/check", { method: "POST" }),
    onSuccess: (data) => queryClient.setQueryData(updateQuery.queryKey, data),
  });
  const update = query.data?.update;

  if (!update) {
    return (
      <section className="card card-b">
        <span className="skel" style={{ height: 64 }} />
      </section>
    );
  }

  return (
    <section className={update.available ? "card card-b update-card" : "card card-b"}>
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="h2">aiodeploy</h2>
          {update.available ? (
            <Badge tone="ac">Update available</Badge>
          ) : update.latest ? (
            <Badge tone="run">Up to date</Badge>
          ) : null}
        </div>
        {update.available && update.latest ? (
          <Available
            update={update}
            latest={update.latest}
            onCopy={() => void copy(UPDATE_COMMAND, "Command copied")}
          />
        ) : (
          <span className="mono" style={{ fontSize: 13 }}>
            v{update.current}
          </span>
        )}
        <Status update={update} />
        {check.error ? <Callout tone="err">{errorMessage(check.error)}</Callout> : null}
        {update.enabled ? (
          <div>
            <Button
              size="sm"
              variant="ghost"
              disabled={check.isPending}
              onClick={() => check.mutate()}
            >
              <RefreshCw
                strokeWidth={1.7}
                className={check.isPending ? "animate-spin" : undefined}
              />
              {check.isPending ? "Checking…" : "Check now"}
            </Button>
          </div>
        ) : null}
      </div>
    </section>
  );
}

function Available({
  update,
  latest,
  onCopy,
}: {
  update: UpdateInfo;
  latest: string;
  onCopy: () => void;
}) {
  return (
    <>
      <div className="flex items-center gap-2.5">
        <span className="mono">v{update.current}</span>
        <ArrowRight size={14} strokeWidth={1.7} className="faint" aria-hidden="true" />
        <span className="mono" style={{ fontWeight: 600 }}>
          v{latest}
        </span>
      </div>
      {update.notes.length > 0 ? (
        <ul
          className="muted m-0 flex list-disc flex-col gap-1 pl-[18px]"
          style={{ fontSize: 12.5 }}
        >
          {update.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      ) : null}
      <div className="copy mono" style={{ fontSize: 12 }}>
        <span className="v">{UPDATE_COMMAND}</span>
        <Button size="sm" variant="pri" onClick={onCopy}>
          <Copy strokeWidth={1.7} />
          Copy
        </Button>
      </div>
      <span className="hint">
        Run it on the server. Apps keep running; the panel is offline for about 20 seconds.
      </span>
      {update.url ? (
        <a
          href={update.url}
          target="_blank"
          rel="noreferrer"
          className={buttonClass({ size: "sm", variant: "ghost", className: "self-start" })}
        >
          <ExternalLink strokeWidth={1.7} />
          Changelog
        </a>
      ) : null}
    </>
  );
}

function Status({ update }: { update: UpdateInfo }) {
  if (!update.enabled) {
    return (
      <span className="faint" style={{ fontSize: 12 }}>
        Automatic update checks are off. Run <span className="mono">aio update --check</span> on the
        server.
      </span>
    );
  }
  if (update.error) {
    return (
      <span className="faint" style={{ fontSize: 12 }}>
        Could not check for updates: {update.error}
      </span>
    );
  }
  return (
    <span className="faint" style={{ fontSize: 12 }}>
      {update.checkedAt ? `Checked ${formatRelative(update.checkedAt)}` : "Not checked yet"}
    </span>
  );
}
