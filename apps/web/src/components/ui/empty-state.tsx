import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export function EmptyState({
  icon: Icon,
  title,
  description,
  children,
}: {
  icon: LucideIcon;
  title: string;
  description: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-3 px-3 py-7 text-center">
      <span className="inline-flex size-14 items-center justify-center rounded-[14px] border border-bd2 bg-s2 text-ac2">
        <Icon size={26} strokeWidth={1.7} aria-hidden="true" />
      </span>
      <span className="font-semibold" style={{ fontSize: 15 }}>
        {title}
      </span>
      <span className="muted max-w-[300px]">{description}</span>
      {children ? <div className="flex flex-wrap justify-center gap-2">{children}</div> : null}
    </div>
  );
}
