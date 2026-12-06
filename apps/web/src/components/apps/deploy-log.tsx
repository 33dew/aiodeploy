import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

function lineClass(text: string): string | undefined {
  if (text.startsWith("✓")) return "lv-ok";
  if (text.startsWith("✕")) return "lv-err";
  if (/^(Reconcile|Docker)/.test(text)) return "lv-dbg";
  return undefined;
}

export function DeployLog({
  log,
  live,
  className,
}: {
  log: string;
  live?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const lines = log
    ? log.split("\n").map((line, position) => {
        const space = line.indexOf(" ");
        return {
          id: position,
          time: space > 0 ? line.slice(0, space) : "",
          text: space > 0 ? line.slice(space + 1) : line,
        };
      })
    : [];

  useEffect(() => {
    const element = ref.current;
    if (element && live && lines.length > 0) {
      element.scrollTop = element.scrollHeight;
    }
  }, [live, lines.length]);

  return (
    <div
      ref={ref}
      className={cn("term max-h-[360px] overflow-y-auto", className)}
      style={{ padding: "12px 16px", fontSize: 12 }}
    >
      {lines.length === 0 ? <div className="t">Waiting for output…</div> : null}
      {lines.map((line) => (
        <div key={line.id} className="flex gap-3">
          <span className="t flex-none">{line.time}</span>
          <span className={cn("min-w-0", lineClass(line.text))}>{line.text}</span>
        </div>
      ))}
      {live ? (
        <div className="flex gap-3">
          <span className="t flex-none">{"     "}</span>
          <span className="spin" style={{ width: 10, height: 10, marginTop: 4 }} />
        </div>
      ) : null}
    </div>
  );
}
