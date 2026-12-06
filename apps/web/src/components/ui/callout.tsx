import { AlertTriangle, Info } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function Callout({
  tone = "info",
  children,
  className,
}: {
  tone?: "info" | "warn" | "err";
  children: ReactNode;
  className?: string;
}) {
  const Icon = tone === "info" ? Info : AlertTriangle;
  const color = tone === "err" ? "var(--err)" : tone === "warn" ? "var(--warn)" : "var(--ac2)";
  return (
    <div
      role={tone === "err" ? "alert" : undefined}
      className={cn("callout items-center", tone, className)}
      style={{ fontSize: 12.5 }}
    >
      <Icon size={14} strokeWidth={1.7} style={{ color, flex: "none" }} aria-hidden="true" />
      <span>{children}</span>
    </div>
  );
}
