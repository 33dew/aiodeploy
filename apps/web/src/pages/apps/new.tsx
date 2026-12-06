import {
  type AppSourceInput,
  type AppTemplate,
  appSourceSchema,
  type CreateAppInput,
  type CreateAppResponse,
  createAppSchema,
} from "@aiodeploy/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Box, Check, ChevronLeft, ChevronRight, Cpu, FolderUp, GitBranch } from "lucide-react";
import { useState } from "react";
import { DeployLog } from "@/components/apps/deploy-log";
import { EnvEditor, type EnvRow, fromEnvRows } from "@/components/apps/env-editor";
import { type UploadedZip, ZipDropzone } from "@/components/apps/zip-dropzone";
import { Button, buttonClass } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { TextField } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/api";
import {
  CPU_OPTIONS,
  DEFAULT_PORTS,
  endpointOf,
  formatCpuLimit,
  formatDuration,
  formatLimits,
  formatMemoryLimit,
  IMAGE_SOURCE_TEMPLATES,
  issuesToErrors,
  MEMORY_OPTIONS,
  nameFromImage,
  repoName,
  sourceLabel,
  TEMPLATE_ORDER,
  TEMPLATES,
} from "@/lib/apps";
import { errorMessage, fieldErrors } from "@/lib/form-errors";
import { deploymentQuery } from "@/lib/queries";
import { cn } from "@/lib/utils";

type Step = 1 | 2 | 3 | 4;
type SourceType = AppSourceInput["type"];

const STEPS: { step: Step; label: string }[] = [
  { step: 1, label: "Template" },
  { step: 2, label: "Source" },
  { step: 3, label: "Configure" },
  { step: 4, label: "Deploy" },
];

export function NewAppPage() {
  const queryClient = useQueryClient();
  const [step, setStep] = useState<Step>(1);
  const [template, setTemplate] = useState<AppTemplate>("docker-image");
  const [sourceType, setSourceType] = useState<SourceType>("image");
  const [image, setImage] = useState("");
  const [gitUrl, setGitUrl] = useState("");
  const [gitBranch, setGitBranch] = useState("main");
  const [gitToken, setGitToken] = useState("");
  const [rootDir, setRootDir] = useState("");
  const [zip, setZip] = useState<UploadedZip | null>(null);
  const [name, setName] = useState("");
  const [command, setCommand] = useState("");
  const [internalPort, setInternalPort] = useState("80");
  const [memoryMb, setMemoryMb] = useState<number | null>(512);
  const [cpus, setCpus] = useState<number | null>(0.5);
  const [autoRestart, setAutoRestart] = useState(true);
  const [env, setEnv] = useState<EnvRow[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const create = useMutation({
    mutationFn: (input: CreateAppInput) =>
      api<CreateAppResponse>("/apps", { method: "POST", body: input }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["apps"] });
      setStep(4);
    },
    onError: (error) => setErrors(fieldErrors(error)),
  });

  const created = create.data;
  const deployment = useQuery({
    ...deploymentQuery(created?.app.id ?? "", created?.deploymentId ?? ""),
    enabled: Boolean(created),
  });
  const current = deployment.data?.deployment;
  const finished = current?.status === "succeeded" || current?.status === "failed";

  const bot = template === "discord-bot";
  const isStatic = template === "static";
  const imageAllowed = IMAGE_SOURCE_TEMPLATES.includes(template);

  function sourceInput(): AppSourceInput {
    if (sourceType === "image") {
      return { type: "image", image: image.trim() };
    }
    if (sourceType === "git") {
      return {
        type: "git",
        url: gitUrl.trim(),
        branch: gitBranch.trim() || "main",
        rootDir,
        ...(gitToken.trim() ? { token: gitToken.trim() } : {}),
      };
    }
    return { type: "zip", uploadId: zip?.uploadId, rootDir };
  }

  function suggestedName(): string {
    if (sourceType === "image") return nameFromImage(image);
    if (sourceType === "git") return nameFromImage(repoName(gitUrl));
    return nameFromImage(zip?.name ?? "");
  }

  function input(): CreateAppInput {
    return {
      name: name.trim(),
      template,
      source: sourceInput(),
      command: isStatic ? null : command.trim() || null,
      internalPort: isStatic ? 80 : bot || !internalPort.trim() ? null : Number(internalPort),
      memoryMb,
      cpus,
      autoRestart,
      env: fromEnvRows(env.filter((row) => row.key.trim() || row.value)),
    };
  }

  function pickTemplate(next: AppTemplate) {
    setTemplate(next);
    setInternalPort(DEFAULT_PORTS[next]);
    if (IMAGE_SOURCE_TEMPLATES.includes(next)) {
      setSourceType(next === "docker-image" ? "image" : sourceType);
    } else if (sourceType === "image") {
      setSourceType("git");
    }
  }

  function next() {
    if (step === 1) {
      setStep(2);
      return;
    }
    if (step === 2) {
      const source = sourceInput();
      const parsed = appSourceSchema.safeParse(source);
      if (!parsed.success) {
        setErrors(
          issuesToErrors(
            parsed.error.issues.map((issue) => ({ ...issue, path: ["source", ...issue.path] })),
          ),
        );
        return;
      }
      if (source.type === "zip" && !source.uploadId) {
        setErrors({ "source.uploadId": "Upload a ZIP file first" });
        return;
      }
      setErrors({});
      if (!name) {
        setName(suggestedName());
      }
      setStep(3);
      return;
    }
    if (step === 3) {
      const body = input();
      const parsed = createAppSchema.safeParse(body);
      if (!parsed.success) {
        setErrors(issuesToErrors(parsed.error.issues));
        return;
      }
      setErrors({});
      create.mutate(body);
    }
  }

  function back() {
    if (step === 2 || step === 3) {
      setStep((step - 1) as Step);
    }
  }

  const formError = create.isError ? errorMessage(create.error) : undefined;

  return (
    <div className="mx-auto flex w-full max-w-[960px] flex-col gap-6">
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="h1">Deploy a new app</h1>
          {step < 4 ? (
            <Link to="/apps" className={buttonClass({ variant: "ghost", size: "sm" })}>
              Cancel
            </Link>
          ) : null}
        </div>
        <div className="flex flex-col gap-3">
          <div className="bar" style={{ height: 4 }}>
            <i style={{ width: `${(step / STEPS.length) * 100}%` }} />
          </div>
          <nav className="flex flex-wrap gap-6" aria-label="Steps">
            {STEPS.map((item) => {
              const done = item.step < step;
              return (
                <button
                  key={item.step}
                  type="button"
                  className={cn("stp", done && "done", item.step === step && "cur")}
                  aria-current={item.step === step ? "step" : undefined}
                  disabled={!done || step === 4}
                  onClick={() => setStep(item.step)}
                >
                  <i>{done ? <Check size={12} strokeWidth={2.6} /> : item.step}</i>
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>
      </div>

      {step === 1 ? (
        <section className="flex flex-col gap-3.5">
          <div className="flex flex-col gap-1">
            <h2 className="h2" style={{ fontSize: 16 }}>
              What are you deploying?
            </h2>
            <span className="muted">
              Pick a template — it sets sensible defaults you can change later.
            </span>
          </div>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-3">
            {TEMPLATE_ORDER.map((key) => {
              const view = TEMPLATES[key];
              const Icon = view.icon;
              const selected = key === template;
              return (
                <button
                  key={key}
                  type="button"
                  className="pick"
                  aria-pressed={selected}
                  disabled={!view.available}
                  onClick={() => pickTemplate(key)}
                >
                  <span className="flex items-center justify-between">
                    <span className={cn("tile", selected && "ac")}>
                      <Icon size={16} strokeWidth={1.7} aria-hidden="true" />
                    </span>
                    {view.available ? null : <span className="tag">Soon</span>}
                  </span>
                  <span className="font-semibold">{view.label}</span>
                  <span className="faint" style={{ fontSize: 12 }}>
                    {view.description}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      ) : null}

      {step === 2 ? (
        <section className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <h2 className="h2" style={{ fontSize: 16 }}>
              Where’s the code?
            </h2>
            <span className="muted">
              Template: <b className="font-semibold">{TEMPLATES[template].label}</b>
            </span>
          </div>
          <fieldset className="seg self-start" aria-label="Source">
            <button
              type="button"
              aria-pressed={sourceType === "git"}
              onClick={() => setSourceType("git")}
            >
              <GitBranch strokeWidth={1.7} />
              Git repository
            </button>
            <button
              type="button"
              aria-pressed={sourceType === "zip"}
              onClick={() => setSourceType("zip")}
            >
              <FolderUp strokeWidth={1.7} />
              Upload ZIP
            </button>
            <button
              type="button"
              aria-pressed={sourceType === "image"}
              disabled={!imageAllowed}
              title={imageAllowed ? undefined : "This template is built from source"}
              onClick={() => setSourceType("image")}
            >
              <Box strokeWidth={1.7} />
              Docker image
            </button>
          </fieldset>
          {sourceType === "git" ? (
            <div className="card card-b flex flex-col gap-3.5">
              <TextField
                label="Repository"
                mono
                autoFocus
                placeholder="https://github.com/you/my-app"
                value={gitUrl}
                onChange={(event) => setGitUrl(event.target.value)}
                error={errors["source.url"]}
              />
              <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3">
                <TextField
                  label="Branch"
                  mono
                  value={gitBranch}
                  onChange={(event) => setGitBranch(event.target.value)}
                  error={errors["source.branch"]}
                />
                <TextField
                  label="Root directory"
                  mono
                  placeholder="/"
                  value={rootDir}
                  onChange={(event) => setRootDir(event.target.value)}
                  error={errors["source.rootDir"]}
                  hint="For monorepos. Leave empty for the repo root."
                />
              </div>
              <TextField
                label="Access token"
                labelAside={
                  <span className="faint" style={{ fontSize: 12 }}>
                    optional
                  </span>
                }
                type="password"
                mono
                autoComplete="off"
                placeholder="Only for private repositories"
                value={gitToken}
                onChange={(event) => setGitToken(event.target.value)}
                error={errors["source.token"]}
                hint="A GitHub or GitLab token with read access. Stored encrypted."
              />
            </div>
          ) : null}
          {sourceType === "zip" ? (
            <div className="flex flex-col gap-3.5">
              <ZipDropzone value={zip} onChange={setZip} error={errors["source.uploadId"]} />
              <div className="max-w-[360px]">
                <TextField
                  label="Root directory"
                  mono
                  placeholder="/"
                  value={rootDir}
                  onChange={(event) => setRootDir(event.target.value)}
                  error={errors["source.rootDir"]}
                />
              </div>
            </div>
          ) : null}
          {sourceType === "image" ? (
            <div className="card card-b flex flex-col gap-3.5">
              <TextField
                label="Image"
                mono
                autoFocus
                placeholder={bot ? "ghcr.io/you/my-bot:latest" : "nginx:alpine"}
                value={image}
                onChange={(event) => setImage(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    next();
                  }
                }}
                error={errors["source.image"]}
                hint="Public images from Docker Hub, GHCR or any registry."
              />
            </div>
          ) : null}
          {sourceType !== "image" ? (
            <span className="faint" style={{ fontSize: 12.5 }}>
              We use your Dockerfile if there is one. Otherwise we detect Node.js, Python or a
              static site and build the image for you.
            </span>
          ) : null}
        </section>
      ) : null}

      {step === 3 ? (
        <section className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <h2 className="h2" style={{ fontSize: 16 }}>
              Configure
            </h2>
            <span className="muted">
              Source{" "}
              <span className="mono">
                {sourceType === "zip"
                  ? zip?.name
                  : sourceType === "git"
                    ? `${repoName(gitUrl)}@${gitBranch}`
                    : image}
              </span>
            </span>
          </div>
          {formError ? <Callout tone="err">{formError}</Callout> : null}
          <div className="card card-b flex flex-col gap-4">
            <TextField
              label="Name"
              mono
              value={name}
              onChange={(event) => setName(event.target.value)}
              error={errors.name}
              hint="Lowercase letters, digits and dashes. Used for the container name."
            />
            <div className="field">
              <span className="flabel">Run mode</span>
              <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-2.5">
                <button type="button" className="pick" aria-pressed="true">
                  <span className="flex items-center justify-between">
                    <span className="flex items-center gap-2 font-semibold">
                      <Box size={16} strokeWidth={1.7} aria-hidden="true" />
                      Docker
                    </span>
                    <span className="tag">Recommended</span>
                  </span>
                  <span className="faint" style={{ fontSize: 12 }}>
                    Isolated container with its own dependencies, easy to clean up.
                  </span>
                </button>
                <button type="button" className="pick" disabled>
                  <span className="flex items-center justify-between">
                    <span className="flex items-center gap-2 font-semibold">
                      <Cpu size={16} strokeWidth={1.7} aria-hidden="true" />
                      Native
                    </span>
                    <span className="tag">Soon</span>
                  </span>
                  <span className="faint" style={{ fontSize: 12 }}>
                    Runs directly on the server under systemd as its own user.
                  </span>
                </button>
              </div>
            </div>
            {isStatic ? (
              <span className="muted">
                Static sites are served by Caddy inside the container on port 80. No start command
                needed.
              </span>
            ) : (
              <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3">
                <TextField
                  label="Start command"
                  mono
                  placeholder={sourceType === "image" ? "Image default" : "Detected automatically"}
                  value={command}
                  onChange={(event) => setCommand(event.target.value)}
                  error={errors.command}
                />
                {bot ? (
                  <div className="field">
                    <span className="flabel">Port</span>
                    <span className="copy mono">
                      <span className="v faint">No public port</span>
                    </span>
                  </div>
                ) : (
                  <TextField
                    label="Internal port"
                    mono
                    inputMode="numeric"
                    placeholder="None"
                    value={internalPort}
                    onChange={(event) => setInternalPort(event.target.value.replace(/\D/g, ""))}
                    error={errors.internalPort}
                    hint="We map it to a free host port automatically."
                  />
                )}
              </div>
            )}
            <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3">
              <LimitSelect
                label="Memory limit"
                options={MEMORY_OPTIONS}
                value={memoryMb}
                onChange={setMemoryMb}
                format={formatMemoryLimit}
                error={errors.memoryMb}
              />
              <LimitSelect
                label="CPU limit"
                options={CPU_OPTIONS}
                value={cpus}
                onChange={setCpus}
                format={formatCpuLimit}
                error={errors.cpus}
              />
            </div>
            <div className="tog">
              <span className="flex flex-col gap-0.5">
                <span className="font-medium">Restart on failure</span>
                <span className="faint" style={{ fontSize: 12 }}>
                  Docker restarts the container up to 5 times if it crashes.
                </span>
              </span>
              <Switch checked={autoRestart} onChange={setAutoRestart} label="Restart on failure" />
            </div>
            <EnvEditor value={env} onChange={setEnv} errors={errors} />
          </div>
        </section>
      ) : null}

      {step === 4 && created ? (
        <section className="flex flex-col gap-4">
          <DeployResult
            name={created.app.name}
            status={current?.status}
            duration={
              current?.finishedAt ? formatDuration(current.finishedAt - current.createdAt) : null
            }
            endpoint={created.app.hostPort ? endpointOf(created.app) : null}
          />
          <div className="card card-b">
            <dl className="kv m-0">
              <dt>Template</dt>
              <dd>{TEMPLATES[created.app.template].label}</dd>
              <dt>Source</dt>
              <dd className="mono wrap-any" style={{ fontSize: 12 }}>
                {sourceLabel(created.app.source)}
              </dd>
              <dt>Mode</dt>
              <dd>Docker</dd>
              <dt>Port</dt>
              <dd className="mono" style={{ fontSize: 12 }}>
                {created.app.internalPort
                  ? `${endpointOf(created.app)} → ${created.app.internalPort}`
                  : "No public port"}
              </dd>
              <dt>Limits</dt>
              <dd className="mono" style={{ fontSize: 12 }}>
                {formatLimits(created.app)}
              </dd>
            </dl>
          </div>
          <DeployLog log={current?.log ?? ""} live={!finished} />
        </section>
      ) : null}

      <div className="flex justify-between border-t pt-4">
        <Button onClick={back} disabled={step === 1 || step === 4 || create.isPending}>
          <ChevronLeft strokeWidth={1.7} />
          Back
        </Button>
        {step < 4 ? (
          <Button variant="pri" onClick={next} disabled={create.isPending}>
            {step === 3 ? (create.isPending ? "Deploying…" : "Deploy") : "Continue"}
            <ChevronRight strokeWidth={1.7} />
          </Button>
        ) : created ? (
          <Link
            to="/apps/$appId"
            params={{ appId: created.app.id }}
            className={buttonClass({ variant: "pri" })}
          >
            Go to app
          </Link>
        ) : null}
      </div>
    </div>
  );
}

function LimitSelect({
  label,
  options,
  value,
  onChange,
  format,
  error,
}: {
  label: string;
  options: (number | null)[];
  value: number | null;
  onChange: (value: number | null) => void;
  format: (value: number | null) => string;
  error?: string;
}) {
  return (
    <label className="field">
      <span className="flabel">{label}</span>
      <select
        className="input mono"
        value={value ?? ""}
        aria-invalid={error ? true : undefined}
        onChange={(event) => onChange(event.target.value ? Number(event.target.value) : null)}
      >
        {options.map((option) => (
          <option key={option ?? "none"} value={option ?? ""}>
            {format(option)}
          </option>
        ))}
      </select>
      {error ? <span className="field-error">{error}</span> : null}
    </label>
  );
}

function DeployResult({
  name,
  status,
  duration,
  endpoint,
}: {
  name: string;
  status: string | undefined;
  duration: string | null;
  endpoint: string | null;
}) {
  if (status === "succeeded") {
    return (
      <div className="callout items-center gap-3.5 border-transparent bg-okbg p-4">
        <span className="tile size-10 border-0 bg-ok text-bg">
          <Check size={20} strokeWidth={2.4} aria-hidden="true" />
        </span>
        <span className="flex flex-1 flex-col gap-0.5">
          <span className="font-semibold" style={{ fontSize: 15 }}>
            {name} is live
          </span>
          <span className="muted">
            First deploy finished{duration ? ` in ${duration}` : ""}
            {endpoint ? (
              <>
                {" "}
                · listening on <span className="mono">{endpoint}</span>
              </>
            ) : null}
          </span>
        </span>
      </div>
    );
  }
  if (status === "failed") {
    return (
      <Callout tone="err">
        The first deploy of <span className="mono">{name}</span> failed. Check the log below, fix
        the settings and redeploy from the app page.
      </Callout>
    );
  }
  return (
    <div className="callout items-center gap-3 p-4">
      <span className="spin" style={{ width: 14, height: 14 }} />
      <span>
        Deploying <span className="mono">{name}</span>… fetching the source, building the image and
        starting the container.
      </span>
    </div>
  );
}
