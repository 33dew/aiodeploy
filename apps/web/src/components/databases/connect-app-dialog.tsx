import type { DatabaseDetail, DatabaseResponse } from "@aiodeploy/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { Dialog } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/form-errors";
import { appsQuery } from "@/lib/queries";

export function ConnectAppDialog({
  database,
  onClose,
}: {
  database: DatabaseDetail;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const apps = useQuery(appsQuery);
  const linked = new Set(database.apps.map((app) => app.id));
  const candidates = (apps.data?.apps ?? []).filter((app) => !linked.has(app.id));
  const [appId, setAppId] = useState("");
  const selected = appId || candidates[0]?.id || "";

  const connect = useMutation({
    mutationFn: () =>
      api<DatabaseResponse>(`/databases/${database.id}/links`, {
        method: "POST",
        body: { appId: selected },
      }),
    onSuccess: () => {
      const app = candidates.find((item) => item.id === selected);
      void queryClient.invalidateQueries({ queryKey: ["databases"] });
      void queryClient.invalidateQueries({ queryKey: ["apps"] });
      toast.show({
        tone: "ok",
        title: `Connected to ${app?.name ?? "app"}`,
        description:
          app?.desiredState === "running"
            ? "The app is being redeployed with the new variables."
            : "The variables are used the next time the app starts.",
      });
      onClose();
    },
  });

  return (
    <Dialog
      title={`Connect ${database.name} to an app`}
      description={
        <>
          The app gets <span className="mono">{database.envKeys.join(", ")}</span> and is
          redeployed. Variables you set yourself in the app keep priority.
        </>
      }
      submitLabel="Connect"
      busy={connect.isPending}
      disabled={!selected}
      error={errorMessage(connect.error)}
      onSubmit={() => connect.mutate()}
      onClose={onClose}
    >
      {apps.data && candidates.length === 0 ? (
        <span className="muted">
          {apps.data.apps.length === 0 ? (
            <>
              No apps yet. <Link to="/apps/new">Deploy one first.</Link>
            </>
          ) : (
            "Every app is already connected to this database."
          )}
        </span>
      ) : (
        <label className="field">
          <span className="flabel">App</span>
          <select
            className="input mono"
            value={selected}
            disabled={!apps.data}
            onChange={(event) => setAppId(event.target.value)}
          >
            {candidates.map((app) => (
              <option key={app.id} value={app.id}>
                {app.name}
              </option>
            ))}
          </select>
        </label>
      )}
    </Dialog>
  );
}
