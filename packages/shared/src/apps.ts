import { z } from "zod";
import type { LinkedDatabase } from "./databases.ts";
import type { AppPermission } from "./users.ts";

export const APP_TEMPLATES = ["docker-image", "discord-bot", "node", "python", "static"] as const;
export const AVAILABLE_TEMPLATES = APP_TEMPLATES;
export const IMAGE_TEMPLATES = ["docker-image", "discord-bot"] as const;
export const SOURCE_TYPES = ["image", "git", "zip"] as const;
export const RUN_MODES = ["docker", "native"] as const;
export const DESIRED_STATES = ["running", "stopped"] as const;
export const DEPLOYMENT_STATUSES = ["pending", "running", "succeeded", "failed"] as const;
export const DEPLOYMENT_TRIGGERS = [
  "create",
  "redeploy",
  "settings",
  "source",
  "rollback",
] as const;
export const APP_STATUSES = [
  "running",
  "restarting",
  "stopped",
  "deploying",
  "crashed",
  "missing",
  "unknown",
] as const;
export const RESERVED_ENV_KEYS = ["PORT"] as const;

export const appTemplateSchema = z.enum(APP_TEMPLATES);

export const appNameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2, "Name must be at least 2 characters")
  .max(32, "Name must be at most 32 characters")
  .regex(
    /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/,
    "Use lowercase letters, digits and dashes; start and end with a letter or digit",
  );

export const imageSchema = z
  .string()
  .trim()
  .min(1, "Image is required")
  .max(512)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._/:@-]*$/, "Not a valid image reference");

export const envKeySchema = z
  .string()
  .trim()
  .min(1, "Key is required")
  .max(128)
  .regex(/^[A-Za-z_][A-Za-z0-9_]*$/, "Letters, digits and underscores; cannot start with a digit");

export const envVarSchema = z.object({
  key: envKeySchema,
  value: z.string().max(32_768, "Value is too long"),
});

export const envListSchema = z
  .array(envVarSchema)
  .max(200, "Too many variables")
  .superRefine((list, ctx) => {
    const seen = new Set<string>();
    list.forEach((item, index) => {
      if (RESERVED_ENV_KEYS.includes(item.key as (typeof RESERVED_ENV_KEYS)[number])) {
        ctx.addIssue({
          code: "custom",
          path: [index, "key"],
          message: `${item.key} is managed by aiodeploy`,
        });
      }
      if (seen.has(item.key)) {
        ctx.addIssue({ code: "custom", path: [index, "key"], message: "Duplicate key" });
      }
      seen.add(item.key);
    });
  });

export const gitUrlSchema = z
  .string()
  .trim()
  .max(512, "URL is too long")
  .regex(/^https:\/\/[^\s@/]+\/[^\s]+$/, "Use an https:// repository URL without credentials");

const safePathPart = (value: string) =>
  !value.split("/").some((part) => part === ".." || part.startsWith("-"));

export const gitBranchSchema = z
  .string()
  .trim()
  .min(1, "Branch is required")
  .max(200)
  .regex(/^[A-Za-z0-9._/-]+$/, "Not a valid branch name")
  .refine(safePathPart, "Not a valid branch name");

export const rootDirSchema = z
  .string()
  .trim()
  .max(200)
  .regex(/^[A-Za-z0-9._/ -]*$/, "Not a valid folder")
  .refine(safePathPart, "Not a valid folder")
  .transform((value) => value.replace(/^\/+|\/+$/g, ""));

export const appSourceSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("image"), image: imageSchema }),
  z.object({
    type: z.literal("git"),
    url: gitUrlSchema,
    branch: gitBranchSchema.default("main"),
    token: z.string().trim().max(512).optional(),
    rootDir: rootDirSchema.default(""),
  }),
  z.object({
    type: z.literal("zip"),
    uploadId: z.uuid("Upload the ZIP file first").optional(),
    rootDir: rootDirSchema.default(""),
  }),
]);

const appSettingsShape = {
  command: z.string().trim().max(2000).nullable(),
  internalPort: z.number().int().min(1).max(65_535).nullable(),
  memoryMb: z.number().int().min(32).max(1_048_576).nullable(),
  cpus: z.number().min(0.05).max(256).nullable(),
  autoRestart: z.boolean(),
};

export const createAppSchema = z
  .object({
    name: appNameSchema,
    template: z.enum(AVAILABLE_TEMPLATES),
    source: appSourceSchema,
    ...appSettingsShape,
    env: envListSchema.default([]),
  })
  .superRefine((value, ctx) => {
    if (
      value.source.type === "image" &&
      !(IMAGE_TEMPLATES as readonly string[]).includes(value.template)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["source", "type"],
        message: "This template is built from Git or a ZIP upload",
      });
    }
    if (value.source.type === "zip" && !value.source.uploadId) {
      ctx.addIssue({
        code: "custom",
        path: ["source", "uploadId"],
        message: "Upload the ZIP file first",
      });
    }
  });

export const updateAppSchema = z
  .object(appSettingsShape)
  .partial()
  .refine((value) => Object.keys(value).length > 0, "Nothing to update");

export const replaceEnvSchema = z.object({ env: envListSchema });

export const filePathSchema = z
  .string()
  .max(1024, "Path is too long")
  .refine((value) => !value.includes("\0"), "Invalid path");

export const writeFileSchema = z.object({
  path: filePathSchema,
  content: z.string().max(2 * 1024 * 1024, "File is too large to edit here"),
  expectedModifiedAt: z.number().optional(),
});

export const renameFileSchema = z.object({ from: filePathSchema, to: filePathSchema });
export const pathBodySchema = z.object({ path: filePathSchema });
export const deleteFilesSchema = z.object({ paths: z.array(filePathSchema).min(1).max(200) });

export type AppTemplate = z.infer<typeof appTemplateSchema>;
export type RunMode = (typeof RUN_MODES)[number];
export type DesiredState = (typeof DESIRED_STATES)[number];
export type AppStatus = (typeof APP_STATUSES)[number];
export type DeploymentStatus = (typeof DEPLOYMENT_STATUSES)[number];
export type DeploymentTrigger = (typeof DEPLOYMENT_TRIGGERS)[number];
export type EnvVar = z.infer<typeof envVarSchema>;
export type SourceType = (typeof SOURCE_TYPES)[number];
export type AppSourceInput = z.input<typeof appSourceSchema>;
export type AppSource = z.infer<typeof appSourceSchema>;
export type WriteFileInput = z.infer<typeof writeFileSchema>;
export type CreateAppInput = z.input<typeof createAppSchema>;
export type UpdateAppInput = z.infer<typeof updateAppSchema>;

export type DeploymentCommit = { sha: string; message: string; author: string };

export type DeploymentSummary = {
  id: string;
  status: DeploymentStatus;
  trigger: DeploymentTrigger;
  image: string;
  commit: DeploymentCommit | null;
  rollbackOf: string | null;
  canRollback: boolean;
  triggeredBy: string | null;
  createdAt: number;
  finishedAt: number | null;
};

export type AppSourceView =
  | { type: "image"; image: string }
  | { type: "git"; url: string; branch: string; rootDir: string; hasToken: boolean }
  | { type: "zip"; rootDir: string; uploadedAt: number | null };

export type Deployment = DeploymentSummary & { log: string };

export type AppResourceUsage = {
  cpuPercent: number;
  memoryBytes: number;
  memoryLimitBytes: number;
};

export type AppSummary = {
  id: string;
  name: string;
  template: AppTemplate;
  runtime: RunMode;
  source: AppSourceView;
  image: string | null;
  command: string | null;
  internalPort: number | null;
  hostPort: number | null;
  domains: string[];
  memoryMb: number | null;
  cpus: number | null;
  autoRestart: boolean;
  desiredState: DesiredState;
  status: AppStatus;
  exitCode: number | null;
  startedAt: number | null;
  stoppedAt: number | null;
  restartCount: number;
  createdAt: number;
  updatedAt: number;
  lastDeployment: DeploymentSummary | null;
  usage: AppResourceUsage | null;
};

export type AppDetail = AppSummary & {
  permissions: AppPermission[];
  history: { cpu: number[]; memory: number[] };
  containerName: string;
  databases: LinkedDatabase[];
};

export type DockerStatus = { available: boolean; version: string | null; error: string | null };

export type AppsResponse = { apps: AppSummary[]; docker: DockerStatus };
export type AppResponse = { app: AppDetail };
export type CreateAppResponse = { app: AppSummary; deploymentId: string };
export type DeploymentsResponse = { deployments: DeploymentSummary[] };
export type DeploymentResponse = { deployment: Deployment };
export type EnvResponse = { env: EnvVar[] };
export type ActionResponse = { app: AppSummary; deploymentId?: string };

export type UploadResponse = { uploadId: string; size: number };

export type FileEntry = {
  name: string;
  type: "file" | "dir" | "symlink";
  size: number;
  modifiedAt: number;
};

export type FileListResponse = { path: string; entries: FileEntry[] };
export type FileContentResponse = {
  path: string;
  content: string;
  size: number;
  modifiedAt: number;
};
export type FileWriteResponse = { path: string; size: number; modifiedAt: number };
export type FileUsageResponse = { bytes: number; files: number; truncated: boolean };

export type LogStream = "stdout" | "stderr" | "stdin" | "system";

export type LogServerMessage =
  | { type: "line"; stream: LogStream; time: number; text: string }
  | { type: "status"; status: AppStatus }
  | { type: "error"; message: string };

export type LogClientMessage = { type: "stdin"; data: string };

export function splitCommand(command: string): string[] {
  const args: string[] = [];
  let current = "";
  let quote: '"' | "'" | null = null;
  let hasToken = false;
  for (let index = 0; index < command.length; index++) {
    const char = command[index] as string;
    if (quote) {
      if (char === quote) {
        quote = null;
      } else if (char === "\\" && quote === '"' && index + 1 < command.length) {
        index += 1;
        current += command[index];
      } else {
        current += char;
      }
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      hasToken = true;
    } else if (char === "\\" && index + 1 < command.length) {
      index += 1;
      current += command[index];
      hasToken = true;
    } else if (/\s/.test(char)) {
      if (hasToken) {
        args.push(current);
        current = "";
        hasToken = false;
      }
    } else {
      current += char;
      hasToken = true;
    }
  }
  if (quote) {
    throw new Error("Unclosed quote in command");
  }
  if (hasToken) {
    args.push(current);
  }
  return args;
}

export function parseDotEnv(content: string): EnvVar[] {
  const result: EnvVar[] = [];
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) {
      continue;
    }
    const match = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match) {
      continue;
    }
    const key = match[1] as string;
    let value = (match[2] ?? "").trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
      if (match[2]?.trim().startsWith('"')) {
        value = value.replace(/\\n/g, "\n").replace(/\\"/g, '"');
      }
    } else {
      value = value.replace(/\s+#.*$/, "");
    }
    const existing = result.findIndex((item) => item.key === key);
    if (existing >= 0) {
      result.splice(existing, 1);
    }
    result.push({ key, value });
  }
  return result;
}
