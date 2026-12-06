import type { UpdateInfo } from "@aiodeploy/shared";
import { compareVersions, type Release, releaseHighlights } from "../lib/releases.ts";

const MIN_RECHECK_MS = 60_000;

export type UpdateChecker = {
  info(): UpdateInfo;
  check(): Promise<UpdateInfo>;
};

export function createUpdateChecker(options: {
  current: string;
  enabled: boolean;
  fetchLatest: () => Promise<Release>;
  now?: () => number;
}): UpdateChecker {
  const now = options.now ?? Date.now;
  let latest: Release | null = null;
  let checkedAt: number | null = null;
  let error: string | null = null;
  let pending: Promise<UpdateInfo> | null = null;

  function info(): UpdateInfo {
    const tag = latest?.tag_name ?? null;
    return {
      enabled: options.enabled,
      current: options.current,
      latest: tag ? tag.replace(/^v/, "") : null,
      available: tag !== null && compareVersions(tag, options.current) > 0,
      notes: releaseHighlights(latest?.body),
      url: latest?.html_url ?? null,
      checkedAt,
      error,
    };
  }

  async function run(): Promise<UpdateInfo> {
    try {
      latest = await options.fetchLatest();
      error = null;
    } catch (cause) {
      error = cause instanceof Error ? cause.message : String(cause);
    }
    checkedAt = now();
    return info();
  }

  return {
    info,
    check() {
      if (!options.enabled) {
        return Promise.resolve(info());
      }
      if (pending) {
        return pending;
      }
      if (checkedAt !== null && now() - checkedAt < MIN_RECHECK_MS) {
        return Promise.resolve(info());
      }
      pending = run().finally(() => {
        pending = null;
      });
      return pending;
    },
  };
}
