import type { ConsoleLine, LogLevel } from "@/lib/use-app-logs";

const LEVEL: Record<LogLevel, { cls: string; label: string }> = {
  info: { cls: "lv-info", label: "INFO" },
  warn: { cls: "lv-warn", label: "WARN" },
  err: { cls: "lv-err", label: "ERROR" },
  dbg: { cls: "lv-dbg", label: "DEBUG" },
  ok: { cls: "lv-ok", label: "READY" },
  in: { cls: "lv-ac", label: "STDIN" },
  sys: { cls: "lv-ac", label: "PANEL" },
};

export function formatLogTime(time: number, utc: boolean): string {
  const date = new Date(time);
  return utc
    ? date.toISOString().slice(11, 19)
    : date.toLocaleTimeString(undefined, { hour12: false });
}

export function LogLine({ line, utc = false }: { line: ConsoleLine; utc?: boolean }) {
  const level = LEVEL[line.level];
  return (
    <div className="flex items-start gap-3">
      <span className="t flex-none">{formatLogTime(line.time, utc)}</span>
      <span className={`${level.cls} w-11 flex-none`}>{level.label}</span>
      <span className="min-w-0" style={line.stream === "stdin" ? { color: "#B1A7FF" } : undefined}>
        {line.stream === "stdin" ? `> ${line.text}` : line.text}
      </span>
    </div>
  );
}

export function levelLabel(level: LogLevel): string {
  return LEVEL[level].label;
}
