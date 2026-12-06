export const DEFAULT_REPO = "33dew/aiodeploy";

export type ReleaseAsset = { name: string; browser_download_url: string };
export type Release = {
  tag_name: string;
  assets: ReleaseAsset[];
  body?: string | null;
  html_url?: string;
};

export function compareVersions(a: string, b: string): number {
  const parse = (value: string) =>
    value
      .replace(/^v/, "")
      .split(/[.-]/)
      .map((part) => (/^\d+$/.test(part) ? Number(part) : part));
  const left = parse(a);
  const right = parse(b);
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const x = left[index];
    const y = right[index];
    if (x === undefined) {
      return typeof y === "string" ? 1 : -1;
    }
    if (y === undefined) {
      return typeof x === "string" ? -1 : 1;
    }
    if (x !== y) {
      if (typeof x === "number" && typeof y === "number") {
        return x - y;
      }
      return String(x).localeCompare(String(y));
    }
  }
  return 0;
}

export async function fetchRelease(
  repo: string,
  version: string | undefined,
  userAgent = "aiodeploy-cli",
): Promise<Release> {
  const path = version
    ? `releases/tags/${version.startsWith("v") ? version : `v${version}`}`
    : "releases/latest";
  const response = await fetch(`https://api.github.com/repos/${repo}/${path}`, {
    headers: { accept: "application/vnd.github+json", "user-agent": userAgent },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) {
    throw new Error(`Could not read release info from ${repo} (HTTP ${response.status})`);
  }
  return (await response.json()) as Release;
}

export function releaseHighlights(body: string | null | undefined, limit = 5): string[] {
  return (body ?? "")
    .split(/\r?\n/)
    .map((line) => line.match(/^\s*[-*]\s+(.+)$/)?.[1]?.trim())
    .filter((line): line is string => Boolean(line))
    .map((line) => line.replace(/\*\*(.+?)\*\*/g, "$1").replace(/`([^`]+)`/g, "$1"))
    .slice(0, limit);
}
