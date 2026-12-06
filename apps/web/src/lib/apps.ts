import type {
  AppSourceView,
  AppStatus,
  AppSummary,
  AppTemplate,
  DeploymentStatus,
  DeploymentTrigger,
} from "@aiodeploy/shared";
import { Bot, Box, FileCode2, Globe, Hexagon, type LucideIcon } from "lucide-react";
import type { Tone } from "@/components/ui/badge";

export type StatusView = {
  tone: Tone;
  label: string;
  indicator: "dot" | "pulse" | "spin";
  color: string;
};

const STATUS: Record<AppStatus, StatusView> = {
  running: { tone: "run", label: "Running", indicator: "dot", color: "var(--ok)" },
  restarting: { tone: "dep", label: "Restarting", indicator: "spin", color: "var(--warn)" },
  deploying: { tone: "dep", label: "Deploying", indicator: "spin", color: "var(--warn)" },
  stopped: { tone: "stop", label: "Stopped", indicator: "dot", color: "var(--off)" },
  crashed: { tone: "err", label: "Crashed", indicator: "dot", color: "var(--err)" },
  missing: { tone: "err", label: "Not deployed", indicator: "dot", color: "var(--err)" },
  unknown: { tone: "stop", label: "Unknown", indicator: "dot", color: "var(--off)" },
};

export function statusView(status: AppStatus): StatusView {
  return STATUS[status];
}

const DEPLOYMENT: Record<DeploymentStatus, StatusView> = {
  pending: { tone: "dep", label: "Queued", indicator: "spin", color: "var(--warn)" },
  running: { tone: "dep", label: "Deploying", indicator: "spin", color: "var(--warn)" },
  succeeded: { tone: "run", label: "Succeeded", indicator: "dot", color: "var(--ok)" },
  failed: { tone: "err", label: "Failed", indicator: "dot", color: "var(--err)" },
};

export function deploymentView(status: DeploymentStatus): StatusView {
  return DEPLOYMENT[status];
}

export type TemplateView = {
  label: string;
  description: string;
  icon: LucideIcon;
  available: boolean;
};

export const TEMPLATES: Record<AppTemplate, TemplateView> = {
  static: {
    label: "Static site",
    description: "HTML, Vite, Astro — built and served by Caddy.",
    icon: Globe,
    available: true,
  },
  node: {
    label: "Node.js app",
    description: "Express, Next.js, Fastify. npm / pnpm / yarn / bun.",
    icon: Hexagon,
    available: true,
  },
  python: {
    label: "Python app",
    description: "FastAPI, Flask, Django, workers. requirements.txt or pyproject.",
    icon: FileCode2,
    available: true,
  },
  "discord-bot": {
    label: "Discord bot",
    description: "Node.js or Python bot. No port, live console.",
    icon: Bot,
    available: true,
  },
  "docker-image": {
    label: "Docker image",
    description: "Any image from Docker Hub, GHCR or another registry.",
    icon: Box,
    available: true,
  },
};

export const TEMPLATE_ORDER: AppTemplate[] = [
  "static",
  "node",
  "python",
  "discord-bot",
  "docker-image",
];

export function endpointOf(app: Pick<AppSummary, "hostPort">): string {
  return app.hostPort ? `127.0.0.1:${app.hostPort}` : "no port";
}

export function isUp(status: AppStatus): boolean {
  return status === "running" || status === "restarting";
}

export function formatDuration(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) {
    return `${seconds}s`;
  }
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    return `${minutes}m ${String(seconds % 60).padStart(2, "0")}s`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `${hours} h ${minutes % 60} min`;
  }
  const days = Math.floor(hours / 24);
  return `${days} ${days === 1 ? "day" : "days"} ${hours % 24} h`;
}

export function formatLimits(app: Pick<AppSummary, "memoryMb" | "cpus">): string {
  const memory = app.memoryMb
    ? app.memoryMb >= 1024
      ? `${app.memoryMb / 1024} GB`
      : `${app.memoryMb} MB`
    : "no memory limit";
  const cpu = app.cpus ? `${app.cpus} vCPU` : "no CPU limit";
  return `${memory} · ${cpu}`;
}

export function statusCounts(apps: AppSummary[]) {
  const counts = { running: 0, deploying: 0, stopped: 0, failed: 0 };
  for (const app of apps) {
    if (app.status === "running" || app.status === "restarting") counts.running += 1;
    else if (app.status === "deploying") counts.deploying += 1;
    else if (app.status === "crashed" || app.status === "missing") counts.failed += 1;
    else counts.stopped += 1;
  }
  return counts;
}

export const MEMORY_OPTIONS: (number | null)[] = [null, 128, 256, 512, 1024, 2048, 4096];
export const CPU_OPTIONS: (number | null)[] = [null, 0.25, 0.5, 1, 2, 4];

export function formatMemoryLimit(mb: number | null): string {
  if (!mb) {
    return "No limit";
  }
  return mb >= 1024 ? `${mb / 1024} GB` : `${mb} MB`;
}

export function formatCpuLimit(cpus: number | null): string {
  return cpus ? `${cpus} vCPU` : "No limit";
}

export function nameFromImage(image: string): string {
  const last = image.trim().split("/").pop() ?? "";
  const base = (last.split(/[:@]/)[0] ?? "").replace(/\.(git|zip)$/i, "");
  return base
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32)
    .replace(/-+$/, "");
}

export const TRIGGER_LABELS: Record<DeploymentTrigger, string> = {
  create: "First deploy",
  redeploy: "Redeploy",
  settings: "Settings changed",
  source: "Source changed",
  rollback: "Rollback",
};

export const IMAGE_SOURCE_TEMPLATES: AppTemplate[] = ["docker-image", "discord-bot"];

export const DEFAULT_PORTS: Record<AppTemplate, string> = {
  "docker-image": "80",
  "discord-bot": "",
  node: "3000",
  python: "8000",
  static: "80",
};

export function repoName(url: string): string {
  return url
    .trim()
    .replace(/^https:\/\/[^/]+\//, "")
    .replace(/\.git$/, "")
    .replace(/\/+$/, "");
}

export function sourceLabel(source: AppSourceView): string {
  if (source.type === "image") {
    return source.image;
  }
  if (source.type === "git") {
    return `${repoName(source.url)}@${source.branch}`;
  }
  return "ZIP upload";
}

export function sourceKind(source: AppSourceView): string {
  return source.type === "git" ? "Git" : source.type === "zip" ? "ZIP" : "Image";
}

export function issuesToErrors(issues: { path: PropertyKey[]; message: string }[]) {
  const result: Record<string, string> = {};
  for (const issue of issues) {
    const key = issue.path.map(String).join(".");
    result[key] ??= issue.message;
  }
  return result;
}
