import { resolve } from "node:path";
import { z } from "zod";
import { DEFAULT_REPO } from "./lib/releases.ts";

const booleanFromEnv = z
  .enum(["true", "false", "1", "0"])
  .transform((value) => value === "true" || value === "1");

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  AIO_HOST: z.string().default("127.0.0.1"),
  AIO_PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  AIO_DATA_DIR: z.string().optional(),
  AIO_PUBLIC_URL: z.url().optional(),
  AIO_TRUST_PROXY: booleanFromEnv.default(false),
  AIO_CADDY_URL: z.union([z.literal("off"), z.url()]).optional(),
  AIO_ACME_EMAIL: z
    .email()
    .optional()
    .or(z.literal("").transform(() => undefined)),
  AIO_PUBLIC_IP: z.string().optional(),
  AIO_REPO: z
    .string()
    .regex(/^[\w.-]+\/[\w.-]+$/)
    .default(DEFAULT_REPO),
  AIO_UPDATE_CHECK: booleanFromEnv.optional(),
});

export type Config = {
  env: "development" | "production" | "test";
  host: string;
  port: number;
  dataDir: string;
  databaseFile: string;
  publicUrl: string | undefined;
  secureCookies: boolean;
  trustProxy: boolean;
  caddyUrl: string | null;
  acmeEmail: string | undefined;
  publicIps: string[];
  repo: string;
  updateCheck: boolean;
};

export function loadConfig(source: NodeJS.ProcessEnv = process.env): Config {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join(", ");
    throw new Error(`Invalid configuration: ${details}`);
  }
  const env = parsed.data;
  const dataDir = resolve(
    env.AIO_DATA_DIR ?? (env.NODE_ENV === "production" ? "/var/lib/aiodeploy" : ".data"),
  );
  return {
    env: env.NODE_ENV,
    host: env.AIO_HOST,
    port: env.AIO_PORT,
    dataDir,
    databaseFile: resolve(dataDir, "aiodeploy.db"),
    publicUrl: env.AIO_PUBLIC_URL,
    secureCookies: env.AIO_PUBLIC_URL?.startsWith("https://") ?? false,
    trustProxy: env.AIO_TRUST_PROXY,
    caddyUrl:
      env.AIO_CADDY_URL === "off"
        ? null
        : (env.AIO_CADDY_URL ?? (env.NODE_ENV === "production" ? "http://127.0.0.1:2019" : null)),
    acmeEmail: env.AIO_ACME_EMAIL,
    publicIps: (env.AIO_PUBLIC_IP ?? "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean),
    repo: env.AIO_REPO,
    updateCheck: env.AIO_UPDATE_CHECK ?? env.NODE_ENV === "production",
  };
}
