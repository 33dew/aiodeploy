import {
  type DomainSummary,
  type ProxyStatus,
  recordName,
  type ServerAddresses,
} from "@aiodeploy/shared";
import { AlertTriangle, Check, Copy, Globe, Lock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { formatRelative } from "@/lib/format";
import { useCopy } from "@/lib/use-copy";

export type DomainState = "active" | "issuing" | "dns" | "error" | "checking";

export function domainState(domain: DomainSummary): DomainState {
  if (domain.certificate.status === "active") {
    return "active";
  }
  if (domain.certificate.status === "error" || domain.dns.status === "error") {
    return "error";
  }
  if (domain.dns.status === "unknown") {
    return "checking";
  }
  if (domain.dns.status !== "ok") {
    return "dns";
  }
  return "issuing";
}

const TILE: Record<DomainState, { color: string; background: string }> = {
  active: { color: "var(--ok)", background: "var(--okbg)" },
  issuing: { color: "var(--warn)", background: "var(--warnbg)" },
  checking: { color: "var(--warn)", background: "var(--warnbg)" },
  dns: { color: "var(--off)", background: "var(--offbg)" },
  error: { color: "var(--err)", background: "var(--errbg)" },
};

export function DomainTile({ state }: { state: DomainState }) {
  return (
    <span
      className="tile"
      style={{ ...TILE[state], borderColor: "transparent" }}
      aria-hidden="true"
    >
      {state === "active" ? (
        <Lock strokeWidth={1.7} />
      ) : state === "issuing" || state === "checking" ? (
        <span className="spin" />
      ) : state === "error" ? (
        <AlertTriangle strokeWidth={1.7} />
      ) : (
        <Globe strokeWidth={1.7} />
      )}
    </span>
  );
}

export function DnsBadge({ domain }: { domain: DomainSummary }) {
  switch (domain.dns.status) {
    case "ok":
      return <Badge tone="run">DNS OK</Badge>;
    case "mismatch":
    case "missing":
      return <Badge tone="stop">DNS not pointing</Badge>;
    case "error":
      return <Badge tone="err">DNS error</Badge>;
    default:
      return (
        <Badge tone="dep" indicator="spin">
          Checking DNS
        </Badge>
      );
  }
}

export function CertBadge({ domain }: { domain: DomainSummary }) {
  switch (domain.certificate.status) {
    case "active":
      return <Badge tone="run">Active</Badge>;
    case "error":
      return <Badge tone="err">Error</Badge>;
    case "pending":
      return domain.dns.status === "ok" ? (
        <Badge tone="dep" indicator="spin">
          Issuing certificate
        </Badge>
      ) : null;
    default:
      return null;
  }
}

function formatDate(timestamp: number): string {
  return new Date(timestamp).toLocaleDateString(undefined, { dateStyle: "medium" });
}

export function domainSubtitle(domain: DomainSummary): string {
  const state = domainState(domain);
  if (state === "active") {
    const parts = ["HTTPS"];
    if (domain.certificate.expiresAt) {
      parts.push(`cert valid until ${formatDate(domain.certificate.expiresAt)}`);
    }
    if (domain.certificate.issuer) {
      parts.push(domain.certificate.issuer);
    }
    return parts.join(" · ");
  }
  if (state === "dns") {
    const checked = domain.dns.checkedAt
      ? `Last checked ${formatRelative(domain.dns.checkedAt)}`
      : "Not checked yet";
    const resolves =
      domain.dns.addresses.length > 0
        ? `resolves to ${domain.dns.addresses.join(", ")}`
        : "no A or AAAA record found";
    return `${checked} · ${resolves}`;
  }
  const by = domain.createdBy ? ` by ${domain.createdBy}` : "";
  return `Added ${formatRelative(domain.createdAt)}${by}`;
}

function CopyValue({ value, label }: { value: string; label: string }) {
  const copy = useCopy();
  return (
    <span className="mono flex items-center gap-1">
      {value}
      <Button
        variant="ghost"
        size="sm"
        icon
        aria-label={`Copy ${label}`}
        onClick={() => void copy(value, `${label} copied`)}
      >
        <Copy strokeWidth={1.7} />
      </Button>
    </span>
  );
}

export function DnsInstructions({
  domain,
  addresses,
}: {
  domain: DomainSummary;
  addresses: ServerAddresses;
}) {
  const name = recordName(domain.hostname);
  const records = [
    ...addresses.ipv4.map((value) => ({ type: "A", value })),
    ...addresses.ipv6.map((value) => ({ type: "AAAA", value })),
  ];

  if (records.length === 0) {
    return (
      <Callout tone="warn">
        We could not detect this server’s public IP address. Set{" "}
        <span className="mono">AIO_PUBLIC_IP</span> in{" "}
        <span className="mono">/etc/aiodeploy/aiodeploy.env</span> and point an A record for{" "}
        <span className="mono">{domain.hostname}</span> at it.
      </Callout>
    );
  }

  return (
    <div className="callout info flex-col items-stretch gap-3">
      <span className="font-medium">
        Add {records.length > 1 ? "these records" : "this record"} at your domain registrar
        (Cloudflare, OVH, home.pl…):
      </span>
      <div className="overflow-x-auto rounded-lg border bg-s1">
        <table className="tbl" style={{ minWidth: 420 }}>
          <thead>
            <tr>
              <th>Type</th>
              <th>Name / Host</th>
              <th>Value</th>
              <th>TTL</th>
            </tr>
          </thead>
          <tbody>
            {records.map((record) => (
              <tr key={`${record.type}-${record.value}`}>
                <td className="mono font-semibold">{record.type}</td>
                <td>
                  <CopyValue value={name} label="name" />
                </td>
                <td>
                  <CopyValue value={record.value} label="IP address" />
                </td>
                <td className="mono muted">Auto / 300</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <span className="muted" style={{ fontSize: 12.5 }}>
        Remove any other A or AAAA records for <span className="mono">{name}</span>. If you use
        Cloudflare, set the proxy to <b className="font-semibold">DNS only</b> until the certificate
        is issued. Changes usually show up within minutes, sometimes up to 24 h.
      </span>
    </div>
  );
}

function Step({ state, children }: { state: "done" | "active" | "todo"; children: string }) {
  return (
    <span className={state === "todo" ? "step faint" : "step"}>
      <i
        style={
          state === "done"
            ? { background: "var(--okbg)", color: "var(--ok)" }
            : state === "active"
              ? { background: "var(--warnbg)", color: "var(--warn)" }
              : { border: "1.5px dashed var(--bd2)" }
        }
      >
        {state === "done" ? <Check size={12} strokeWidth={2.2} /> : null}
        {state === "active" ? <span className="spin" style={{ width: 10, height: 10 }} /> : null}
      </i>
      {children}
    </span>
  );
}

export function IssuingSteps({ domain }: { domain: DomainSummary }) {
  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <Step state="done">{`DNS resolves to ${domain.dns.addresses.join(", ")}`}</Step>
      <span className="faint">—</span>
      <Step state="active">Waiting for Let’s Encrypt…</Step>
      <span className="faint">—</span>
      <Step state="todo">HTTPS live</Step>
    </div>
  );
}

export function ProxyCallout({ proxy }: { proxy: ProxyStatus }) {
  if (proxy.available) {
    return null;
  }
  if (proxy.error === "Proxy integration is disabled") {
    return (
      <Callout tone="info">
        Caddy integration is off on this machine (set <span className="mono">AIO_CADDY_URL</span> to
        enable it). Domains are saved but not routed.
      </Callout>
    );
  }
  return (
    <Callout tone="warn">
      Caddy is not reachable{proxy.error ? ` (${proxy.error})` : ""}. Domains are saved and go live
      as soon as it is running again: <span className="mono">systemctl status caddy-api</span>
    </Callout>
  );
}
