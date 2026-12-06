import type { ReactNode } from "react";
import { LogoMark } from "./logo";

export function AuthLayout({
  step,
  title,
  description,
  children,
}: {
  step: string;
  title: string;
  description: ReactNode;
  children: ReactNode;
}) {
  return (
    <main className="flex min-h-full flex-col items-center gap-9 bg-bg px-5 py-14">
      <div className="flex items-center gap-2.5">
        <LogoMark size={30} />
        <span style={{ fontWeight: 650, fontSize: 18, letterSpacing: "-0.02em" }}>aiodeploy</span>
        <span className="tag mono">{window.location.host}</span>
      </div>
      <section className="card flex w-full max-w-[380px] flex-col gap-5 p-7">
        <div className="flex flex-col gap-1">
          <span className="label">{step}</span>
          <h1 className="h1">{title}</h1>
          <span className="muted">{description}</span>
        </div>
        {children}
      </section>
    </main>
  );
}
