import type { AppResourceUsage } from "@aiodeploy/shared";
import type { App } from "../db/schema.ts";
import type { RawUsage, RuntimeDriver } from "../runtime/types.ts";

const HISTORY_SIZE = 60;

type Entry = {
  last: RawUsage | null;
  current: AppResourceUsage | null;
  cpu: number[];
  memory: number[];
  updatedAt: number;
};

function push(list: number[], value: number) {
  list.push(value);
  if (list.length > HISTORY_SIZE) {
    list.shift();
  }
}

export type UsageCollector = {
  get: (appId: string) => AppResourceUsage | null;
  history: (appId: string) => { cpu: number[]; memory: number[] };
  sample: (apps: App[]) => Promise<void>;
  forget: (appId: string) => void;
};

export function createUsageCollector(driver: RuntimeDriver): UsageCollector {
  const entries = new Map<string, Entry>();

  return {
    get(appId) {
      return entries.get(appId)?.current ?? null;
    },
    history(appId) {
      const entry = entries.get(appId);
      return { cpu: [...(entry?.cpu ?? [])], memory: [...(entry?.memory ?? [])] };
    },
    forget(appId) {
      entries.delete(appId);
    },
    async sample(runningApps) {
      const alive = new Set(runningApps.map((app) => app.id));
      for (const id of entries.keys()) {
        if (!alive.has(id)) {
          entries.delete(id);
        }
      }
      await Promise.all(
        runningApps.map(async (app) => {
          const raw = await driver.usage(app);
          if (!raw) {
            return;
          }
          const entry = entries.get(app.id) ?? {
            last: null,
            current: null,
            cpu: [],
            memory: [],
            updatedAt: 0,
          };
          let cpuPercent = entry.current?.cpuPercent ?? 0;
          if (entry.last) {
            const cpuDelta = raw.cpuTotal - entry.last.cpuTotal;
            const systemDelta = raw.systemTotal - entry.last.systemTotal;
            if (cpuDelta >= 0 && systemDelta > 0) {
              cpuPercent = (cpuDelta / systemDelta) * raw.onlineCpus * 100;
            }
          }
          entry.last = raw;
          entry.current = {
            cpuPercent,
            memoryBytes: raw.memoryBytes,
            memoryLimitBytes: raw.memoryLimitBytes,
          };
          entry.updatedAt = Date.now();
          push(entry.cpu, cpuPercent);
          push(entry.memory, raw.memoryBytes);
          entries.set(app.id, entry);
        }),
      );
    },
  };
}
