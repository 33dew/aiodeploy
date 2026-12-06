import { Download, Pause, Play, Search, Trash2 } from "lucide-react";
import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { useCurrentApp } from "@/components/apps/app-context";
import { formatLogTime, LogLine, levelLabel } from "@/components/apps/log-lines";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { isUp } from "@/lib/apps";
import { type ConsoleLine, useAppLogs } from "@/lib/use-app-logs";

type LevelFilter = "all" | "info" | "warn" | "err" | "dbg";

const LEVELS: { value: LevelFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "info", label: "Info" },
  { value: "warn", label: "Warn" },
  { value: "err", label: "Error" },
  { value: "dbg", label: "Debug" },
];

function visibleFor(line: ConsoleLine, level: LevelFilter, needle: string): boolean {
  if (level !== "all" && line.level !== level && line.stream !== "stdin") {
    return false;
  }
  return !needle || line.text.toLowerCase().includes(needle);
}

export function AppConsolePage() {
  const app = useCurrentApp();
  const logs = useAppLogs(app.id);
  const [level, setLevel] = useState<LevelFilter>("all");
  const [filter, setFilter] = useState("");
  const [paused, setPaused] = useState<ConsoleLine[] | null>(null);
  const [autoScroll, setAutoScroll] = useState(true);
  const [utc, setUtc] = useState(false);
  const [input, setInput] = useState("");
  const [history, setHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState<number | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  const source = paused ?? logs.lines;
  const needle = filter.trim().toLowerCase();
  const shown = useMemo(
    () => source.filter((line) => visibleFor(line, level, needle)),
    [source, level, needle],
  );
  const lastId = shown.at(-1)?.id;
  const pendingCount = paused ? logs.lines.length - paused.length : 0;

  useEffect(() => {
    const element = bodyRef.current;
    if (element && autoScroll && lastId !== undefined) {
      element.scrollTop = element.scrollHeight;
    }
  }, [autoScroll, lastId]);

  function submit(event: FormEvent) {
    event.preventDefault();
    const value = input;
    if (!value.trim()) {
      return;
    }
    if (logs.send(value)) {
      setHistory((current) => [...current.filter((item) => item !== value), value].slice(-50));
      setHistoryIndex(null);
      setInput("");
    }
  }

  function browseHistory(direction: -1 | 1) {
    if (history.length === 0) {
      return;
    }
    const start = historyIndex ?? history.length;
    const nextIndex = Math.min(history.length, Math.max(0, start + direction));
    setHistoryIndex(nextIndex === history.length ? null : nextIndex);
    setInput(history[nextIndex] ?? "");
  }

  function download() {
    const text = source
      .map((line) => `${formatLogTime(line.time, utc)} ${levelLabel(line.level)} ${line.text}`)
      .join("\n");
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${app.name}-${new Date().toISOString().slice(0, 19).replace(/:/g, "-")}.log`;
    link.click();
    URL.revokeObjectURL(url);
  }

  const canWrite = app.permissions.includes("console");
  const canSend = canWrite && logs.connection === "live" && isUp(app.status);

  return (
    <>
      <section className="term flex flex-col overflow-hidden p-0" aria-label="Console">
        <div className="term-bar">
          <div className="flex flex-wrap items-center gap-2.5">
            {paused ? (
              <span className="lv-warn flex items-center gap-1.5 font-medium">
                <span className="dot" />
                Paused{pendingCount > 0 ? ` · ${pendingCount} new lines` : ""}
              </span>
            ) : logs.connection === "live" ? (
              <span className="lv-ok flex items-center gap-1.5 font-medium">
                <span className="dot pulse" />
                Live
              </span>
            ) : (
              <span className="lv-dbg flex items-center gap-1.5 font-medium">
                <span className="spin" style={{ width: 10, height: 10 }} />
                {logs.connection === "connecting" ? "Connecting…" : "Reconnecting…"}
              </span>
            )}
            <span className="t" aria-hidden="true">
              |
            </span>
            <fieldset className="term-group flex gap-1 border-0 p-0" aria-label="Log level">
              {LEVELS.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  className="term-level"
                  aria-pressed={level === item.value}
                  onClick={() => setLevel(item.value)}
                >
                  {item.label}
                </button>
              ))}
            </fieldset>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <label className="term-search">
              <Search size={14} strokeWidth={1.7} aria-hidden="true" />
              <span className="sr-only">Filter log lines</span>
              <input
                type="search"
                placeholder="Filter lines…"
                className="w-[150px]"
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
              />
            </label>
            <Button
              size="sm"
              className="term-btn"
              onClick={() => setPaused(paused ? null : logs.lines)}
            >
              {paused ? <Play strokeWidth={1.7} /> : <Pause strokeWidth={1.7} />}
              {paused ? "Resume" : "Pause"}
            </Button>
            <Button
              size="sm"
              className="term-btn"
              onClick={() => {
                logs.clear();
                setPaused(null);
              }}
            >
              <Trash2 strokeWidth={1.7} />
              Clear
            </Button>
            <Button
              size="sm"
              className="term-btn"
              onClick={download}
              disabled={source.length === 0}
            >
              <Download strokeWidth={1.7} />
              Download
            </Button>
          </div>
        </div>

        <div
          ref={bodyRef}
          className="h-[min(520px,calc(100dvh-360px))] min-h-[280px] overflow-y-auto"
          style={{ padding: "12px 16px", whiteSpace: "pre-wrap", wordBreak: "break-word" }}
          role="log"
          aria-live="off"
        >
          {logs.lastError ? <div className="lv-err">{logs.lastError}</div> : null}
          {shown.length === 0 ? (
            <div className="t">
              {source.length === 0 ? "No output yet." : "No lines match these filters."}
            </div>
          ) : (
            shown.map((line) => <LogLine key={line.id} line={line} utc={utc} />)
          )}
        </div>

        <form className="term-foot" onSubmit={submit}>
          <span className="lv-ac font-medium" aria-hidden="true">
            &gt;
          </span>
          <label className="min-w-0 flex-1">
            <span className="sr-only">Command to send to stdin</span>
            <input
              type="text"
              className="term-stdin"
              autoComplete="off"
              spellCheck={false}
              disabled={!canSend}
              placeholder={
                !canWrite
                  ? "You do not have access to the console of this app"
                  : canSend
                    ? "Send a command to the process (stdin)…  ↑ history"
                    : "The app must be running to accept input"
              }
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "ArrowUp") {
                  event.preventDefault();
                  browseHistory(-1);
                } else if (event.key === "ArrowDown") {
                  event.preventDefault();
                  browseHistory(1);
                }
              }}
            />
          </label>
          <span className="term-hint max-sm:hidden">Enter to send</span>
          <Button type="submit" size="sm" variant="pri" disabled={!canSend || !input.trim()}>
            Send
          </Button>
        </form>
      </section>

      <div className="faint flex flex-wrap items-center gap-4" style={{ fontSize: 12 }}>
        <span className="flex items-center gap-1.5">
          <span className="dot" style={{ color: isUp(app.status) ? "var(--ok)" : "var(--off)" }} />
          Container <span className="mono">{app.containerName}</span>
        </span>
        <span>Showing the last {logs.lines.length.toLocaleString()} lines (max 2 000)</span>
        <span className="flex items-center gap-1.5">
          <Switch checked={autoScroll} onChange={setAutoScroll} label="Auto-scroll" />
          Auto-scroll
        </span>
        <span className="flex items-center gap-1.5">
          <Switch checked={utc} onChange={setUtc} label="Show timestamps in UTC" />
          UTC
        </span>
      </div>
    </>
  );
}
