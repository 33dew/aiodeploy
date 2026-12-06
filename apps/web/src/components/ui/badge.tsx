import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type Tone = "run" | "stop" | "dep" | "err" | "ac" | "info";

export function Badge({
  tone,
  indicator = "dot",
  large,
  className,
  children,
}: {
  tone: Tone;
  indicator?: "dot" | "pulse" | "spin" | "none";
  large?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span className={cn("badge", `st-${tone}`, large && "lg", className)}>
      {indicator === "spin" ? <span className="spin" style={{ width: 10, height: 10 }} /> : null}
      {indicator === "dot" || indicator === "pulse" ? (
        <span className={cn("dot", indicator === "pulse" && "pulse")} />
      ) : null}
      {children}
    </span>
  );
}
