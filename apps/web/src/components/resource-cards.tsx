import type { ServerStats } from "@aiodeploy/shared";
import type { ReactNode } from "react";
import { formatBytes, formatPercent, formatRate, splitBytes } from "@/lib/format";
import { memoryPercent } from "@/lib/health";
import { Sparkline } from "./ui/sparkline";

function ResourceCard({
  label,
  aside,
  value,
  sub,
  children,
}: {
  label: string;
  aside: ReactNode;
  value: ReactNode;
  sub: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="card card-b flex flex-col gap-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="label">{label}</span>
        <span className="mono faint trunc" style={{ fontSize: 11 }}>
          {aside}
        </span>
      </div>
      <div className="flex flex-wrap items-baseline gap-x-1.5">
        <span style={{ fontSize: 26, fontWeight: 600, letterSpacing: "-0.02em" }}>{value}</span>
        <span className="faint">{sub}</span>
      </div>
      {children}
    </div>
  );
}

export function ResourceCardsSkeleton() {
  return (
    <section className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-4">
      {["cpu", "memory", "disk", "network"].map((key) => (
        <div key={key} className="card card-b flex flex-col gap-3">
          <span className="skel" style={{ height: 11, width: "30%" }} />
          <span className="skel" style={{ height: 26, width: "55%" }} />
          <span className="skel" style={{ height: 44 }} />
        </div>
      ))}
    </section>
  );
}

function barColor(percent: number): string {
  if (percent > 90) return "var(--err)";
  if (percent > 75) return "var(--warn)";
  return "var(--ac)";
}

export function ResourceCards({ stats }: { stats: ServerStats }) {
  const memory = splitBytes(stats.memory.usedBytes, 2);
  const diskPercent = stats.disk ? (stats.disk.usedBytes / stats.disk.totalBytes) * 100 : 0;
  const disk = stats.disk ? splitBytes(stats.disk.usedBytes) : null;
  const rx = stats.network ? formatRate(stats.network.rxBytesPerSec) : null;
  const tx = stats.network ? formatRate(stats.network.txBytesPerSec) : null;

  return (
    <section
      aria-label="Server resources"
      className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-4"
    >
      <ResourceCard
        label="CPU"
        aside={`${stats.cpu.cores} vCPU`}
        value={formatPercent(stats.cpu.percent)}
        sub={`load ${stats.cpu.load.map((value) => value.toFixed(2)).join(" ")}`}
      >
        <Sparkline
          max={100}
          series={[{ values: stats.cpu.history, color: "var(--ac)", fill: "var(--acbg)" }]}
        />
      </ResourceCard>
      <ResourceCard
        label="Memory"
        aside={formatBytes(stats.memory.totalBytes, 2)}
        value={`${memory.value} ${memory.unit}`}
        sub={`${formatPercent(memoryPercent(stats))} used`}
      >
        <Sparkline
          max={100}
          series={[{ values: stats.memory.history, color: "var(--warn)", fill: "var(--warnbg)" }]}
        />
      </ResourceCard>
      <ResourceCard
        label="Disk"
        aside={stats.disk?.path ?? "n/a"}
        value={disk ? `${disk.value} ${disk.unit}` : "n/a"}
        sub={stats.disk ? `of ${formatBytes(stats.disk.totalBytes, 0)}` : ""}
      >
        <div className="mt-1.5 flex flex-col gap-2">
          <div className="bar" style={{ height: 8 }}>
            <i style={{ width: `${diskPercent}%`, background: barColor(diskPercent) }} />
          </div>
          <span className="faint" style={{ fontSize: 11.5 }}>
            {stats.disk
              ? `${formatBytes(stats.disk.totalBytes - stats.disk.usedBytes)} free · ${formatPercent(diskPercent)} used`
              : "Disk usage unavailable"}
          </span>
        </div>
      </ResourceCard>
      <ResourceCard
        label="Network"
        aside={stats.network?.interface ?? "n/a"}
        value={rx ? `↓ ${rx.value}` : "n/a"}
        sub={
          rx && tx ? (
            <>
              {rx.unit}{" "}
              <span className="muted" style={{ fontSize: 15, fontWeight: 600 }}>
                ↑ {tx.value}
              </span>{" "}
              {tx.unit}
            </>
          ) : (
            "Linux only"
          )
        }
      >
        {stats.network ? (
          <Sparkline
            series={[
              { values: stats.network.rxHistory, color: "var(--info)" },
              { values: stats.network.txHistory, color: "var(--tx3)", dashed: true },
            ]}
          />
        ) : (
          <div style={{ height: 44 }} />
        )}
      </ResourceCard>
    </section>
  );
}

export function ResourceBars({ stats }: { stats: ServerStats }) {
  const mem = memoryPercent(stats);
  const disk = stats.disk ? (stats.disk.usedBytes / stats.disk.totalBytes) * 100 : null;
  const items = [
    {
      label: "CPU",
      total: `${stats.cpu.cores} vCPU`,
      value: formatPercent(stats.cpu.percent),
      sub: `load ${stats.cpu.load[0].toFixed(2)}`,
      percent: stats.cpu.percent,
    },
    {
      label: "Memory",
      total: formatBytes(stats.memory.totalBytes, 2),
      value: formatBytes(stats.memory.usedBytes, 2),
      sub: `${formatPercent(mem)} used`,
      percent: mem,
    },
    {
      label: "Disk",
      total: stats.disk ? formatBytes(stats.disk.totalBytes, 0) : "n/a",
      value: stats.disk ? formatBytes(stats.disk.usedBytes) : "n/a",
      sub: disk === null ? "" : `${formatPercent(disk)} used`,
      percent: disk ?? 0,
    },
  ];
  return (
    <section
      aria-label="Resources"
      className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-4"
    >
      {items.map((item) => (
        <div key={item.label} className="card card-b flex flex-col gap-2.5">
          <div className="flex items-center justify-between">
            <span className="label">{item.label}</span>
            <span className="mono faint" style={{ fontSize: 11 }}>
              {item.total}
            </span>
          </div>
          <div className="flex items-baseline gap-1.5">
            <span style={{ fontSize: 22, fontWeight: 600 }}>{item.value}</span>
            <span className="faint">{item.sub}</span>
          </div>
          <div className="bar">
            <i style={{ width: `${item.percent}%`, background: barColor(item.percent) }} />
          </div>
        </div>
      ))}
    </section>
  );
}
