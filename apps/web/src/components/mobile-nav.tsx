import { useQuery } from "@tanstack/react-query";
import { Link, useRouterState } from "@tanstack/react-router";
import { Menu, Search } from "lucide-react";
import { formatPercent } from "@/lib/format";
import { serverHealth } from "@/lib/health";
import { serverStatsQuery } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { useCurrentUser } from "./current-user";
import { isActive, mobileTabsFor, titleFor } from "./nav-items";
import { Button } from "./ui/button";

export function MobileHeader({ onMenu, onSearch }: { onMenu: () => void; onSearch: () => void }) {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const stats = useQuery(serverStatsQuery);
  const health = serverHealth(stats.data?.stats, stats.isError);

  return (
    <header className="flex items-center justify-between gap-2 border-b bg-bg px-3 pt-3.5 pb-2.5">
      <Button variant="ghost" icon aria-label="Open menu" className="size-11!" onClick={onMenu}>
        <Menu size={20} strokeWidth={1.7} />
      </Button>
      <div className="flex min-w-0 flex-col items-center gap-px">
        <span className="font-semibold">{titleFor(pathname)}</span>
        <span className="faint flex items-center gap-1.5" style={{ fontSize: 11 }}>
          <span className="dot pulse" style={{ color: health.color, width: 6, height: 6 }} />
          <span className="trunc">
            {stats.data
              ? `${stats.data.stats.hostname} · CPU ${formatPercent(stats.data.stats.cpu.percent)}`
              : health.label}
          </span>
        </span>
      </div>
      <Button variant="ghost" icon aria-label="Search" className="size-11!" onClick={onSearch}>
        <Search size={20} strokeWidth={1.7} />
      </Button>
    </header>
  );
}

export function MobileTabBar() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const user = useCurrentUser();
  return (
    <nav
      aria-label="Primary"
      className="flex border-t bg-s1 pb-[max(18px,env(safe-area-inset-bottom))]"
    >
      {mobileTabsFor(user.role).map((item) => (
        <Link
          key={item.to}
          to={item.to}
          className={cn("tabbar-link", isActive(item, pathname) && "on")}
          aria-current={isActive(item, pathname) ? "page" : undefined}
        >
          <item.icon size={20} strokeWidth={1.7} aria-hidden="true" />
          {item.short}
        </Link>
      ))}
    </nav>
  );
}
