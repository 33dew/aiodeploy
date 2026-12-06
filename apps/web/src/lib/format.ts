const UNITS = ["B", "KB", "MB", "GB", "TB"];

export function formatBytes(bytes: number, digits = 1): string {
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(unit === 0 ? 0 : digits)} ${UNITS[unit]}`;
}

export function splitBytes(bytes: number, digits = 1): { value: string; unit: string } {
  const [value = "0", unit = "B"] = formatBytes(bytes, digits).split(" ");
  return { value, unit };
}

export function formatRate(bytesPerSec: number): { value: string; unit: string } {
  const { value, unit } = splitBytes(bytesPerSec, bytesPerSec >= 1024 * 1024 ? 1 : 0);
  return { value, unit: `${unit}/s` };
}

export function formatPercent(value: number): string {
  return `${Math.round(value)}%`;
}

export function formatUptime(seconds: number): string {
  const days = Math.floor(seconds / 86_400);
  if (days >= 1) {
    return `up ${days} ${days === 1 ? "day" : "days"}`;
  }
  const hours = Math.floor(seconds / 3600);
  if (hours >= 1) {
    return `up ${hours} h`;
  }
  return `up ${Math.max(1, Math.floor(seconds / 60))} min`;
}

export function formatRelative(timestamp: number, now = Date.now()): string {
  const seconds = Math.round((now - timestamp) / 1000);
  if (seconds < 45) {
    return "just now";
  }
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) {
    return `${minutes} min ago`;
  }
  const hours = Math.round(minutes / 60);
  if (hours < 24) {
    return `${hours} h ago`;
  }
  const days = Math.round(hours / 24);
  if (days === 1) {
    return "yesterday";
  }
  if (days < 30) {
    return `${days} days ago`;
  }
  return new Date(timestamp).toLocaleDateString();
}

export function formatDateTime(timestamp: number): string {
  return new Date(timestamp).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export function describeUserAgent(userAgent: string | null): {
  label: string;
  mobile: boolean;
} {
  if (!userAgent) {
    return { label: "Unknown device", mobile: false };
  }
  const browser = /Edg\//.test(userAgent)
    ? "Edge"
    : /Firefox\//.test(userAgent)
      ? "Firefox"
      : /Chrome\//.test(userAgent)
        ? "Chrome"
        : /Safari\//.test(userAgent)
          ? "Safari"
          : /curl\//.test(userAgent)
            ? "curl"
            : "Browser";
  const os = /iPhone|iPad/.test(userAgent)
    ? "iOS"
    : /Android/.test(userAgent)
      ? "Android"
      : /Mac OS X/.test(userAgent)
        ? "macOS"
        : /Windows/.test(userAgent)
          ? "Windows"
          : /Linux/.test(userAgent)
            ? "Linux"
            : null;
  return {
    label: os ? `${browser} on ${os}` : browser,
    mobile: /Mobile|iPhone|Android/.test(userAgent),
  };
}

export function initials(name: string): string {
  return name.slice(0, 2);
}

const AVATAR_COLORS = ["#6B5BD6", "#2F8F6B", "#C2622D", "#2D74C2", "#A2408F", "#6C7A1F"];

export function avatarColor(seed: string): string {
  let hash = 0;
  for (const char of seed) {
    hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  }
  return AVATAR_COLORS[hash % AVATAR_COLORS.length] ?? "#6B5BD6";
}
