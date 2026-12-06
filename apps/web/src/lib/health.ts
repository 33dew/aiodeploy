import type { ServerStats } from "@aiodeploy/shared";
import type { Tone } from "@/components/ui/badge";

export function serverHealth(
  stats: ServerStats | undefined,
  failed: boolean,
): {
  tone: Tone;
  label: string;
  color: string;
} {
  if (failed) {
    return { tone: "err", label: "Unreachable", color: "var(--err)" };
  }
  if (!stats) {
    return { tone: "stop", label: "Checking", color: "var(--off)" };
  }
  const memory = (stats.memory.usedBytes / stats.memory.totalBytes) * 100;
  const disk = stats.disk ? (stats.disk.usedBytes / stats.disk.totalBytes) * 100 : 0;
  if (stats.cpu.percent > 90 || memory > 92 || disk > 92) {
    return { tone: "dep", label: "Under load", color: "var(--warn)" };
  }
  return { tone: "run", label: "Healthy", color: "var(--ok)" };
}

export function memoryPercent(stats: ServerStats): number {
  return (stats.memory.usedBytes / stats.memory.totalBytes) * 100;
}
