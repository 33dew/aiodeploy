import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Plus, Search } from "lucide-react";
import { formatPercent } from "@/lib/format";
import { memoryPercent, serverHealth } from "@/lib/health";
import { serverStatsQuery } from "@/lib/queries";
import { useIsManager } from "./current-user";
import { buttonClass } from "./ui/button";

export function Topbar({ crumbs, onSearch }: { crumbs: string[]; onSearch: () => void }) {
  const manager = useIsManager();
  const stats = useQuery(serverStatsQuery);
  const health = serverHealth(stats.data?.stats, stats.isError);

  return (
    <header className="flex min-h-14 flex-wrap items-center gap-x-4 gap-y-3 border-b bg-bg px-5 py-2.5">
      <nav aria-label="Breadcrumb" className="flex flex-[1_1_220px] items-center gap-1.5">
        {crumbs.map((crumb, index) => (
          <span key={crumb} className="flex items-center gap-1.5">
            {index > 0 ? (
              <span className="faint" aria-hidden="true">
                /
              </span>
            ) : null}
            <span className={index === crumbs.length - 1 ? undefined : "faint"}>{crumb}</span>
          </span>
        ))}
      </nav>

      <button
        type="button"
        onClick={onSearch}
        className="flex h-[34px] min-w-[180px] flex-[0_1_380px] cursor-pointer items-center gap-2 rounded-lg border border-bd2 bg-s1 pr-2 pl-[11px] text-tx3"
      >
        <Search size={14} strokeWidth={1.7} aria-hidden="true" />
        <span className="trunc flex-1 text-left">Search pages, run a command…</span>
        <span className="kbd">⌘K</span>
      </button>

      <div className="flex items-center gap-2">
        <Link
          to="/server"
          className="flex h-8 items-center gap-2 rounded-[7px] border px-2.5 text-tx2 hover:no-underline max-md:hidden"
          style={{ fontSize: 12.5 }}
        >
          <span className="dot pulse" style={{ color: health.color }} />
          <span>{health.label}</span>
          {stats.data ? (
            <span className="mono faint" style={{ fontSize: 11.5 }}>
              CPU {formatPercent(stats.data.stats.cpu.percent)} · RAM{" "}
              {formatPercent(memoryPercent(stats.data.stats))}
            </span>
          ) : null}
        </Link>
        {manager ? (
          <Link to="/apps/new" className={buttonClass({ variant: "pri" })}>
            <Plus strokeWidth={2} />
            New app
          </Link>
        ) : null}
      </div>
    </header>
  );
}
