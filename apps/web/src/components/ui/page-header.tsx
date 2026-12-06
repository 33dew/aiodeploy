import type { ReactNode } from "react";

export function PageHeader({
  title,
  subtitle,
  actions,
  mono,
}: {
  title: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
  mono?: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className={mono ? "h1 font-mono" : "h1"}>{title}</h1>
        {subtitle ? (
          <div className="muted flex flex-wrap items-center gap-2.5">{subtitle}</div>
        ) : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}
