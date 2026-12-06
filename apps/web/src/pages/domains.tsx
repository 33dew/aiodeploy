import type { DomainResponse, DomainSummary } from "@aiodeploy/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Globe, RefreshCw } from "lucide-react";
import {
  CertBadge,
  DnsBadge,
  DomainTile,
  domainState,
  domainSubtitle,
  ProxyCallout,
} from "@/components/domains/domain-status";
import { Button, buttonClass } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/form-errors";
import { domainsQuery } from "@/lib/queries";

export function DomainsPage() {
  const query = useQuery(domainsQuery);
  const data = query.data;
  const active = data?.domains.filter((domain) => domainState(domain) === "active").length ?? 0;
  const addresses = data ? [...data.addresses.ipv4, ...data.addresses.ipv6] : [];

  return (
    <>
      <PageHeader
        title="Domains"
        subtitle={
          data ? (
            <>
              <span>
                {data.domains.length} {data.domains.length === 1 ? "domain" : "domains"} · {active}{" "}
                with HTTPS
              </span>
              {addresses.length > 0 ? (
                <span className="mono faint">Server IP {addresses.join(", ")}</span>
              ) : null}
            </>
          ) : undefined
        }
      />

      {data ? <ProxyCallout proxy={data.proxy} /> : null}
      {query.isError ? <Callout tone="err">Could not load domains.</Callout> : null}

      {data && data.domains.length > 0 ? (
        <section className="card overflow-x-auto">
          <table className="tbl" style={{ minWidth: 760 }}>
            <thead>
              <tr>
                <th>Domain</th>
                <th>Points to</th>
                <th>Status</th>
                <th>Certificate</th>
                <th style={{ width: 130 }} />
              </tr>
            </thead>
            <tbody>
              {data.domains.map((domain) => (
                <DomainRow key={domain.id} domain={domain} />
              ))}
            </tbody>
          </table>
        </section>
      ) : data ? (
        <section className="card">
          <EmptyState
            icon={Globe}
            title="No domains yet"
            description="Open an app and add a domain in its Domains tab. HTTPS is set up automatically."
          >
            <Link to="/apps" className={buttonClass({ variant: "pri" })}>
              Go to apps
            </Link>
          </EmptyState>
        </section>
      ) : null}
    </>
  );
}

function DomainRow({ domain }: { domain: DomainSummary }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const state = domainState(domain);
  const check = useMutation({
    mutationFn: () => api<DomainResponse>(`/domains/${domain.id}/check`, { method: "POST" }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["domains"] }),
    onError: (failure) =>
      toast.show({ tone: "err", title: "Check failed", description: errorMessage(failure) }),
  });

  return (
    <tr>
      <td>
        <span className="flex min-w-0 items-center gap-3">
          <DomainTile state={state} />
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="mono trunc font-medium">{domain.hostname}</span>
            <span className="faint trunc" style={{ fontSize: 12 }}>
              {state === "error" && domain.certificate.error
                ? domain.certificate.error
                : domainSubtitle(domain)}
            </span>
          </span>
        </span>
      </td>
      <td>
        {domain.kind === "panel" ? (
          <span className="tag">aiodeploy panel</span>
        ) : domain.appId ? (
          <span className="flex flex-col gap-0.5">
            <Link to="/apps/$appId/domains" params={{ appId: domain.appId }}>
              {domain.appName}
            </Link>
            <span className="mono faint" style={{ fontSize: 11.5 }}>
              {domain.target ?? "no port"}
            </span>
          </span>
        ) : null}
      </td>
      <td>
        <span className="flex flex-wrap gap-1.5">
          <DnsBadge domain={domain} />
          <CertBadge domain={domain} />
        </span>
      </td>
      <td className="faint whitespace-nowrap">
        {domain.certificate.expiresAt && domain.certificate.status === "active"
          ? `until ${new Date(domain.certificate.expiresAt).toLocaleDateString(undefined, { dateStyle: "medium" })}`
          : "—"}
      </td>
      <td className="text-right">
        <Button size="sm" onClick={() => check.mutate()} disabled={check.isPending}>
          <RefreshCw strokeWidth={1.7} className={check.isPending ? "animate-spin" : undefined} />
          Check
        </Button>
      </td>
    </tr>
  );
}
