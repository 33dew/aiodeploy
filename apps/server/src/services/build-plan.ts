import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import type { AppTemplate } from "@aiodeploy/shared";
import { AppError } from "../lib/errors.ts";
import { createIgnoreMatcher, type IgnoreMatcher } from "../lib/ignore.ts";
import type { VirtualFile } from "../lib/tar.ts";

export const GENERATED_DOCKERFILE = ".aiodeploy/Dockerfile";

export type BuildRuntime = "dockerfile" | "node" | "python" | "static";

export type BuildPlan = {
  runtime: BuildRuntime;
  description: string;
  dockerfile: string;
  extraFiles: VirtualFile[];
  ignore: IgnoreMatcher;
};

const NODE_VERSIONS = [18, 20, 22, 24];
const DEFAULT_NODE = 22;
const DEFAULT_PYTHON = "3.12";
const NODE_ENTRIES = ["index.js", "server.js", "bot.js", "app.js", "main.js", "src/index.js"];
const PYTHON_ENTRIES = ["main.py", "bot.py", "app.py", "run.py", "server.py"];
const STATIC_OUTPUTS = ["dist", "build", "out", "public", "_site"];

const CADDYFILE = `:80 {
\troot * /srv
\tencode gzip
\ttry_files {path} {path}/ /index.html
\tfile_server
}
`;

type PackageJson = {
  main?: string;
  scripts?: Record<string, string>;
  engines?: { node?: string };
  packageManager?: string;
};

async function isFile(path: string): Promise<boolean> {
  return stat(path).then(
    (info) => info.isFile(),
    () => false,
  );
}

async function readText(path: string): Promise<string | null> {
  return readFile(path, "utf8").catch(() => null);
}

function json(value: unknown): string {
  return JSON.stringify(value);
}

export function nodeVersionFrom(range: string | undefined): number {
  const major = Number(range?.match(/(\d+)/)?.[1]);
  if (!major) {
    return DEFAULT_NODE;
  }
  if (range?.includes(">")) {
    return Math.max(major, DEFAULT_NODE);
  }
  return NODE_VERSIONS.find((version) => version >= major) ?? NODE_VERSIONS.at(-1) ?? DEFAULT_NODE;
}

type PackageManager = {
  name: "npm" | "pnpm" | "yarn" | "bun";
  lockfile: string | null;
  install: string;
  run: (script: string) => string[];
};

async function detectPackageManager(dir: string): Promise<PackageManager> {
  if (await isFile(join(dir, "pnpm-lock.yaml"))) {
    return {
      name: "pnpm",
      lockfile: "pnpm-lock.yaml",
      install: "corepack enable && pnpm install --frozen-lockfile",
      run: (script) => ["pnpm", "run", script],
    };
  }
  if (await isFile(join(dir, "yarn.lock"))) {
    return {
      name: "yarn",
      lockfile: "yarn.lock",
      install: "corepack enable && yarn install",
      run: (script) => ["yarn", "run", script],
    };
  }
  for (const lockfile of ["bun.lock", "bun.lockb"]) {
    if (await isFile(join(dir, lockfile))) {
      return {
        name: "bun",
        lockfile,
        install: "bun install --frozen-lockfile",
        run: (script) => ["bun", "run", script],
      };
    }
  }
  if (await isFile(join(dir, "package-lock.json"))) {
    return {
      name: "npm",
      lockfile: "package-lock.json",
      install: "npm ci",
      run: (script) => ["npm", "run", script],
    };
  }
  return {
    name: "npm",
    lockfile: null,
    install: "npm install",
    run: (script) => ["npm", "run", script],
  };
}

async function readPackageJson(dir: string): Promise<PackageJson | null> {
  const content = await readText(join(dir, "package.json"));
  if (content === null) {
    return null;
  }
  try {
    return JSON.parse(content) as PackageJson;
  } catch {
    throw new AppError(400, "invalid_package_json", "package.json is not valid JSON");
  }
}

async function manifestCopy(dir: string, pm: PackageManager): Promise<string> {
  const files = ["package.json"];
  if (pm.lockfile) {
    files.push(pm.lockfile);
  }
  for (const extra of [".npmrc", ".yarnrc.yml"]) {
    if (await isFile(join(dir, extra))) {
      files.push(extra);
    }
  }
  return `COPY ${files.join(" ")} ./`;
}

async function nodePlan(dir: string, pkg: PackageJson, hasCommand: boolean) {
  const pm = await detectPackageManager(dir);
  const version = nodeVersionFrom(pkg.engines?.node);
  const base = pm.name === "bun" ? "oven/bun:1-slim" : `node:${version}-slim`;
  const scripts = pkg.scripts ?? {};
  let start: string[] | null = null;
  if (scripts.start) {
    start = pm.name === "npm" ? ["npm", "start"] : pm.run("start");
  } else {
    const candidates = [pkg.main, ...NODE_ENTRIES].filter((item): item is string => Boolean(item));
    for (const candidate of candidates) {
      if (await isFile(join(dir, candidate))) {
        start = [pm.name === "bun" ? "bun" : "node", candidate];
        break;
      }
    }
  }
  if (!start && !hasCommand) {
    throw new AppError(
      400,
      "no_start_command",
      'Could not find how to start this app. Add a "start" script to package.json or set a start command.',
    );
  }
  const lines = [
    `FROM ${base}`,
    "WORKDIR /app",
    await manifestCopy(dir, pm),
    `RUN ${pm.install}`,
    "COPY . .",
    ...(scripts.build ? [`RUN ${pm.run("build").join(" ")}`] : []),
    "ENV NODE_ENV=production",
    ...(start ? [`CMD ${json(start)}`] : []),
  ];
  return {
    dockerfile: `${lines.join("\n")}\n`,
    description: `Node.js ${pm.name === "bun" ? "(Bun)" : version} · ${pm.name}${scripts.build ? " · build script" : ""}`,
  };
}

async function pythonVersion(dir: string): Promise<string> {
  const pinned = (await readText(join(dir, ".python-version")))?.trim().match(/^3\.\d+/)?.[0];
  return pinned ?? DEFAULT_PYTHON;
}

async function pythonPlan(dir: string, hasCommand: boolean) {
  const version = await pythonVersion(dir);
  const hasRequirements = await isFile(join(dir, "requirements.txt"));
  let start: string[] | null = null;
  for (const candidate of PYTHON_ENTRIES) {
    if (await isFile(join(dir, candidate))) {
      start = ["python", candidate];
      break;
    }
  }
  if (!start && !hasCommand) {
    throw new AppError(
      400,
      "no_start_command",
      "Could not find main.py, bot.py or app.py. Set a start command, e.g. python -m mypackage.",
    );
  }
  const install = hasRequirements
    ? ["COPY requirements.txt ./", "RUN pip install --no-cache-dir -r requirements.txt", "COPY . ."]
    : ["COPY . .", "RUN pip install --no-cache-dir ."];
  const lines = [
    `FROM python:${version}-slim`,
    "ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 PIP_DISABLE_PIP_VERSION_CHECK=1",
    "WORKDIR /app",
    ...install,
    ...(start ? [`CMD ${json(start)}`] : []),
  ];
  return {
    dockerfile: `${lines.join("\n")}\n`,
    description: `Python ${version} · ${hasRequirements ? "requirements.txt" : "pyproject.toml"}`,
  };
}

async function staticPlan(dir: string, pkg: PackageJson | null) {
  const serve = ["FROM caddy:2-alpine", "COPY .aiodeploy/Caddyfile /etc/caddy/Caddyfile"];
  if (pkg?.scripts?.build) {
    const pm = await detectPackageManager(dir);
    const version = nodeVersionFrom(pkg.engines?.node);
    const pick = STATIC_OUTPUTS.map(
      (name) => `[ -d ${name} ] && cp -r ${name} /out && exit 0;`,
    ).join(" ");
    const lines = [
      `FROM ${pm.name === "bun" ? "oven/bun:1-slim" : `node:${version}-slim`} AS build`,
      "WORKDIR /app",
      await manifestCopy(dir, pm),
      `RUN ${pm.install}`,
      "COPY . .",
      `RUN ${pm.run("build").join(" ")}`,
      `RUN sh -c '${pick} echo "No build output folder found (looked for ${STATIC_OUTPUTS.join(", ")})" >&2; exit 1'`,
      ...serve,
      "COPY --from=build /out /srv",
    ];
    return {
      dockerfile: `${lines.join("\n")}\n`,
      description: `Static site · built with ${pm.name}, served by Caddy`,
    };
  }
  return {
    dockerfile: `${[...serve, "COPY . /srv", "RUN rm -rf /srv/.aiodeploy"].join("\n")}\n`,
    description: "Static site · served by Caddy",
  };
}

export async function planBuild(
  contextDir: string,
  template: AppTemplate,
  hasCommand: boolean,
): Promise<BuildPlan> {
  const dockerignore = (await readText(join(contextDir, ".dockerignore"))) ?? "";
  if (await isFile(join(contextDir, "Dockerfile"))) {
    return {
      runtime: "dockerfile",
      description: "Dockerfile from the repository",
      dockerfile: "Dockerfile",
      extraFiles: [],
      ignore: createIgnoreMatcher(dockerignore),
    };
  }
  const generatedIgnore = createIgnoreMatcher(dockerignore, [
    "node_modules",
    "**/__pycache__",
    ".venv",
    ".aiodeploy",
  ]);
  const pkg = await readPackageJson(contextDir);
  const isPython =
    (await isFile(join(contextDir, "requirements.txt"))) ||
    (await isFile(join(contextDir, "pyproject.toml")));
  const isStatic =
    template === "static" || (!pkg && !isPython && (await isFile(join(contextDir, "index.html"))));

  let runtime: BuildRuntime;
  let generated: { dockerfile: string; description: string };
  if (isStatic) {
    runtime = "static";
    generated = await staticPlan(contextDir, pkg);
  } else if (pkg) {
    runtime = "node";
    generated = await nodePlan(contextDir, pkg, hasCommand);
  } else if (isPython) {
    runtime = "python";
    generated = await pythonPlan(contextDir, hasCommand);
  } else {
    throw new AppError(
      400,
      "unknown_project",
      "Could not detect the project type. Add a Dockerfile, package.json, requirements.txt or index.html.",
    );
  }
  return {
    runtime,
    description: generated.description,
    dockerfile: GENERATED_DOCKERFILE,
    extraFiles: [
      { path: GENERATED_DOCKERFILE, content: generated.dockerfile },
      ...(runtime === "static" ? [{ path: ".aiodeploy/Caddyfile", content: CADDYFILE }] : []),
    ],
    ignore: generatedIgnore,
  };
}
