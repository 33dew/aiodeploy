import { randomBytes } from "node:crypto";
import { access, mkdir, readdir, realpath, rename, rm } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import {
  APP_PERMISSIONS,
  type AppDetail,
  type AppSource,
  type AppSourceView,
  type AppStatus,
  type AppSummary,
  type CreateAppInput,
  type Deployment,
  type DeploymentCommit,
  type DeploymentSummary,
  type DeploymentTrigger,
  type DockerStatus,
  type EnvVar,
  IMAGE_TEMPLATES,
  type UpdateAppInput,
} from "@aiodeploy/shared";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import type { Db } from "../db/index.ts";
import {
  type App,
  appEnv,
  apps,
  type DeploymentRow,
  deployments,
  domains,
  users,
} from "../db/schema.ts";
import { DockerApiError } from "../docker/client.ts";
import { AppError } from "../lib/errors.ts";
import type { SecretBox } from "../lib/secret-box.ts";
import { createTarStream, TarLimitError } from "../lib/tar.ts";
import { extractZip, ZipError } from "../lib/zip.ts";
import type { ContainerState, RuntimeDriver } from "../runtime/types.ts";
import { planBuild } from "./build-plan.ts";
import { linkedDatabases, linkedEnv } from "./database-env.ts";
import { gitFetcher, type SourceFetcher } from "./git.ts";
import { allocatePort, type PortProbe, probePort } from "./ports.ts";
import type { UsageCollector } from "./usage-collector.ts";
import type { Workspace } from "./workspace.ts";

const LOG_FLUSH_MS = 400;
const MAX_LOG_CHARS = 512 * 1024;
const BUILD_TIMEOUT_MS = 30 * 60 * 1000;
const MAX_CONTEXT_BYTES = 1024 ** 3;
const MAX_SOURCE_BYTES = 2 * 1024 ** 3;
const KEEP_IMAGES = 3;
const STATIC_PORT = 80;

export type AppServiceDeps = {
  db: Db;
  driver: RuntimeDriver;
  secrets: SecretBox;
  usage: UsageCollector;
  workspace: Workspace;
  fetcher?: SourceFetcher;
  probe?: PortProbe;
};

type DeployOptions = {
  reuseCurrent?: boolean;
  rollbackOf?: DeploymentRow;
  zipFile?: string;
};

function isUnavailable(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  return code === "ECONNREFUSED" || code === "ENOENT" || code === "EACCES";
}

function toAppError(error: unknown): AppError {
  if (error instanceof AppError) {
    return error;
  }
  if (isUnavailable(error)) {
    return new AppError(503, "docker_unavailable", "Docker is not reachable on this server");
  }
  if (error instanceof DockerApiError) {
    return new AppError(502, "docker_error", error.message);
  }
  if (error instanceof ZipError || error instanceof TarLimitError) {
    return new AppError(400, "invalid_source", error.message);
  }
  return new AppError(
    500,
    "runtime_error",
    error instanceof Error ? error.message : "Runtime error",
  );
}

async function withRuntime<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    throw toAppError(error);
  }
}

function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const minutes = String(Math.floor(total / 60)).padStart(2, "0");
  const seconds = String(total % 60).padStart(2, "0");
  return `${minutes}:${seconds}`;
}

export function computeStatus(
  app: App,
  state: ContainerState | null | undefined,
  deploying: boolean,
  dockerAvailable: boolean,
): AppStatus {
  if (deploying) {
    return "deploying";
  }
  if (!dockerAvailable) {
    return "unknown";
  }
  if (!state) {
    return app.desiredState === "running" ? "missing" : "stopped";
  }
  if (state.restarting) {
    return "restarting";
  }
  if (state.running) {
    return "running";
  }
  if (app.desiredState === "running" && state.exitCode !== 0) {
    return "crashed";
  }
  return "stopped";
}

function exists(path: string): Promise<boolean> {
  return access(path).then(
    () => true,
    () => false,
  );
}

function commitOf(row: DeploymentRow): DeploymentCommit | null {
  return row.commitSha
    ? { sha: row.commitSha, message: row.commitMessage ?? "", author: row.commitAuthor ?? "" }
    : null;
}

function repoLabel(url: string): string {
  return url.replace(/^https:\/\/[^/]+\//, "").replace(/\.git$/, "");
}

export function sourceLabel(app: App): string {
  if (app.sourceType === "image") {
    return app.image;
  }
  if (app.sourceType === "git") {
    return `${repoLabel(app.gitUrl ?? "")}@${app.gitBranch ?? "main"}`;
  }
  return "ZIP upload";
}

function sourceView(app: App): AppSourceView {
  if (app.sourceType === "git") {
    return {
      type: "git",
      url: app.gitUrl ?? "",
      branch: app.gitBranch ?? "main",
      rootDir: app.rootDir,
      hasToken: Boolean(app.gitToken),
    };
  }
  if (app.sourceType === "zip") {
    return { type: "zip", rootDir: app.rootDir, uploadedAt: app.sourceUpdatedAt };
  }
  return { type: "image", image: app.image };
}

function assertSourceAllowed(template: App["template"], source: AppSource) {
  if (source.type === "image" && !(IMAGE_TEMPLATES as readonly string[]).includes(template)) {
    throw new AppError(400, "invalid_source", "This template is built from Git or a ZIP upload");
  }
}

export function createAppService({
  db,
  driver,
  secrets,
  usage,
  workspace,
  fetcher = gitFetcher,
  probe = probePort,
}: AppServiceDeps) {
  const inFlight = new Map<string, { deploymentId: string; promise: Promise<void> }>();

  function findApp(id: string): App {
    const app = db.select().from(apps).where(eq(apps.id, id)).get();
    if (!app) {
      throw new AppError(404, "app_not_found", "App not found");
    }
    return app;
  }

  function assertIdle(app: App) {
    if (inFlight.has(app.id)) {
      throw new AppError(409, "deploy_in_progress", "A deployment is already running for this app");
    }
  }

  function readEnv(appId: string): EnvVar[] {
    return db
      .select()
      .from(appEnv)
      .where(eq(appEnv.appId, appId))
      .orderBy(asc(appEnv.position), asc(appEnv.key))
      .all()
      .map((row) => ({ key: row.key, value: secrets.decrypt(row.value) }));
  }

  function writeEnv(appId: string, env: EnvVar[]) {
    db.transaction((tx) => {
      tx.delete(appEnv).where(eq(appEnv.appId, appId)).run();
      if (env.length > 0) {
        tx.insert(appEnv)
          .values(
            env.map((item, position) => ({
              appId,
              key: item.key,
              value: secrets.encrypt(item.value),
              position,
            })),
          )
          .run();
      }
    });
  }

  function liveDeployment(appId: string): DeploymentRow | undefined {
    return db
      .select()
      .from(deployments)
      .where(and(eq(deployments.appId, appId), eq(deployments.status, "succeeded")))
      .orderBy(desc(deployments.createdAt))
      .limit(1)
      .get();
  }

  function deploymentSummaries(
    rows: (DeploymentRow & { username: string | null })[],
    liveId: string | undefined,
  ) {
    return rows.map(
      (row): DeploymentSummary => ({
        id: row.id,
        status: row.status,
        trigger: row.trigger,
        image: row.image,
        commit: commitOf(row),
        rollbackOf: row.rollbackOf,
        canRollback: row.status === "succeeded" && row.imageRef !== null && row.id !== liveId,
        triggeredBy: row.username,
        createdAt: row.createdAt,
        finishedAt: row.finishedAt,
      }),
    );
  }

  function selectDeployments() {
    return db
      .select({
        id: deployments.id,
        appId: deployments.appId,
        status: deployments.status,
        trigger: deployments.trigger,
        image: deployments.image,
        imageRef: deployments.imageRef,
        commitSha: deployments.commitSha,
        commitMessage: deployments.commitMessage,
        commitAuthor: deployments.commitAuthor,
        rollbackOf: deployments.rollbackOf,
        log: deployments.log,
        triggeredBy: deployments.triggeredBy,
        createdAt: deployments.createdAt,
        finishedAt: deployments.finishedAt,
        username: users.username,
      })
      .from(deployments)
      .leftJoin(users, eq(deployments.triggeredBy, users.id));
  }

  function latestDeployment(appId: string): DeploymentSummary | null {
    const row = selectDeployments()
      .where(eq(deployments.appId, appId))
      .orderBy(desc(deployments.createdAt))
      .limit(1)
      .get();
    return row ? (deploymentSummaries([row], liveDeployment(appId)?.id)[0] ?? null) : null;
  }

  function summarize(
    app: App,
    state: ContainerState | null | undefined,
    docker: DockerStatus,
  ): AppSummary {
    const status = computeStatus(app, state, inFlight.has(app.id), docker.available);
    return {
      id: app.id,
      name: app.name,
      template: app.template,
      runtime: app.runtime,
      source: sourceView(app),
      image: app.sourceType === "image" ? app.image : null,
      command: app.command,
      internalPort: app.internalPort,
      hostPort: app.hostPort,
      domains: db
        .select({ hostname: domains.hostname })
        .from(domains)
        .where(eq(domains.appId, app.id))
        .orderBy(asc(domains.createdAt))
        .all()
        .map((row) => row.hostname),
      memoryMb: app.memoryMb,
      cpus: app.cpus,
      autoRestart: app.autoRestart,
      desiredState: app.desiredState,
      status,
      exitCode: state?.exitCode ?? null,
      startedAt: state?.startedAt ?? null,
      stoppedAt: state?.stoppedAt ?? null,
      restartCount: state?.restartCount ?? 0,
      createdAt: app.createdAt,
      updatedAt: app.updatedAt,
      lastDeployment: latestDeployment(app.id),
      usage: status === "running" ? usage.get(app.id) : null,
    };
  }

  async function stateOf(app: App, docker: DockerStatus): Promise<ContainerState | null> {
    if (!docker.available) {
      return null;
    }
    try {
      return await driver.inspect(app);
    } catch {
      return null;
    }
  }

  async function summary(app: App): Promise<AppSummary> {
    const docker = await driver.status();
    return summarize(app, await stateOf(app, docker), docker);
  }

  async function contextDirFor(app: App): Promise<string> {
    const sourceDir = workspace.sourceDir(app.id);
    const contextDir = resolve(sourceDir, app.rootDir || ".");
    const rel = relative(sourceDir, contextDir);
    if (rel.startsWith("..") || resolve(sourceDir, rel) !== contextDir) {
      throw new AppError(400, "invalid_root_dir", "Root directory must be inside the source");
    }
    if (!(await exists(contextDir))) {
      throw new AppError(
        400,
        "invalid_root_dir",
        `Folder "${app.rootDir}" does not exist in the source`,
      );
    }
    const realSource = await realpath(sourceDir);
    const realContext = await realpath(contextDir);
    if (realContext !== realSource && !realContext.startsWith(`${realSource}/`)) {
      throw new AppError(400, "invalid_root_dir", "Root directory must be inside the source");
    }
    return realContext;
  }

  async function replaceSourceWithZip(app: App, zipFile: string, log: (line: string) => void) {
    const sourceDir = workspace.sourceDir(app.id);
    const incoming = `${sourceDir}.incoming-${randomBytes(4).toString("hex")}`;
    log("Extracting ZIP upload");
    try {
      await mkdir(incoming, { recursive: true });
      const result = await extractZip(zipFile, incoming, {
        stripSingleRoot: true,
        maxBytes: MAX_SOURCE_BYTES,
      });
      await rm(sourceDir, { recursive: true, force: true });
      await rename(incoming, sourceDir);
      log(`  ${result.files} files, ${(result.bytes / 1024 / 1024).toFixed(1)} MB`);
    } finally {
      await rm(incoming, { recursive: true, force: true });
      await rm(zipFile, { force: true });
    }
  }

  async function buildFromSource(
    app: App,
    deploymentId: string,
    options: DeployOptions,
    log: (line: string) => void,
    signal: AbortSignal,
  ): Promise<{ imageRef: string; label: string; commit: DeploymentCommit | null }> {
    let commit: DeploymentCommit | null = null;
    const sourceDir = workspace.sourceDir(app.id);
    if (app.sourceType === "git") {
      commit = await fetcher.fetchGit(
        {
          url: app.gitUrl ?? "",
          branch: app.gitBranch ?? "main",
          token: app.gitToken ? secrets.decrypt(app.gitToken) : null,
        },
        sourceDir,
        log,
      );
    } else if (options.zipFile) {
      await replaceSourceWithZip(app, options.zipFile, log);
    }
    const files = await readdir(sourceDir).catch(() => [] as string[]);
    if (files.length === 0) {
      throw new AppError(400, "empty_source", "The source folder is empty. Upload a ZIP first.");
    }
    const contextDir = await contextDirFor(app);
    const plan = await planBuild(contextDir, app.template, Boolean(app.command));
    log(`Detected ${plan.description}`);
    const tag = `aiodeploy/${app.name}:${deploymentId.slice(0, 8)}`;
    log(`Building image ${tag}`);
    const imageRef = await driver.buildImage({
      app,
      context: createTarStream({
        root: contextDir,
        ignore: plan.ignore,
        extraFiles: plan.extraFiles,
        maxBytes: MAX_CONTEXT_BYTES,
      }),
      tag,
      dockerfile: plan.dockerfile,
      log,
      signal,
    });
    log(`Built ${imageRef.replace(/^sha256:/, "").slice(0, 12)}`);
    return { imageRef, label: tag, commit };
  }

  async function resolveImage(
    app: App,
    deploymentId: string,
    options: DeployOptions,
    log: (line: string) => void,
    signal: AbortSignal,
  ): Promise<{ imageRef: string; label: string; commit: DeploymentCommit | null }> {
    if (options.rollbackOf) {
      const source = options.rollbackOf;
      if (!source.imageRef || !(await driver.imageExists(source.imageRef))) {
        throw new AppError(410, "image_gone", "The image of that deployment no longer exists");
      }
      log(`Rolling back to ${source.image}`);
      return { imageRef: source.imageRef, label: source.image, commit: commitOf(source) };
    }
    if (options.reuseCurrent) {
      const live = liveDeployment(app.id);
      if (live?.imageRef && (await driver.imageExists(live.imageRef))) {
        log(`Using current image ${live.image}`);
        return { imageRef: live.imageRef, label: live.image, commit: commitOf(live) };
      }
    }
    if (app.sourceType === "image") {
      const imageRef = await driver.pullImage(app.image, log);
      return { imageRef, label: app.image, commit: null };
    }
    return buildFromSource(app, deploymentId, options, log, signal);
  }

  async function pruneImages(appId: string, log: (line: string) => void) {
    const rows = db
      .select()
      .from(deployments)
      .where(and(eq(deployments.appId, appId), eq(deployments.status, "succeeded")))
      .orderBy(desc(deployments.createdAt))
      .all();
    const keep = new Set<string>();
    for (const row of rows) {
      if (row.imageRef && keep.size < KEEP_IMAGES) {
        keep.add(row.imageRef);
      }
    }
    for (const row of rows) {
      if (!row.imageRef || keep.has(row.imageRef)) {
        continue;
      }
      const ref = row.image.startsWith("aiodeploy/") ? row.image : row.imageRef;
      const removed = await driver.removeImage(ref).catch(() => false);
      if (removed) {
        db.update(deployments)
          .set({ imageRef: null })
          .where(and(eq(deployments.appId, appId), eq(deployments.imageRef, row.imageRef)))
          .run();
        log(`Removed old image ${row.image}`);
      }
    }
  }

  function startDeployment(
    app: App,
    trigger: DeploymentTrigger,
    userId: string | null,
    options: DeployOptions = {},
  ): string {
    assertIdle(app);
    const deployment = db
      .insert(deployments)
      .values({
        appId: app.id,
        trigger,
        image: options.rollbackOf?.image ?? sourceLabel(app),
        triggeredBy: userId,
        status: "running",
        rollbackOf: options.rollbackOf?.id ?? null,
      })
      .returning()
      .get();
    const started = Date.now();
    const lines: string[] = [];
    let size = 0;
    let dirty = false;
    let truncated = false;

    const flush = () => {
      if (!dirty) {
        return;
      }
      dirty = false;
      db.update(deployments)
        .set({ log: lines.join("\n") })
        .where(eq(deployments.id, deployment.id))
        .run();
    };
    const timer = setInterval(flush, LOG_FLUSH_MS);
    timer.unref();

    const log = (text: string) => {
      if (truncated) {
        return;
      }
      const line = `${formatElapsed(Date.now() - started)} ${text}`;
      size += line.length + 1;
      if (size > MAX_LOG_CHARS) {
        truncated = true;
        lines.push(`${formatElapsed(Date.now() - started)} … log truncated`);
      } else {
        lines.push(line);
      }
      dirty = true;
    };

    const promise = (async () => {
      let status: "succeeded" | "failed" = "succeeded";
      const signal = AbortSignal.timeout(BUILD_TIMEOUT_MS);
      try {
        const current = findApp(app.id);
        const resolved = await resolveImage(current, deployment.id, options, log, signal);
        db.update(deployments)
          .set({
            image: resolved.label,
            imageRef: resolved.imageRef,
            commitSha: resolved.commit?.sha ?? null,
            commitMessage: resolved.commit?.message ?? null,
            commitAuthor: resolved.commit?.author ?? null,
          })
          .where(eq(deployments.id, deployment.id))
          .run();
        const env = {
          ...linkedEnv(db, secrets, app.id),
          ...Object.fromEntries(readEnv(app.id).map((item) => [item.key, item.value])),
        };
        await workspace.ensureApp(app.id, current.sourceType !== "image");
        await driver.deploy({
          app: findApp(app.id),
          imageRef: resolved.imageRef,
          env,
          dataDir: workspace.dataDir(app.id),
          log,
        });
        log("✓ Deploy complete");
      } catch (error) {
        status = "failed";
        log(`✕ ${signal.aborted ? "Deploy timed out" : toAppError(error).message}`);
      } finally {
        clearInterval(timer);
        db.update(deployments)
          .set({ status, finishedAt: Date.now() })
          .where(eq(deployments.id, deployment.id))
          .run();
        if (status === "succeeded") {
          await pruneImages(app.id, log).catch(() => undefined);
        }
        dirty = true;
        flush();
        inFlight.delete(app.id);
      }
    })();

    inFlight.set(app.id, { deploymentId: deployment.id, promise });
    return deployment.id;
  }

  async function takeUpload(appId: string, uploadId: string): Promise<string> {
    const uploadPath = workspace.uploadPath(uploadId);
    if (!(await exists(uploadPath))) {
      throw new AppError(
        400,
        "upload_not_found",
        "The uploaded file has expired. Upload it again.",
      );
    }
    await mkdir(workspace.appDir(appId), { recursive: true });
    const target = join(workspace.appDir(appId), `.incoming-${uploadId}.zip`);
    await rename(uploadPath, target);
    return target;
  }

  function sourceColumns(source: AppSource, existing?: App): Partial<App> {
    if (source.type === "image") {
      return {
        sourceType: "image",
        image: source.image,
        gitUrl: null,
        gitBranch: null,
        gitToken: null,
        rootDir: "",
      };
    }
    if (source.type === "git") {
      let gitToken = existing?.sourceType === "git" ? existing.gitToken : null;
      if (source.token !== undefined) {
        gitToken = source.token ? secrets.encrypt(source.token) : null;
      }
      return {
        sourceType: "git",
        image: "",
        gitUrl: source.url,
        gitBranch: source.branch,
        gitToken,
        rootDir: source.rootDir,
      };
    }
    return {
      sourceType: "zip",
      image: "",
      gitUrl: null,
      gitBranch: null,
      gitToken: null,
      rootDir: source.rootDir,
      ...(source.uploadId ? { sourceUpdatedAt: Date.now() } : {}),
    };
  }

  return {
    async dockerStatus(): Promise<DockerStatus> {
      return driver.status();
    },

    async list(): Promise<{ apps: AppSummary[]; docker: DockerStatus }> {
      const docker = await driver.status();
      const rows = db.select().from(apps).orderBy(asc(apps.name)).all();
      let states = new Map<string, ContainerState>();
      if (docker.available && rows.length > 0) {
        try {
          states = await driver.inspectAll(rows);
        } catch {
          states = new Map();
        }
      }
      return { apps: rows.map((app) => summarize(app, states.get(app.id), docker)), docker };
    },

    async get(id: string): Promise<AppDetail> {
      const app = findApp(id);
      const base = await summary(app);
      return {
        ...base,
        history: usage.history(app.id),
        containerName: driver.containerName(app),
        databases: linkedDatabases(db, app.id),
        permissions: [...APP_PERMISSIONS],
      };
    },

    async create(input: CreateAppInput & { env: EnvVar[]; source: AppSource }, userId: string) {
      if (db.select({ id: apps.id }).from(apps).where(eq(apps.name, input.name)).get()) {
        throw new AppError(409, "name_taken", "An app with this name already exists");
      }
      assertSourceAllowed(input.template, input.source);
      const isStatic = input.template === "static";
      const internalPort = isStatic ? STATIC_PORT : input.internalPort;
      const hostPort = internalPort ? await allocatePort(db, probe) : null;
      const app = db
        .insert(apps)
        .values({
          name: input.name,
          template: input.template,
          runtime: "docker",
          ...(sourceColumns(input.source) as Pick<App, "sourceType" | "image"> & Partial<App>),
          command: isStatic ? null : input.command || null,
          internalPort,
          hostPort,
          memoryMb: input.memoryMb,
          cpus: input.cpus,
          autoRestart: input.autoRestart,
          desiredState: "running",
          createdBy: userId,
        })
        .returning()
        .get();
      writeEnv(app.id, input.env);
      try {
        await workspace.ensureApp(app.id, input.source.type !== "image");
        const zipFile =
          input.source.type === "zip" && input.source.uploadId
            ? await takeUpload(app.id, input.source.uploadId)
            : undefined;
        const deploymentId = startDeployment(app, "create", userId, { zipFile });
        return { app: await summary(app), deploymentId };
      } catch (error) {
        db.delete(apps).where(eq(apps.id, app.id)).run();
        await workspace.removeApp(app.id);
        throw error;
      }
    },

    async updateSource(id: string, source: AppSource, userId: string) {
      const app = findApp(id);
      assertIdle(app);
      assertSourceAllowed(app.template, source);
      if (source.type === "zip" && !source.uploadId && app.sourceType !== "zip") {
        throw new AppError(400, "upload_required", "Upload a ZIP file to switch to ZIP source");
      }
      const zipFile =
        source.type === "zip" && source.uploadId
          ? await takeUpload(id, source.uploadId)
          : undefined;
      db.update(apps)
        .set({ ...sourceColumns(source, app), desiredState: "running", updatedAt: Date.now() })
        .where(eq(apps.id, id))
        .run();
      const updated = findApp(id);
      await workspace.ensureApp(id, updated.sourceType !== "image");
      if (updated.sourceType === "image" && app.sourceType !== "image") {
        await rm(workspace.sourceDir(id), { recursive: true, force: true });
      }
      const deploymentId = startDeployment(updated, "source", userId, { zipFile });
      return { app: await summary(updated), deploymentId };
    },

    async rollback(id: string, deploymentId: string, userId: string) {
      const app = findApp(id);
      assertIdle(app);
      const target = db
        .select()
        .from(deployments)
        .where(and(eq(deployments.appId, id), eq(deployments.id, deploymentId)))
        .get();
      if (!target) {
        throw new AppError(404, "deployment_not_found", "Deployment not found");
      }
      if (target.status !== "succeeded" || !target.imageRef) {
        throw new AppError(400, "cannot_rollback", "This deployment cannot be rolled back to");
      }
      if (app.desiredState !== "running") {
        db.update(apps)
          .set({ desiredState: "running", updatedAt: Date.now() })
          .where(eq(apps.id, id))
          .run();
      }
      const newId = startDeployment(findApp(id), "rollback", userId, { rollbackOf: target });
      return { app: await summary(findApp(id)), deploymentId: newId };
    },

    async update(id: string, input: UpdateAppInput, userId: string) {
      const app = findApp(id);
      assertIdle(app);
      const changes: Partial<App> = { ...input, updatedAt: Date.now() };
      if (app.template === "static") {
        delete changes.internalPort;
        delete changes.command;
      }
      if (changes.command !== undefined) {
        changes.command = changes.command || null;
      }
      if (changes.internalPort !== undefined) {
        if (changes.internalPort && !app.hostPort) {
          changes.hostPort = await allocatePort(db, probe);
        } else if (!changes.internalPort) {
          changes.hostPort = null;
        }
      }
      db.update(apps).set(changes).where(eq(apps.id, id)).run();
      const updated = findApp(id);
      const deploymentId = startDeployment(updated, "settings", userId, { reuseCurrent: true });
      return { app: await summary(updated), deploymentId };
    },

    async redeploy(id: string, userId: string | null, trigger: DeploymentTrigger = "redeploy") {
      const app = findApp(id);
      if (app.desiredState !== "running") {
        db.update(apps)
          .set({ desiredState: "running", updatedAt: Date.now() })
          .where(eq(apps.id, id))
          .run();
      }
      const deploymentId = startDeployment(findApp(id), trigger, userId);
      return { app: await summary(findApp(id)), deploymentId };
    },

    async start(id: string, userId: string | null) {
      const app = findApp(id);
      assertIdle(app);
      db.update(apps)
        .set({ desiredState: "running", updatedAt: Date.now() })
        .where(eq(apps.id, id))
        .run();
      const current = findApp(id);
      const state = await withRuntime(() => driver.inspect(current));
      if (!state) {
        const deploymentId = startDeployment(current, "redeploy", userId, { reuseCurrent: true });
        return { app: await summary(current), deploymentId };
      }
      if (!state.running) {
        await withRuntime(() => driver.start(current));
      }
      return { app: await summary(current) };
    },

    async stop(id: string) {
      const app = findApp(id);
      assertIdle(app);
      db.update(apps)
        .set({ desiredState: "stopped", updatedAt: Date.now() })
        .where(eq(apps.id, id))
        .run();
      const current = findApp(id);
      await withRuntime(() => driver.stop(current));
      usage.forget(id);
      return { app: await summary(current) };
    },

    async restart(id: string, userId: string | null) {
      const app = findApp(id);
      assertIdle(app);
      db.update(apps)
        .set({ desiredState: "running", updatedAt: Date.now() })
        .where(eq(apps.id, id))
        .run();
      const current = findApp(id);
      const state = await withRuntime(() => driver.inspect(current));
      if (!state) {
        const deploymentId = startDeployment(current, "redeploy", userId, { reuseCurrent: true });
        return { app: await summary(current), deploymentId };
      }
      await withRuntime(() => driver.restart(current));
      return { app: await summary(current) };
    },

    async remove(id: string): Promise<App> {
      const app = findApp(id);
      assertIdle(app);
      await withRuntime(() => driver.remove(app));
      await withRuntime(() => driver.removeAppImages(app));
      db.delete(apps).where(eq(apps.id, id)).run();
      await workspace.removeApp(id);
      usage.forget(id);
      return app;
    },

    getEnv(id: string): EnvVar[] {
      findApp(id);
      return readEnv(id);
    },

    async replaceEnv(id: string, env: EnvVar[], userId: string) {
      const app = findApp(id);
      assertIdle(app);
      writeEnv(id, env);
      db.update(apps).set({ updatedAt: Date.now() }).where(eq(apps.id, id)).run();
      if (app.desiredState !== "running") {
        return { app: await summary(findApp(id)) };
      }
      const deploymentId = startDeployment(findApp(id), "settings", userId, {
        reuseCurrent: true,
      });
      return { app: await summary(findApp(id)), deploymentId };
    },

    applyLinkedEnv(id: string, userId: string | null): string | null {
      const app = findApp(id);
      if (app.desiredState !== "running") {
        return null;
      }
      const pending = inFlight.get(id);
      if (pending) {
        pending.promise
          .then(() => {
            if (!inFlight.has(id) && findApp(id).desiredState === "running") {
              startDeployment(findApp(id), "settings", userId, { reuseCurrent: true });
            }
          })
          .catch(() => undefined);
        return null;
      }
      return startDeployment(app, "settings", userId, { reuseCurrent: true });
    },

    deployments(id: string, limit = 50): DeploymentSummary[] {
      findApp(id);
      return deploymentSummaries(
        selectDeployments()
          .where(eq(deployments.appId, id))
          .orderBy(desc(deployments.createdAt))
          .limit(limit)
          .all(),
        liveDeployment(id)?.id,
      );
    },

    deployment(id: string, deploymentId: string): Deployment {
      findApp(id);
      const row = selectDeployments()
        .where(and(eq(deployments.appId, id), eq(deployments.id, deploymentId)))
        .get();
      if (!row) {
        throw new AppError(404, "deployment_not_found", "Deployment not found");
      }
      const [summaryRow] = deploymentSummaries([row], liveDeployment(id)?.id);
      return { ...(summaryRow as DeploymentSummary), log: row.log };
    },

    findApp,

    isDeploying(id: string): boolean {
      return inFlight.has(id);
    },

    async waitForIdle(id: string): Promise<void> {
      await inFlight.get(id)?.promise;
    },

    async sampleUsage(): Promise<void> {
      const docker = await driver.status();
      if (!docker.available) {
        return;
      }
      const rows = db.select().from(apps).where(eq(apps.desiredState, "running")).all();
      if (rows.length === 0) {
        return;
      }
      const states = await driver.inspectAll(rows);
      await usage.sample(rows.filter((app) => states.get(app.id)?.running));
    },

    markInterruptedDeployments(): void {
      db.update(deployments)
        .set({ status: "failed", finishedAt: Date.now() })
        .where(inArray(deployments.status, ["pending", "running"]))
        .run();
    },

    async reconcile(log: (message: string) => void = console.log): Promise<void> {
      const docker = await driver.status();
      if (!docker.available) {
        log(`Docker not available, skipping app reconcile: ${docker.error ?? "unknown error"}`);
        return;
      }
      const rows = db.select().from(apps).where(eq(apps.desiredState, "running")).all();
      const states = await driver.inspectAll(rows);
      for (const app of rows) {
        const state = states.get(app.id);
        try {
          if (!state) {
            log(`Reconcile: ${app.name} has no container, redeploying`);
            startDeployment(app, "redeploy", null, { reuseCurrent: true });
          } else if (!state.running && !state.restarting) {
            log(`Reconcile: starting ${app.name}`);
            await driver.start(app);
          }
        } catch (error) {
          log(`Reconcile failed for ${app.name}: ${toAppError(error).message}`);
        }
      }
    },
  };
}

export type AppService = ReturnType<typeof createAppService>;
