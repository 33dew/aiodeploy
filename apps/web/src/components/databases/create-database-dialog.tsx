import {
  createDatabaseSchema,
  DATABASE_VERSIONS,
  type DatabaseEngine,
  type DatabaseResponse,
} from "@aiodeploy/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { Dialog } from "@/components/ui/dialog";
import { TextField } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { formatMemoryLimit, issuesToErrors } from "@/lib/apps";
import { defaultVersion, ENGINE_ORDER, ENGINE_VIEWS } from "@/lib/databases";
import { errorMessage, fieldErrors } from "@/lib/form-errors";
import { DatabaseTile } from "./database-tile";

const MEMORY_OPTIONS: (number | null)[] = [null, 128, 256, 512, 1024, 2048];

function suggestName(engine: DatabaseEngine, taken: string[]): string {
  const base = engine === "postgres" ? "postgres" : engine;
  if (!taken.includes(base)) {
    return base;
  }
  for (let index = 2; ; index++) {
    const candidate = `${base}-${index}`;
    if (!taken.includes(candidate)) {
      return candidate;
    }
  }
}

export function CreateDatabaseDialog({
  initialEngine,
  takenNames,
  onClose,
}: {
  initialEngine: DatabaseEngine;
  takenNames: string[];
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const [engine, setEngine] = useState<DatabaseEngine>(initialEngine);
  const [version, setVersion] = useState(defaultVersion(initialEngine));
  const [name, setName] = useState(suggestName(initialEngine, takenNames));
  const [nameTouched, setNameTouched] = useState(false);
  const [memoryMb, setMemoryMb] = useState<number | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const create = useMutation({
    mutationFn: (body: unknown) => api<DatabaseResponse>("/databases", { method: "POST", body }),
    onSuccess: ({ database }) => {
      void queryClient.invalidateQueries({ queryKey: ["databases"] });
      toast.show({
        tone: "ok",
        title: `${database.name} is being created`,
        description: "The image is pulled and the database starts in a moment.",
      });
      onClose();
      void navigate({ to: "/databases/$databaseId", params: { databaseId: database.id } });
    },
    onError: (error) => setErrors(fieldErrors(error)),
  });

  function pickEngine(next: DatabaseEngine) {
    setEngine(next);
    setVersion(defaultVersion(next));
    if (!nameTouched) {
      setName(suggestName(next, takenNames));
    }
  }

  function submit() {
    const parsed = createDatabaseSchema.safeParse({ name, engine, version, memoryMb });
    if (!parsed.success) {
      setErrors(issuesToErrors(parsed.error.issues));
      return;
    }
    setErrors({});
    create.mutate(parsed.data);
  }

  const view = ENGINE_VIEWS[engine];

  return (
    <Dialog
      title="New database"
      description="Credentials are generated for you. It listens on 127.0.0.1 only."
      submitLabel={`Create ${view.label}`}
      busy={create.isPending}
      error={errorMessage(create.error)}
      onSubmit={submit}
      onClose={onClose}
    >
      <fieldset className="m-0 grid grid-cols-2 gap-2 border-0 p-0" aria-label="Engine">
        {ENGINE_ORDER.map((item) => (
          <button
            key={item}
            type="button"
            className="eng"
            style={{ padding: 10, gap: 10 }}
            aria-pressed={engine === item}
            onClick={() => pickEngine(item)}
          >
            <DatabaseTile engine={item} size={30} />
            <span className="font-medium">{ENGINE_VIEWS[item].label}</span>
          </button>
        ))}
      </fieldset>
      <TextField
        label="Name"
        mono
        autoComplete="off"
        spellCheck={false}
        value={name}
        error={errors.name}
        hint="Lowercase letters, digits and dashes. Also used as the user and database name."
        onChange={(event) => {
          setName(event.target.value);
          setNameTouched(true);
        }}
      />
      <div className="grid grid-cols-2 gap-3">
        <label className="field">
          <span className="flabel">Version</span>
          <select
            className="input"
            value={version}
            onChange={(event) => setVersion(event.target.value)}
          >
            {DATABASE_VERSIONS[engine].map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
          {errors.version ? <span className="field-error">{errors.version}</span> : null}
        </label>
        <label className="field">
          <span className="flabel">Memory limit</span>
          <select
            className="input mono"
            value={memoryMb ?? ""}
            onChange={(event) =>
              setMemoryMb(event.target.value ? Number(event.target.value) : null)
            }
          >
            {MEMORY_OPTIONS.map((option) => (
              <option key={option ?? "none"} value={option ?? ""}>
                {formatMemoryLimit(option)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <span className="faint" style={{ fontSize: 12 }}>
        {view.label} uses about {view.idleMemoryMb} MB of RAM when idle.
      </span>
    </Dialog>
  );
}
