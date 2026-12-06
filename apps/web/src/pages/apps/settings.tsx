import { type ActionResponse, type UpdateAppInput, updateAppSchema } from "@aiodeploy/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Square, Trash2 } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { useCurrentApp } from "@/components/apps/app-context";
import { SourceSettings } from "@/components/apps/source-settings";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { TextField } from "@/components/ui/field";
import { SettingsRow } from "@/components/ui/settings-row";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import {
  CPU_OPTIONS,
  formatCpuLimit,
  formatMemoryLimit,
  issuesToErrors,
  isUp,
  MEMORY_OPTIONS,
} from "@/lib/apps";
import { errorMessage, fieldErrors } from "@/lib/form-errors";
import { useAppAction } from "@/lib/use-app-action";

type Form = {
  command: string;
  internalPort: string;
  memoryMb: number | null;
  cpus: number | null;
  autoRestart: boolean;
};

function withCurrent(options: (number | null)[], value: number | null): (number | null)[] {
  return options.includes(value)
    ? options
    : [...options, value].sort((a, b) => (a ?? 0) - (b ?? 0));
}

export function AppSettingsPage() {
  const app = useCurrentApp();
  const queryClient = useQueryClient();
  const toast = useToast();
  const action = useAppAction();
  const initial: Form = {
    command: app.command ?? "",
    internalPort: app.internalPort ? String(app.internalPort) : "",
    memoryMb: app.memoryMb,
    cpus: app.cpus,
    autoRestart: app.autoRestart,
  };
  const [form, setForm] = useState<Form>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirmOpen, setConfirmOpen] = useState(false);
  const bot = app.template === "discord-bot";

  const changes: UpdateAppInput = {};
  if ((form.command.trim() || null) !== app.command) changes.command = form.command.trim() || null;
  const port = form.internalPort.trim() ? Number(form.internalPort) : null;
  if (port !== app.internalPort) changes.internalPort = port;
  if (form.memoryMb !== app.memoryMb) changes.memoryMb = form.memoryMb;
  if (form.cpus !== app.cpus) changes.cpus = form.cpus;
  if (form.autoRestart !== app.autoRestart) changes.autoRestart = form.autoRestart;
  const dirty = Object.keys(changes).length > 0;

  const save = useMutation({
    mutationFn: (input: UpdateAppInput) =>
      api<ActionResponse>(`/apps/${app.id}`, { method: "PATCH", body: input }),
    onSuccess: (result) => {
      setErrors({});
      void queryClient.invalidateQueries({ queryKey: ["apps"] });
      toast.show({
        tone: "ok",
        title: "Settings saved",
        description: result.deploymentId ? `${app.name} is redeploying.` : undefined,
      });
    },
    onError: (error) => setErrors(fieldErrors(error)),
  });

  function patch(next: Partial<Form>) {
    setForm((current) => ({ ...current, ...next }));
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = updateAppSchema.safeParse(changes);
    if (!parsed.success) {
      setErrors(issuesToErrors(parsed.error.issues));
      return;
    }
    save.mutate(parsed.data);
  }

  const formError = save.isError ? errorMessage(save.error) : undefined;

  return (
    <div className="flex flex-col">
      <SettingsRow
        title="Source"
        description="Where the code comes from. Saving starts a new deployment."
      >
        <SourceSettings key={JSON.stringify(app.source)} app={app} />
      </SettingsRow>
      <form onSubmit={submit} className="flex flex-col">
        <SettingsRow title="Start" description="How the container is started.">
          {app.template === "static" ? (
            <span className="muted">
              Static sites are served by Caddy. No start command needed.
            </span>
          ) : (
            <TextField
              label="Start command"
              mono
              placeholder={app.source.type === "image" ? "Image default" : "Detected automatically"}
              value={form.command}
              onChange={(event) => patch({ command: event.target.value })}
              error={errors.command}
              hint="Overrides the image CMD. Quotes work like in a shell."
            />
          )}
        </SettingsRow>

        <SettingsRow
          title="Networking"
          description="The host port is picked automatically and bound to 127.0.0.1."
        >
          {bot ? (
            <span className="muted">Discord bots run without a port.</span>
          ) : app.template === "static" ? (
            <span className="muted">
              Served on port 80 inside the container, mapped to 127.0.0.1:{app.hostPort}.
            </span>
          ) : (
            <TextField
              label="Internal port"
              mono
              inputMode="numeric"
              placeholder="None"
              value={form.internalPort}
              onChange={(event) => patch({ internalPort: event.target.value.replace(/\D/g, "") })}
              error={errors.internalPort}
              hint={
                app.hostPort
                  ? `Currently mapped to 127.0.0.1:${app.hostPort}. Exposed to the app as PORT.`
                  : "Leave empty if the app does not listen on a port."
              }
            />
          )}
        </SettingsRow>

        <SettingsRow title="Resources" description="Hard limits enforced by Docker.">
          <div className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-3">
            <label className="field">
              <span className="flabel">Memory limit</span>
              <select
                className="input mono"
                value={form.memoryMb ?? ""}
                onChange={(event) =>
                  patch({ memoryMb: event.target.value ? Number(event.target.value) : null })
                }
              >
                {withCurrent(MEMORY_OPTIONS, app.memoryMb).map((option) => (
                  <option key={option ?? "none"} value={option ?? ""}>
                    {formatMemoryLimit(option)}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="flabel">CPU limit</span>
              <select
                className="input mono"
                value={form.cpus ?? ""}
                onChange={(event) =>
                  patch({ cpus: event.target.value ? Number(event.target.value) : null })
                }
              >
                {withCurrent(CPU_OPTIONS, app.cpus).map((option) => (
                  <option key={option ?? "none"} value={option ?? ""}>
                    {formatCpuLimit(option)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="tog">
            <span className="flex flex-col gap-0.5">
              <span className="font-medium">Restart on failure</span>
              <span className="faint" style={{ fontSize: 12 }}>
                Docker restarts the container up to 5 times if it crashes.
              </span>
            </span>
            <Switch
              checked={form.autoRestart}
              onChange={(autoRestart) => patch({ autoRestart })}
              label="Restart on failure"
            />
          </div>
        </SettingsRow>

        <div className="flex flex-wrap items-center justify-end gap-2.5 py-4">
          {formError ? (
            <Callout tone="err" className="mr-auto">
              {formError}
            </Callout>
          ) : null}
          {dirty ? (
            <span className="faint" style={{ fontSize: 12.5 }}>
              Saving redeploys {app.name}.
            </span>
          ) : null}
          <Button
            onClick={() => {
              setForm(initial);
              setErrors({});
            }}
            disabled={!dirty || save.isPending}
          >
            Reset
          </Button>
          <Button
            type="submit"
            variant="pri"
            disabled={!dirty || save.isPending || app.status === "deploying"}
          >
            {save.isPending ? "Saving…" : "Save & redeploy"}
          </Button>
        </div>
      </form>

      <section
        className="card mt-2"
        style={{ borderColor: "color-mix(in srgb, var(--err) 40%, var(--bd))" }}
      >
        <div className="card-h">
          <h2 className="h2" style={{ color: "var(--err)" }}>
            Danger zone
          </h2>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3.5">
          <span className="flex flex-col gap-0.5">
            <span className="font-medium">Stop app</span>
            <span className="faint" style={{ fontSize: 12.5 }}>
              Stops the container. It stays stopped until you start it again.
            </span>
          </span>
          <Button
            disabled={!isUp(app.status) || action.isPending}
            onClick={() => action.mutate({ id: app.id, name: app.name, action: "stop" })}
          >
            <Square strokeWidth={1.7} />
            Stop
          </Button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
          <span className="flex flex-col gap-0.5">
            <span className="font-medium">Delete app</span>
            <span className="faint" style={{ fontSize: 12.5 }}>
              Removes the container, environment variables and deploy history. Frees the port.
            </span>
          </span>
          <Button variant="danger" onClick={() => setConfirmOpen(true)}>
            <Trash2 strokeWidth={1.7} />
            Delete
          </Button>
        </div>
      </section>

      {confirmOpen ? <DeleteDialog onClose={() => setConfirmOpen(false)} /> : null}
    </div>
  );
}

function DeleteDialog({ onClose }: { onClose: () => void }) {
  const app = useCurrentApp();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const [typed, setTyped] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const remove = useMutation({
    mutationFn: () => api<void>(`/apps/${app.id}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: ["apps", app.id] });
      void queryClient.invalidateQueries({ queryKey: ["apps"] });
      toast.show({ tone: "ok", title: `${app.name} deleted` });
      void navigate({ to: "/apps" });
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (typed === app.name) {
      remove.mutate();
    }
  }

  return (
    <div className="overlay">
      <button
        type="button"
        tabIndex={-1}
        aria-label="Close dialog"
        className="absolute inset-0 cursor-default"
        onClick={onClose}
      />
      <form
        className="modal relative flex max-w-[440px] flex-col gap-4 p-5"
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-app-title"
        onSubmit={submit}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            onClose();
          }
        }}
      >
        <div className="flex flex-col gap-1.5">
          <h2 id="delete-app-title" className="h2">
            Delete {app.name}?
          </h2>
          <span className="muted">
            The container, its environment variables and deploy history will be removed. This cannot
            be undone.
          </span>
        </div>
        <TextField
          ref={inputRef}
          label={
            <>
              Type <span className="mono">{app.name}</span> to confirm
            </>
          }
          mono
          autoComplete="off"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
        />
        {remove.isError ? (
          <Callout tone="err">{errorMessage(remove.error) ?? "Could not delete the app."}</Callout>
        ) : null}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose} disabled={remove.isPending}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="danger-solid"
            disabled={typed !== app.name || remove.isPending}
          >
            {remove.isPending ? "Deleting…" : "Delete app"}
          </Button>
        </div>
      </form>
    </div>
  );
}
