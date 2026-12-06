import { type EnvVar, parseDotEnv } from "@aiodeploy/shared";
import { X } from "lucide-react";
import { useState } from "react";
import { Button } from "../ui/button";

export type EnvRow = EnvVar & { id: string };

let rowCounter = 0;

export function toEnvRows(env: EnvVar[]): EnvRow[] {
  return env.map((item) => {
    rowCounter += 1;
    return { ...item, id: `env-${rowCounter}` };
  });
}

export function fromEnvRows(rows: EnvRow[]): EnvVar[] {
  return rows.map(({ key, value }) => ({ key: key.trim(), value }));
}

export function EnvEditor({
  value,
  onChange,
  errors = {},
}: {
  value: EnvRow[];
  onChange: (value: EnvRow[]) => void;
  errors?: Record<string, string>;
}) {
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasted, setPasted] = useState("");
  const [draft, setDraft] = useState<EnvVar>({ key: "", value: "" });

  function update(index: number, patch: Partial<EnvRow>) {
    onChange(value.map((item, position) => (position === index ? { ...item, ...patch } : item)));
  }

  function commitDraft(next: EnvVar) {
    if (next.key.trim()) {
      onChange([...value, ...toEnvRows([{ key: next.key.trim(), value: next.value }])]);
      setDraft({ key: "", value: "" });
    } else {
      setDraft(next);
    }
  }

  function importPasted() {
    const parsed = parseDotEnv(pasted);
    const merged = [
      ...value.filter((item) => !parsed.some((entry) => entry.key === item.key)),
      ...toEnvRows(parsed),
    ];
    onChange(merged);
    setPasted("");
    setPasteOpen(false);
  }

  return (
    <div className="field">
      <div className="flex items-center justify-between gap-2">
        <span className="flabel">Environment variables</span>
        <Button variant="ghost" size="sm" onClick={() => setPasteOpen((open) => !open)}>
          Paste .env
        </Button>
      </div>
      {pasteOpen ? (
        <div className="flex flex-col gap-2">
          <textarea
            className="input mono"
            rows={5}
            placeholder={'KEY=value\nOTHER_KEY="quoted value"'}
            aria-label="Paste .env contents"
            value={pasted}
            onChange={(event) => setPasted(event.target.value)}
          />
          <div className="flex gap-2">
            <Button size="sm" variant="pri" onClick={importPasted} disabled={!pasted.trim()}>
              Import variables
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setPasteOpen(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : null}
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)_32px] gap-2">
        {value.map((item, index) => {
          const keyError = errors[`env.${index}.key`];
          const valueError = errors[`env.${index}.value`];
          return (
            <div key={item.id} className="contents">
              <input
                className="input mono"
                value={item.key}
                aria-label={`Key ${index + 1}`}
                aria-invalid={keyError ? true : undefined}
                title={keyError}
                onChange={(event) => update(index, { key: event.target.value })}
              />
              <input
                className="input mono"
                value={item.value}
                aria-label={`Value ${index + 1}`}
                aria-invalid={valueError ? true : undefined}
                title={valueError}
                onChange={(event) => update(index, { value: event.target.value })}
              />
              <Button
                variant="ghost"
                icon
                aria-label={`Remove ${item.key || `variable ${index + 1}`}`}
                onClick={() => onChange(value.filter((_, position) => position !== index))}
              >
                <X strokeWidth={1.7} />
              </Button>
            </div>
          );
        })}
        <input
          className="input mono"
          placeholder="KEY"
          aria-label="New key"
          value={draft.key}
          onChange={(event) => setDraft({ ...draft, key: event.target.value })}
          onBlur={() => commitDraft(draft)}
        />
        <input
          className="input mono"
          placeholder="value"
          aria-label="New value"
          value={draft.value}
          onChange={(event) => setDraft({ ...draft, value: event.target.value })}
          onBlur={() => commitDraft(draft)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              commitDraft(draft);
            }
          }}
        />
        <span />
      </div>
      {Object.entries(errors).some(([key]) => key.startsWith("env.")) ? (
        <span className="field-error">
          {Object.entries(errors).find(([key]) => key.startsWith("env."))?.[1]}
        </span>
      ) : null}
    </div>
  );
}
