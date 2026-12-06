import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useIsManager } from "@/components/current-user";
import { ResourceBars } from "@/components/resource-cards";
import { Callout } from "@/components/ui/callout";
import { PageHeader } from "@/components/ui/page-header";
import { UpdateCard } from "@/components/update-card";
import { describeEvent } from "@/lib/activity";
import { formatDateTime, formatRelative, formatUptime } from "@/lib/format";
import { auditQuery, serverNetworkQuery, serverStatsQuery } from "@/lib/queries";

export function ServerPage() {
  const stats = useQuery(serverStatsQuery);
  const manager = useIsManager();
  const audit = useQuery({ ...auditQuery(100), enabled: manager });
  const network = useQuery(serverNetworkQuery).data;
  const [user, setUser] = useState("all");
  const server = stats.data?.stats;

  const users = useMemo(() => {
    const names = new Set<string>();
    for (const event of audit.data?.events ?? []) {
      if (event.username) {
        names.add(event.username);
      }
    }
    return [...names].sort();
  }, [audit.data]);

  const events = (audit.data?.events ?? []).filter(
    (event) => user === "all" || event.username === user,
  );

  return (
    <>
      <PageHeader
        mono
        title={server?.hostname ?? "Server"}
        subtitle={
          server ? (
            <span>
              {server.os} · kernel {server.kernel} · {formatUptime(server.uptimeSeconds)}
            </span>
          ) : null
        }
      />

      {stats.isError ? <Callout tone="err">Could not load server stats.</Callout> : null}
      {server ? <ResourceBars stats={server} /> : null}

      <div className="split">
        <div className="main">
          {manager ? (
            <section className="card">
              <div className="card-h">
                <h2 className="h2">Audit log</h2>
                <select
                  className="input w-auto"
                  style={{ height: 28, fontSize: 12.5 }}
                  aria-label="Filter by user"
                  value={user}
                  onChange={(event) => setUser(event.target.value)}
                >
                  <option value="all">All users</option>
                  {users.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="overflow-x-auto">
                <table className="tbl" style={{ minWidth: 620 }}>
                  <thead>
                    <tr>
                      <th>When</th>
                      <th>Who</th>
                      <th>Action</th>
                      <th>IP</th>
                    </tr>
                  </thead>
                  <tbody>
                    {events.map((event) => (
                      <tr key={event.id}>
                        <td
                          className="faint whitespace-nowrap"
                          title={formatDateTime(event.createdAt)}
                        >
                          {formatRelative(event.createdAt)}
                        </td>
                        <td>{event.username ?? <span className="faint">—</span>}</td>
                        <td>{describeEvent(event).text}</td>
                        <td className="mono faint">{event.ip ?? "—"}</td>
                      </tr>
                    ))}
                    {audit.data && events.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="faint text-center">
                          No events
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
            </section>
          ) : (
            <section className="card card-b faint">The audit log is visible to admins.</section>
          )}
        </div>

        <aside className="side">
          {manager ? <UpdateCard /> : null}
          <section className="card card-b">
            <dl className="kv">
              <dt>Public IP</dt>
              <dd className="mono" style={{ fontSize: 12 }}>
                {network?.addresses.ipv4[0] ?? server?.ip ?? "—"}
              </dd>
              {network?.addresses.ipv6[0] ? (
                <>
                  <dt>IPv6</dt>
                  <dd className="mono wrap-any" style={{ fontSize: 12 }}>
                    {network.addresses.ipv6[0]}
                  </dd>
                </>
              ) : null}
              <dt>Panel URL</dt>
              <dd className="mono wrap-any" style={{ fontSize: 12 }}>
                {network?.panelDomain ?? window.location.host}
              </dd>
              <dt>Proxy</dt>
              <dd>
                {network ? (
                  <span className={network.proxy.available ? "badge st-run" : "badge st-stop"}>
                    <span className="dot" />
                    {network.proxy.available ? "Caddy connected" : "Caddy offline"}
                  </span>
                ) : (
                  "—"
                )}
              </dd>
              <dt>Timezone</dt>
              <dd>{server?.timezone ?? "—"}</dd>
              {manager ? null : (
                <>
                  <dt>Panel version</dt>
                  <dd className="mono" style={{ fontSize: 12 }}>
                    {stats.data ? `v${stats.data.version}` : "—"}
                  </dd>
                </>
              )}
            </dl>
          </section>
          <section className="card card-b flex flex-col gap-1.5">
            <h2 className="h2">Ports & firewall</h2>
            <span className="faint" style={{ fontSize: 12.5 }}>
              App ports are assigned from 20000–29999 and bound to 127.0.0.1. Only Caddy is exposed
              on ports 80 and 443. Change the panel domain with{" "}
              <span className="mono">aio domain</span> on the server.
            </span>
          </section>
        </aside>
      </div>
    </>
  );
}
