import { type DomainResponse, type DomainSummary, hostnameSchema } from "@aiodeploy/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Globe, RefreshCw, Trash2 } from "lucide-react";
import { type FormEvent, useState } from "react";
import { useCurrentApp } from "@/components/apps/app-context";
import {
  CertBadge,
  DnsBadge,
  DnsInstructions,
  DomainTile,
  domainState,
  domainSubtitle,
  IssuingSteps,
  ProxyCallout,
} from "@/components/domains/domain-status";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { endpointOf } from "@/lib/apps";
import { errorMessage } from "@/lib/form-errors";
import { appDomainsQuery } from "@/lib/queries";

export function AppDomainsPage() {
  const app = useCurrentApp();
  const queryClient = useQueryClient();
  const toast = useToast();
  const query = useQuery(appDomainsQuery(app.id));
  const [hostname, setHostname] = useState("");
  const [error, setError] = useState<string>();
  const [removing, setRemoving] = useState<DomainSummary | null>(null);

  function refresh() {
    void queryClient.invalidateQueries({ queryKey: ["apps", app.id] });
    void queryClient.invalidateQueries({ queryKey: ["domains"] });
  }

  const add = useMutation({
    mutationFn: (value: string) =>
      api<DomainResponse>(`/apps/${app.id}/domains`, {
        method: "POST",
        body: { hostname: value },
      }),
    onSuccess: ({ domain }) => {
      setHostname("");
      setError(undefined);
      refresh();
      toast.show({
        tone: "ok",
        title: `${domain.hostname} added`,
        description:
          domain.dns.status === "ok"
            ? "DNS already points here. The certificate is on its way."
            : "Point its DNS at this server to finish.",
      });
    },
    onError: (failure) => setError(errorMessage(failure)),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = hostnameSchema.safeParse(hostname);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Not a valid domain name");
      return;
    }
    add.mutate(parsed.data);
  }

  if (!app.hostPort) {
    return (
      <section className="card">
        <EmptyState
          icon={Globe}
          title="This app has no port"
          description="Domains route web traffic to the port an app listens on. Set an internal port in Settings to add one."
        />
      </section>
    );
  }

  const data = query.data;

  return (
    <>
      <form className="card card-b flex flex-wrap gap-2.5" onSubmit={submit} noValidate>
        <label className="field flex-[1_1_320px]">
          <span className="flabel">Add a domain</span>
          <input
            className="input mono"
            placeholder="app.yourdomain.com"
            value={hostname}
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            aria-invalid={error ? true : undefined}
            aria-describedby="domain-hint"
            onChange={(event) => {
              setHostname(event.target.value);
              setError(undefined);
            }}
          />
        </label>
        <Button
          type="submit"
          variant="pri"
          className="h-[34px] self-end"
          disabled={add.isPending || !hostname.trim()}
        >
          {add.isPending ? "Adding…" : "Add domain"}
        </Button>
        {error ? (
          <span className="field-error basis-full">{error}</span>
        ) : (
          <span id="domain-hint" className="hint basis-full">
            We’ll proxy it to <span className="mono">{endpointOf(app)}</span> and request a free
            Let’s Encrypt certificate once DNS points here.
          </span>
        )}
      </form>

      {data ? <ProxyCallout proxy={data.proxy} /> : null}
      {query.isError ? <Callout tone="err">Could not load domains.</Callout> : null}

      {data && data.domains.length > 0 ? (
        <section className="card overflow-hidden">
          {data.domains.map((domain, index) => (
            <DomainItem
              key={domain.id}
              appId={app.id}
              domain={domain}
              last={index === data.domains.length - 1}
              addresses={data.addresses}
              onRemove={() => setRemoving(domain)}
              onChecked={refresh}
            />
          ))}
        </section>
      ) : data ? (
        <section className="card">
          <EmptyState
            icon={Globe}
            title="No domains yet"
            description="Add a domain above. HTTPS is set up automatically once its DNS points at this server."
          />
        </section>
      ) : null}

      {removing ? (
        <RemoveDialog
          appId={app.id}
          domain={removing}
          onClose={() => setRemoving(null)}
          onRemoved={refresh}
        />
      ) : null}
    </>
  );
}

function DomainItem({
  appId,
  domain,
  last,
  addresses,
  onRemove,
  onChecked,
}: {
  appId: string;
  domain: DomainSummary;
  last: boolean;
  addresses: { ipv4: string[]; ipv6: string[] };
  onRemove: () => void;
  onChecked: () => void;
}) {
  const toast = useToast();
  const state = domainState(domain);
  const check = useMutation({
    mutationFn: () =>
      api<DomainResponse>(`/apps/${appId}/domains/${domain.id}/check`, { method: "POST" }),
    onSuccess: onChecked,
    onError: (failure) =>
      toast.show({ tone: "err", title: "Check failed", description: errorMessage(failure) }),
  });

  return (
    <div className={last ? undefined : "border-b"}>
      <div className="dom">
        <DomainTile state={state} />
        <div className="flex min-w-0 flex-[1_1_260px] flex-col gap-[3px]">
          {state === "active" ? (
            <a
              href={`https://${domain.hostname}`}
              target="_blank"
              rel="noreferrer"
              className="mono trunc font-medium text-tx"
              style={{ fontSize: 13.5 }}
            >
              {domain.hostname}
            </a>
          ) : (
            <span className="mono trunc font-medium" style={{ fontSize: 13.5 }}>
              {domain.hostname}
            </span>
          )}
          {state === "error" && domain.certificate.error ? (
            <span style={{ fontSize: 12, color: "var(--err)" }}>{domain.certificate.error}</span>
          ) : (
            <span className="faint" style={{ fontSize: 12 }}>
              {domainSubtitle(domain)}
            </span>
          )}
        </div>
        <span className="flex flex-wrap gap-1.5">
          <DnsBadge domain={domain} />
          <CertBadge domain={domain} />
        </span>
        <span className="flex gap-1">
          {state !== "active" ? (
            <Button size="sm" onClick={() => check.mutate()} disabled={check.isPending}>
              <RefreshCw
                strokeWidth={1.7}
                className={check.isPending ? "animate-spin" : undefined}
              />
              {state === "error" ? "Retry" : "Check again"}
            </Button>
          ) : null}
          <Button
            variant="ghost"
            size="sm"
            icon
            aria-label={`Remove ${domain.hostname}`}
            onClick={onRemove}
          >
            <Trash2 strokeWidth={1.7} />
          </Button>
        </span>
      </div>
      {state === "dns" ? (
        <div className="dom-extra">
          <DnsInstructions domain={domain} addresses={addresses} />
        </div>
      ) : null}
      {state === "issuing" ? (
        <div className="dom-extra">
          <IssuingSteps domain={domain} />
        </div>
      ) : null}
    </div>
  );
}

function RemoveDialog({
  appId,
  domain,
  onClose,
  onRemoved,
}: {
  appId: string;
  domain: DomainSummary;
  onClose: () => void;
  onRemoved: () => void;
}) {
  const toast = useToast();
  const remove = useMutation({
    mutationFn: () => api<void>(`/apps/${appId}/domains/${domain.id}`, { method: "DELETE" }),
    onSuccess: () => {
      onRemoved();
      onClose();
      toast.show({ tone: "ok", title: `${domain.hostname} removed` });
    },
  });

  return (
    <Dialog
      title={`Remove ${domain.hostname}?`}
      description="The domain stops routing to this app right away. You can add it again later."
      submitLabel={remove.isPending ? "Removing…" : "Remove domain"}
      danger
      busy={remove.isPending}
      error={remove.isError ? errorMessage(remove.error) : undefined}
      onSubmit={() => remove.mutate()}
      onClose={onClose}
    />
  );
}
