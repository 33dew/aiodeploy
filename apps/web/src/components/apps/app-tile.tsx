import type { AppTemplate } from "@aiodeploy/shared";
import { TEMPLATES } from "@/lib/apps";
import { cn } from "@/lib/utils";

export function AppTile({
  template,
  size = 32,
  className,
}: {
  template: AppTemplate;
  size?: number;
  className?: string;
}) {
  const Icon = TEMPLATES[template].icon;
  return (
    <span
      className={cn("tile", className)}
      style={{ width: size, height: size, borderRadius: size > 36 ? 11 : size < 30 ? 7 : 8 }}
    >
      <Icon size={size > 36 ? 20 : size < 30 ? 14 : 16} strokeWidth={1.7} aria-hidden="true" />
    </span>
  );
}
