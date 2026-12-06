import type { ReactNode } from "react";

export function SettingsRow({
  title,
  description,
  children,
}: {
  title: string;
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="settings-row">
      <div className="settings-label">
        <h2 className="h2">{title}</h2>
        {description ? (
          <span className="faint" style={{ fontSize: 12.5 }}>
            {description}
          </span>
        ) : null}
      </div>
      <div className="settings-body">{children}</div>
    </div>
  );
}
