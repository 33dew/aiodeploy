import type { PublicUser } from "@aiodeploy/shared";
import { useQuery } from "@tanstack/react-query";
import { Link, useRouterState } from "@tanstack/react-router";
import { ChevronRight, X } from "lucide-react";
import { avatarColor, initials } from "@/lib/format";
import { serverHealth } from "@/lib/health";
import { serverStatsQuery } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { LogoMark } from "./logo";
import { isActive, navItemsFor } from "./nav-items";
import { Button } from "./ui/button";
import { UpdateNotice } from "./update-card";

export function Sidebar({ user, onClose }: { user: PublicUser; onClose?: () => void }) {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const stats = useQuery(serverStatsQuery);
  const health = serverHealth(stats.data?.stats, stats.isError);

  return (
    <nav
      aria-label="Main"
      className="flex h-full w-full flex-col gap-[18px] border-r bg-s1 px-3 py-3.5"
    >
      <div className="flex items-center justify-between px-1.5 py-0.5">
        <Link to="/" className="flex items-center gap-[9px] text-tx hover:no-underline">
          <LogoMark />
          <span style={{ fontWeight: 650, fontSize: 14.5, letterSpacing: "-0.02em" }}>
            aiodeploy
          </span>
        </Link>
        {onClose ? (
          <Button variant="ghost" icon aria-label="Close menu" onClick={onClose}>
            <X strokeWidth={1.7} />
          </Button>
        ) : stats.data ? (
          <span className="tag mono" style={{ fontSize: 10.5 }}>
            v{stats.data.version}
          </span>
        ) : null}
      </div>

      <Link
        to="/server"
        className="flex items-center gap-2.5 rounded-lg border bg-s2 px-2.5 py-2 text-tx hover:no-underline"
      >
        <span className="dot" style={{ color: health.color }} />
        <span className="flex min-w-0 flex-1 flex-col gap-px">
          <span className="trunc font-medium" style={{ fontSize: 12.5 }}>
            {stats.data?.stats.hostname ?? "Server"}
          </span>
          <span className="mono faint trunc" style={{ fontSize: 11 }}>
            {stats.data?.stats.ip ?? health.label}
          </span>
        </span>
        <ChevronRight size={14} strokeWidth={1.7} className="faint" aria-hidden="true" />
      </Link>

      <div className="flex flex-col gap-0.5">
        {navItemsFor(user.role).map((item) => (
          <Link
            key={item.to}
            to={item.to}
            className={cn("navlink", isActive(item, pathname) && "on")}
            aria-current={isActive(item, pathname) ? "page" : undefined}
          >
            <item.icon size={16} strokeWidth={1.7} aria-hidden="true" />
            <span className="flex-1">{item.label}</span>
          </Link>
        ))}
      </div>

      <div className="flex-1" />

      <UpdateNotice />

      <Link
        to="/account"
        className={cn(
          "flex items-center gap-2.5 rounded-lg border p-2 text-tx hover:no-underline",
          pathname.startsWith("/account") ? "bg-s3" : "hover:bg-s2",
        )}
      >
        <span className="avatar" style={{ background: avatarColor(user.username) }}>
          {initials(user.username)}
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-px">
          <span className="trunc font-medium" style={{ fontSize: 12.5 }}>
            {user.username}
          </span>
          <span className="faint capitalize" style={{ fontSize: 11.5 }}>
            {user.role}
          </span>
        </span>
        <ChevronRight size={14} strokeWidth={1.7} className="faint" aria-hidden="true" />
      </Link>
    </nav>
  );
}
