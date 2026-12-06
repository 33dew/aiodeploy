import type { DatabaseEngine } from "@aiodeploy/shared";
import { ENGINE_VIEWS } from "@/lib/databases";
import { cn } from "@/lib/utils";

export function DatabaseTile({ engine, size = 34 }: { engine: DatabaseEngine; size?: number }) {
  const view = ENGINE_VIEWS[engine];
  return (
    <span
      className={cn("mg", view.className)}
      style={{
        width: size,
        height: size,
        borderRadius: size > 36 ? 11 : 8,
        fontSize: size > 36 ? 13 : 12,
      }}
      aria-hidden="true"
    >
      {view.monogram}
    </span>
  );
}
