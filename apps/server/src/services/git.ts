import { execFile } from "node:child_process";
import { access, rm } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import type { DeploymentCommit } from "@aiodeploy/shared";
import { AppError } from "../lib/errors.ts";

const run = promisify(execFile);
const GIT_TIMEOUT_MS = 5 * 60 * 1000;

export type GitSource = { url: string; branch: string; token: string | null };

export type SourceFetcher = {
  fetchGit(source: GitSource, dir: string, log: (line: string) => void): Promise<DeploymentCommit>;
};

function gitEnv(token: string | null): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    GIT_TERMINAL_PROMPT: "0",
    GIT_ALLOW_PROTOCOL: "https",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_ASKPASS: "echo",
  };
  if (token) {
    const basic = Buffer.from(`x-access-token:${token}`).toString("base64");
    env.GIT_CONFIG_COUNT = "1";
    env.GIT_CONFIG_KEY_0 = "http.extraHeader";
    env.GIT_CONFIG_VALUE_0 = `Authorization: Basic ${basic}`;
  }
  return env;
}

function describeFailure(error: unknown): string {
  const stderr = (error as { stderr?: string }).stderr?.trim() ?? "";
  const last = stderr.split("\n").filter(Boolean).slice(-3).join(" ");
  if ((error as NodeJS.ErrnoException).code === "ENOENT") {
    return "git is not installed on this server";
  }
  if ((error as { killed?: boolean }).killed) {
    return "git timed out";
  }
  return last || (error instanceof Error ? error.message : "git failed");
}

async function git(args: string[], env: NodeJS.ProcessEnv, cwd?: string): Promise<string> {
  try {
    const { stdout } = await run("git", args, {
      env,
      cwd,
      timeout: GIT_TIMEOUT_MS,
      maxBuffer: 8 * 1024 * 1024,
    });
    return stdout;
  } catch (error) {
    throw new AppError(502, "git_failed", describeFailure(error));
  }
}

async function exists(path: string): Promise<boolean> {
  return access(path).then(
    () => true,
    () => false,
  );
}

export const gitFetcher: SourceFetcher = {
  async fetchGit({ url, branch, token }, dir, log) {
    const env = gitEnv(token);
    const hasRepo = await exists(join(dir, ".git"));
    const currentUrl = hasRepo
      ? (await git(["remote", "get-url", "origin"], env, dir).catch(() => "")).trim()
      : "";
    if (hasRepo && currentUrl === url) {
      log(`Fetching ${branch} from ${url}`);
      await git(["fetch", "--depth", "1", "origin", "--", branch], env, dir);
      await git(["reset", "--hard", "FETCH_HEAD"], env, dir);
      await git(["clean", "-fd"], env, dir);
    } else {
      log(`Cloning ${url} (${branch})`);
      await rm(dir, { recursive: true, force: true });
      await git(
        ["clone", "--depth", "1", "--single-branch", "--branch", branch, "--", url, dir],
        env,
      );
    }
    const [sha = "", author = "", ...message] = (
      await git(["log", "-1", "--format=%H%n%an%n%s"], env, dir)
    )
      .trim()
      .split("\n");
    log(`At commit ${sha.slice(0, 7)} ${message.join(" ")}`);
    return { sha, author, message: message.join(" ") };
  },
};
