import { type ActionResponse, type EnvVar, parseDotEnv, replaceEnvSchema } from "@aiodeploy/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Copy, Eye, EyeOff, Plus, Trash2, Upload } from "lucide-react";
import { useMemo, useState } from "react";
import { useCurrentApp } from "@/components/apps/app-context";
import { type EnvRow, fromEnvRows, toEnvRows } from "@/components/apps/env-editor";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { issuesToErrors, isUp } from "@/lib/apps";
import { errorMessage, fieldErrors } from "@/lib/form-errors";
import { appEnvQuery } from "@/lib/queries";
import { useCopy } from "@/lib/use-copy";

function serialize(env: EnvVar[]): string {
  return JSON.stringify(env);
}

function cleanRows(rows: EnvRow[]): EnvVar[] {
  return fromEnvRows(rows.filter((row) => row.key.trim() || row.value));
}

export function AppEnvironmentPage() {
  const app = useCurrentApp();
  const queryClient = useQueryClient();
  const toast = useToast();
  const copy = useCopy();
  const query = useQuery(appEnvQuery(app.id));
  const baseline = useMemo(() => (query.data ? toEnvRows(query.data.env) : null), [query.data]);
  const [draft, setDraft] = useState<EnvRow[] | null>(null);
  const [revealAll, setRevealAll] = useState(false);
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const [importOpen, setImportOpen] = useState(false);
  const [pasted, setPasted] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});

  const rows = draft ?? baseline ?? [];
  const dirty =
    draft !== null &&
    baseline !== null &&
    serialize(cleanRows(draft)) !== serialize(fromEnvRows(baseline));
  const willRedeploy = isUp(app.status);

  const save = useMutation({
    mutationFn: (env: EnvVar[]) =>
      api<ActionResponse>(`/apps/${app.id}/env`, { method: "PUT", body: { env } }),
    onSuccess: (result) => {
      setDraft(null);
      setErrors({});
      void queryClient.invalidateQueries({ queryKey: ["apps"] });
      toast.show({
        tone: "ok",
        title: "Environment saved",
        description: result.deploymentId
          ? `${app.name} is redeploying with the new values.`
          : undefined,
      });
    },
    onError: (error) => setErrors(fieldErrors(error)),
  });

  function change(next: EnvRow[]) {
    setDraft(next);
  }

  function update(id: string, patch: Partial<EnvRow>) {
    change(rows.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  }

  function addRow() {
    const [row] = toEnvRows([{ key: "", value: "" }]);
    if (row) {
      change([...rows, row]);
      setRevealed((current) => new Set(current).add(row.id));
    }
  }

  function importPasted() {
    const parsed = parseDotEnv(pasted).filter((item) => item.key !== "PORT");
    change([
      ...rows.filter((row) => !parsed.some((item) => item.key === row.key)),
      ...toEnvRows(parsed),
    ]);
    setPasted("");
    setImportOpen(false);
  }

  function submit() {
    const env = cleanRows(rows);
    const parsed = replaceEnvSchema.safeParse({ env });
    if (!parsed.success) {
      setErrors(issuesToErrors(parsed.error.issues));
      return;
    }
    save.mutate(env);
  }

  function toggleReveal(id: string) {
    setRevealed((current) => {
      const next = new Set(current);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  let position = -1;
  const visibleRows = rows.map((row) => {
    if (row.key.trim() || row.value) {
      position += 1;
      return { row, error: errors[`env.${position}.key`] ?? errors[`env.${position}.value`] };
    }
    return { row, error: undefined };
  });
  const formError = save.isError ? errorMessage(save.error) : undefined;

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-col gap-0.5">
          <h2 className="h2">Environment variables</h2>
          <span className="faint" style={{ fontSize: 12.5 }}>
            Encrypted at rest. Saving recreates the container with the new values.
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setRevealAll((value) => !value)}>
            {revealAll ? <EyeOff strokeWidth={1.7} /> : <Eye strokeWidth={1.7} />}
            {revealAll ? "Hide values" : "Reveal values"}
          </Button>
          <Button onClick={() => setImportOpen((value) => !value)}>
            <Upload strokeWidth={1.7} />
            Import .env
          </Button>
          <Button variant="pri" onClick={addRow}>
            <Plus strokeWidth={2} />
            Add variable
          </Button>
        </div>
      </div>

      {importOpen ? (
        <section className="card card-b flex flex-col gap-2.5">
          <label className="field">
            <span className="flabel">Paste the contents of a .env file</span>
            <textarea
              className="input mono"
              rows={6}
              placeholder={'KEY=value\nOTHER_KEY="quoted value"'}
              value={pasted}
              onChange={(event) => setPasted(event.target.value)}
            />
            <span className="hint">Existing keys are overwritten. PORT is ignored.</span>
          </label>
          <div className="flex gap-2">
            <Button variant="pri" size="sm" disabled={!pasted.trim()} onClick={importPasted}>
              Import variables
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setImportOpen(false)}>
              Cancel
            </Button>
          </div>
        </section>
      ) : null}

      {formError ? <Callout tone="err">{formError}</Callout> : null}
      {query.isError ? <Callout tone="err">Could not load variables.</Callout> : null}

      <section className="card overflow-x-auto">
        <table className="tbl" style={{ minWidth: 640 }}>
          <thead>
            <tr>
              <th style={{ width: "32%" }}>Key</th>
              <th>Value</th>
              <th style={{ width: 120 }}>Source</th>
              <th style={{ width: 110 }} />
            </tr>
          </thead>
          <tbody>
            {app.internalPort ? (
              <tr>
                <td>
                  <span className="mono font-medium" style={{ fontSize: 12.5 }}>
                    PORT
                  </span>
                </td>
                <td>
                  <span className="mono muted" style={{ fontSize: 12.5 }}>
                    {app.internalPort}
                  </span>
                </td>
                <td>
                  <span className="tag">aiodeploy</span>
                </td>
                <td />
              </tr>
            ) : null}
            {app.databases.flatMap((database) =>
              database.envKeys.map((key) => {
                const overridden = rows.some((row) => row.key.trim() === key);
                return (
                  <tr key={`${database.id}-${key}`}>
                    <td>
                      <span
                        className="mono font-medium"
                        style={{
                          fontSize: 12.5,
                          textDecoration: overridden ? "line-through" : undefined,
                        }}
                      >
                        {key}
                      </span>
                    </td>
                    <td>
                      <span className="muted" style={{ fontSize: 12.5 }}>
                        {overridden ? (
                          "Overridden by your variable below"
                        ) : (
                          <>
                            Set from{" "}
                            <Link
                              to="/databases/$databaseId"
                              params={{ databaseId: database.id }}
                              className="mono"
                            >
                              {database.name}
                            </Link>{" "}
                            on deploy
                          </>
                        )}
                      </span>
                    </td>
                    <td>
                      <span className="tag mono">{database.name}</span>
                    </td>
                    <td />
                  </tr>
                );
              }),
            )}
            {visibleRows.map(({ row, error }) => {
              const shown = revealAll || revealed.has(row.id);
              return (
                <tr key={row.id}>
                  <td>
                    <input
                      className="input mono"
                      value={row.key}
                      placeholder="KEY"
                      aria-label="Key"
                      aria-invalid={error ? true : undefined}
                      title={error}
                      onChange={(event) => update(row.id, { key: event.target.value })}
                    />
                  </td>
                  <td>
                    <input
                      className="input mono"
                      type={shown ? "text" : "password"}
                      autoComplete="off"
                      value={row.value}
                      placeholder="value"
                      aria-label={`Value of ${row.key || "new variable"}`}
                      onChange={(event) => update(row.id, { value: event.target.value })}
                    />
                  </td>
                  <td>
                    <span className="faint" style={{ fontSize: 12 }}>
                      manual
                    </span>
                  </td>
                  <td className="text-right whitespace-nowrap">
                    <Button
                      variant="ghost"
                      size="sm"
                      icon
                      aria-label={`${shown ? "Hide" : "Reveal"} ${row.key}`}
                      onClick={() => toggleReveal(row.id)}
                      disabled={revealAll}
                    >
                      {shown ? <EyeOff strokeWidth={1.7} /> : <Eye strokeWidth={1.7} />}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      icon
                      aria-label={`Copy ${row.key}`}
                      onClick={() => void copy(row.value, `${row.key} copied`)}
                    >
                      <Copy strokeWidth={1.7} />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      icon
                      aria-label={`Delete ${row.key}`}
                      onClick={() => change(rows.filter((item) => item.id !== row.id))}
                    >
                      <Trash2 strokeWidth={1.7} />
                    </Button>
                  </td>
                </tr>
              );
            })}
            {query.data && rows.length === 0 && !app.internalPort && app.databases.length === 0 ? (
              <tr>
                <td colSpan={4} className="faint text-center">
                  No variables yet.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </section>

      {Object.values(errors)[0] ? (
        <span className="field-error">{Object.values(errors)[0]}</span>
      ) : null}

      {dirty ? (
        <div className="sticky bottom-4 flex flex-wrap items-center justify-between gap-2.5 rounded-[10px] border border-bd2 bg-s1 px-3.5 py-3 max-lg:bottom-24">
          <span className="flex items-center gap-2.5">
            <span className="dot" style={{ color: "var(--warn)" }} />
            Unsaved changes.
            <span className="faint max-sm:hidden">
              {willRedeploy
                ? `${app.name} will be redeployed to pick them up.`
                : "They apply the next time the app starts."}
            </span>
          </span>
          <span className="flex gap-2">
            <Button
              onClick={() => {
                setDraft(null);
                setErrors({});
              }}
              disabled={save.isPending}
            >
              Discard
            </Button>
            <Button
              variant="pri"
              onClick={submit}
              disabled={save.isPending || app.status === "deploying"}
            >
              {save.isPending ? "Saving…" : willRedeploy ? "Save & redeploy" : "Save"}
            </Button>
          </span>
        </div>
      ) : null}
    </>
  );
}
