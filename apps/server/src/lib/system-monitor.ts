import { readFileSync, statfsSync } from "node:fs";
import os from "node:os";
import type { ServerStats } from "@aiodeploy/shared";

const HISTORY_SIZE = 30;

type CpuTimes = { idle: number; total: number };
type NetCounters = { iface: string; rx: number; tx: number; at: number };

function readCpuTimes(): CpuTimes {
  let idle = 0;
  let total = 0;
  for (const cpu of os.cpus()) {
    const t = cpu.times;
    idle += t.idle;
    total += t.user + t.nice + t.sys + t.idle + t.irq;
  }
  return { idle, total };
}

function readFileSafe(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

function readMemory(): { totalBytes: number; usedBytes: number } {
  const meminfo = readFileSafe("/proc/meminfo");
  if (meminfo) {
    const value = (key: string) => {
      const match = meminfo.match(new RegExp(`^${key}:\\s+(\\d+)`, "m"));
      return match ? Number(match[1]) * 1024 : null;
    };
    const total = value("MemTotal");
    const available = value("MemAvailable");
    if (total !== null && available !== null) {
      return { totalBytes: total, usedBytes: total - available };
    }
  }
  const total = os.totalmem();
  return { totalBytes: total, usedBytes: total - os.freemem() };
}

function readDisk(path: string): ServerStats["disk"] {
  try {
    const stats = statfsSync(path);
    const totalBytes = stats.blocks * stats.bsize;
    const freeBytes = stats.bavail * stats.bsize;
    return { path, totalBytes, usedBytes: totalBytes - freeBytes };
  } catch {
    return null;
  }
}

function readNetCounters(): NetCounters | null {
  const content = readFileSafe("/proc/net/dev");
  if (!content) {
    return null;
  }
  let best: { iface: string; rx: number; tx: number } | null = null;
  for (const line of content.split("\n").slice(2)) {
    const [name, data] = line.split(":");
    if (!name || !data) {
      continue;
    }
    const iface = name.trim();
    if (
      iface === "lo" ||
      iface.startsWith("docker") ||
      iface.startsWith("veth") ||
      iface.startsWith("br-")
    ) {
      continue;
    }
    const fields = data.trim().split(/\s+/).map(Number);
    const rx = fields[0] ?? 0;
    const tx = fields[8] ?? 0;
    if (!best || rx + tx > best.rx + best.tx) {
      best = { iface, rx, tx };
    }
  }
  return best ? { ...best, at: Date.now() } : null;
}

function readOsName(): string {
  const release = readFileSafe("/etc/os-release");
  const pretty = release?.match(/^PRETTY_NAME="?([^"\n]+)"?/m)?.[1];
  if (pretty) {
    return pretty;
  }
  if (process.platform === "darwin") {
    return `macOS (Darwin ${os.release()})`;
  }
  return `${os.type()} ${os.release()}`;
}

function primaryIp(): string | null {
  for (const addresses of Object.values(os.networkInterfaces())) {
    for (const address of addresses ?? []) {
      if (address.family === "IPv4" && !address.internal) {
        return address.address;
      }
    }
  }
  return null;
}

function push(history: number[], value: number): void {
  history.push(value);
  if (history.length > HISTORY_SIZE) {
    history.shift();
  }
}

export type SystemMonitor = {
  snapshot: () => ServerStats;
  start: (intervalMs?: number) => void;
  stop: () => void;
};

export function createSystemMonitor(diskPath = "/"): SystemMonitor {
  const osName = readOsName();
  const cpuHistory: number[] = [];
  const memHistory: number[] = [];
  const rxHistory: number[] = [];
  const txHistory: number[] = [];
  let lastCpu = readCpuTimes();
  let cpuPercent = 0;
  let lastNet = readNetCounters();
  let rate = { rx: 0, tx: 0 };
  let timer: NodeJS.Timeout | undefined;

  function sample(): void {
    const cpu = readCpuTimes();
    const totalDelta = cpu.total - lastCpu.total;
    const idleDelta = cpu.idle - lastCpu.idle;
    cpuPercent =
      totalDelta > 0 ? Math.max(0, Math.min(100, (1 - idleDelta / totalDelta) * 100)) : 0;
    lastCpu = cpu;
    push(cpuHistory, cpuPercent);

    const memory = readMemory();
    push(memHistory, (memory.usedBytes / memory.totalBytes) * 100);

    const net = readNetCounters();
    if (net && lastNet && net.iface === lastNet.iface) {
      const seconds = (net.at - lastNet.at) / 1000;
      if (seconds > 0) {
        rate = {
          rx: Math.max(0, (net.rx - lastNet.rx) / seconds),
          tx: Math.max(0, (net.tx - lastNet.tx) / seconds),
        };
        push(rxHistory, rate.rx);
        push(txHistory, rate.tx);
      }
    }
    lastNet = net;
  }

  return {
    snapshot() {
      if (!timer) {
        sample();
      }
      const load = os.loadavg();
      return {
        hostname: os.hostname(),
        os: osName,
        kernel: os.release(),
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        ip: primaryIp(),
        uptimeSeconds: Math.round(os.uptime()),
        cpu: {
          cores: os.cpus().length,
          percent: cpuPercent,
          load: [load[0] ?? 0, load[1] ?? 0, load[2] ?? 0],
          history: [...cpuHistory],
        },
        memory: { ...readMemory(), history: [...memHistory] },
        disk: readDisk(diskPath),
        network: lastNet
          ? {
              interface: lastNet.iface,
              rxBytesPerSec: rate.rx,
              txBytesPerSec: rate.tx,
              rxHistory: [...rxHistory],
              txHistory: [...txHistory],
            }
          : null,
      };
    },
    start(intervalMs = 5000) {
      if (timer) {
        return;
      }
      sample();
      timer = setInterval(sample, intervalMs);
      timer.unref();
    },
    stop() {
      clearInterval(timer);
      timer = undefined;
    },
  };
}
