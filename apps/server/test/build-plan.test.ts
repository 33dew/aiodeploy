import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { GENERATED_DOCKERFILE, nodeVersionFrom, planBuild } from "../src/services/build-plan.ts";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "aio-plan-"));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function files(entries: Record<string, string>) {
  for (const [name, content] of Object.entries(entries)) {
    await writeFile(join(dir, name), content);
  }
}

function dockerfileOf(plan: Awaited<ReturnType<typeof planBuild>>): string {
  return String(plan.extraFiles.find((file) => file.path === GENERATED_DOCKERFILE)?.content);
}

describe("build plan", () => {
  it("prefers the repository Dockerfile", async () => {
    await files({ Dockerfile: "FROM alpine", "package.json": "{}" });
    const plan = await planBuild(dir, "node", false);
    expect(plan.runtime).toBe("dockerfile");
    expect(plan.dockerfile).toBe("Dockerfile");
    expect(plan.extraFiles).toEqual([]);
  });

  it("generates a pnpm Node.js image with build and start", async () => {
    await files({
      "package.json": JSON.stringify({
        engines: { node: "^20" },
        scripts: { build: "tsc", start: "node dist/index.js" },
      }),
      "pnpm-lock.yaml": "",
    });
    const plan = await planBuild(dir, "node", false);
    const dockerfile = dockerfileOf(plan);
    expect(plan.runtime).toBe("node");
    expect(dockerfile).toContain("FROM node:20-slim");
    expect(dockerfile).toContain("COPY package.json pnpm-lock.yaml ./");
    expect(dockerfile).toContain("pnpm install --frozen-lockfile");
    expect(dockerfile).toContain("RUN pnpm run build");
    expect(dockerfile).toContain('CMD ["pnpm","run","start"]');
    expect(plan.ignore("node_modules/x", false)).toBe(true);
  });

  it("falls back to an entry file and requires a command otherwise", async () => {
    await files({ "package.json": "{}", "bot.js": "" });
    expect(dockerfileOf(await planBuild(dir, "discord-bot", false))).toContain(
      'CMD ["node","bot.js"]',
    );
    await rm(join(dir, "bot.js"));
    await expect(planBuild(dir, "discord-bot", false)).rejects.toThrow(/start/);
    expect(dockerfileOf(await planBuild(dir, "discord-bot", true))).not.toContain("CMD");
  });

  it("detects Python projects", async () => {
    await files({ "requirements.txt": "discord.py", "bot.py": "", ".python-version": "3.11.4" });
    const plan = await planBuild(dir, "discord-bot", false);
    const dockerfile = dockerfileOf(plan);
    expect(plan.runtime).toBe("python");
    expect(dockerfile).toContain("FROM python:3.11-slim");
    expect(dockerfile).toContain("PYTHONUNBUFFERED=1");
    expect(dockerfile).toContain('CMD ["python","bot.py"]');
  });

  it("serves static sites with Caddy", async () => {
    await files({ "index.html": "<h1>hi</h1>" });
    const plan = await planBuild(dir, "static", false);
    expect(plan.runtime).toBe("static");
    expect(dockerfileOf(plan)).toContain("FROM caddy:2-alpine");
    expect(plan.extraFiles.map((file) => file.path)).toContain(".aiodeploy/Caddyfile");
  });

  it("builds static sites with a build script in two stages", async () => {
    await files({ "package.json": JSON.stringify({ scripts: { build: "vite build" } }) });
    const dockerfile = dockerfileOf(await planBuild(dir, "static", false));
    expect(dockerfile).toContain("AS build");
    expect(dockerfile).toContain("COPY --from=build /out /srv");
  });

  it("explains when nothing can be detected", async () => {
    await files({ "README.md": "" });
    await expect(planBuild(dir, "node", false)).rejects.toThrow(/Could not detect/);
  });

  it("maps engine ranges to supported Node versions", () => {
    expect(nodeVersionFrom(undefined)).toBe(22);
    expect(nodeVersionFrom("^20.11")).toBe(20);
    expect(nodeVersionFrom(">=18")).toBe(22);
    expect(nodeVersionFrom("19.x")).toBe(20);
    expect(nodeVersionFrom("26")).toBe(24);
  });
});
