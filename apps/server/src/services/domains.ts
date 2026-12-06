import type { DomainSummary, ProxyStatus, ServerAddresses } from "@aiodeploy/shared";
import { and, asc, eq } from "drizzle-orm";
import type { Db } from "../db/index.ts";
import { apps, type DomainRow, domains, users } from "../db/schema.ts";
import { AppError } from "../lib/errors.ts";
import {
  buildCaddyConfig,
  type CaddyClient,
  type CaddyConfig,
  type ProxyPlan,
  sameConfig,
} from "./caddy.ts";
import type { DomainProbe } from "./domain-checks.ts";
import type { AddressResolver } from "./network.ts";
import { getPanelDomain } from "./panel.ts";

const MAX_DOMAINS_PER_APP = 20;
const RECHECK_PENDING_MS = 25_000;
const RECHECK_ACTIVE_MS = 6 * 60 * 60_000;
const STALLED_AFTER_MS = 15 * 60_000;

export type DomainServiceDeps = {
  db: Db;
  caddy: CaddyClient | null;
  adminListen: string;
  probe: DomainProbe;
  addresses: AddressResolver;
  panelUpstream: string;
  acmeEmail: string | undefined;
  log?: (message: string) => void;
};

type JoinedRow = {
  domain: DomainRow;
  appName: string | null;
  hostPort: number | null;
  createdBy: string | null;
};

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function panelUpstreamFor(host: string, port: number): string {
  const target = host === "0.0.0.0" || host === "::" || host === "" ? "127.0.0.1" : host;
  return target.includes(":") ? `[${target}]:${port}` : `${target}:${port}`;
}

export function createDomainService(deps: DomainServiceDeps) {
  const { db, caddy, probe, panelUpstream } = deps;
  const log = deps.log ?? console.log;
  let proxy: ProxyStatus = {
    available: false,
    error: caddy ? null : "Proxy integration is disabled",
    syncedAt: null,
  };
  let queue: Promise<void> = Promise.resolve();
  let checking = false;

  function selectRows() {
    return db
      .select({
        domain: domains,
        appName: apps.name,
        hostPort: apps.hostPort,
        createdBy: users.username,
      })
      .from(domains)
      .leftJoin(apps, eq(domains.appId, apps.id))
      .leftJoin(users, eq(domains.createdBy, users.id))
      .orderBy(asc(domains.kind), asc(domains.hostname));
  }

  function targetOf(row: JoinedRow): string | null {
    if (row.domain.kind === "panel") {
      return panelUpstream;
    }
    return row.hostPort ? `127.0.0.1:${row.hostPort}` : null;
  }

  function toSummary(row: JoinedRow): DomainSummary {
    const { domain } = row;
    return {
      id: domain.id,
      hostname: domain.hostname,
      kind: domain.kind,
      appId: domain.appId,
      appName: row.appName,
      target: targetOf(row),
      createdAt: domain.createdAt,
      createdBy: row.createdBy,
      dns: {
        status: domain.dnsStatus,
        addresses: domain.dnsAddresses,
        checkedAt: domain.dnsCheckedAt,
      },
      certificate: {
        status: domain.certStatus,
        issuer: domain.certIssuer,
        expiresAt: domain.certExpiresAt,
        error: domain.certError,
        checkedAt: domain.certCheckedAt,
      },
    };
  }

  function findRow(id: string, appId?: string): JoinedRow {
    const condition = appId
      ? and(eq(domains.id, id), eq(domains.appId, appId))
      : eq(domains.id, id);
    const row = selectRows().where(condition).get();
    if (!row) {
      throw new AppError(404, "domain_not_found", "Domain not found");
    }
    return row;
  }

  function plan(): ProxyPlan {
    const rows = selectRows().all();
    const routes = rows
      .map((row) => ({ hostname: row.domain.hostname, upstream: targetOf(row) }))
      .filter((route): route is { hostname: string; upstream: string } => route.upstream !== null);
    const hasPanelDomain = rows.some((row) => row.domain.kind === "panel");
    return {
      routes,
      fallbackUpstream: hasPanelDomain ? null : panelUpstream,
      acmeEmail: deps.acmeEmail,
    };
  }

  function desiredConfig(): CaddyConfig {
    return buildCaddyConfig(plan(), deps.adminListen);
  }

  function enqueue(task: (client: CaddyClient) => Promise<void>): Promise<void> {
    if (!caddy) {
      return Promise.resolve();
    }
    const run = queue.then(async () => {
      try {
        await task(caddy);
        proxy = { available: true, error: null, syncedAt: Date.now() };
      } catch (error) {
        if (proxy.available || proxy.error === null) {
          log(`Caddy sync failed: ${errorText(error)}`);
        }
        proxy = { available: false, error: errorText(error), syncedAt: proxy.syncedAt };
      }
    });
    queue = run;
    return run;
  }

  async function runCheck(id: string): Promise<void> {
    const row = db.select().from(domains).where(eq(domains.id, id)).get();
    if (!row) {
      return;
    }
    const now = Date.now();
    const dns = await probe.dns(row.hostname, await deps.addresses());
    const changes: Partial<DomainRow> = {
      dnsStatus: dns.status,
      dnsAddresses: dns.addresses,
      dnsCheckedAt: now,
    };
    if (!caddy || !proxy.available) {
      Object.assign(changes, {
        certStatus: "unknown",
        certError: caddy ? "The proxy (Caddy) is not reachable" : null,
        certCheckedAt: now,
      });
    } else {
      const cert = await probe.certificate(row.hostname);
      Object.assign(changes, {
        certStatus: cert.status,
        certIssuer: cert.issuer,
        certExpiresAt: cert.expiresAt,
        certError: cert.error,
        certCheckedAt: now,
      });
      if (cert.status === "pending" && dns.status === "ok") {
        const caa = await probe.caa(row.hostname);
        if (caa) {
          Object.assign(changes, { certStatus: "error", certError: caa });
        } else if (now - row.createdAt > STALLED_AFTER_MS) {
          Object.assign(changes, {
            certStatus: "error",
            certError:
              "No certificate after 15 minutes. Check that ports 80 and 443 are reachable and see the Caddy logs (journalctl -u caddy-api).",
          });
        }
      } else if (cert.status === "pending") {
        changes.certStatus = "unknown";
      }
    }
    db.update(domains).set(changes).where(eq(domains.id, id)).run();
  }

  function isDue(row: DomainRow, now: number): boolean {
    const checkedAt = Math.min(row.dnsCheckedAt ?? 0, row.certCheckedAt ?? 0);
    const settled = row.dnsStatus === "ok" && row.certStatus === "active";
    return now - checkedAt > (settled ? RECHECK_ACTIVE_MS : RECHECK_PENDING_MS);
  }

  function sync(): Promise<void> {
    return enqueue(async (client) => client.load(desiredConfig()));
  }

  function ensure(): Promise<void> {
    return enqueue(async (client) => {
      const desired = desiredConfig();
      const current = await client.config();
      if (!sameConfig(current, desired)) {
        await client.load(desired);
      }
    });
  }

  return {
    sync,
    ensure,

    list(appId?: string): DomainSummary[] {
      const query = selectRows();
      const rows = appId ? query.where(eq(domains.appId, appId)).all() : query.all();
      return rows.map(toSummary);
    },

    hostnamesByApp(): Map<string, string[]> {
      const map = new Map<string, string[]>();
      for (const row of db
        .select({ appId: domains.appId, hostname: domains.hostname })
        .from(domains)
        .orderBy(asc(domains.createdAt))
        .all()) {
        if (row.appId) {
          map.set(row.appId, [...(map.get(row.appId) ?? []), row.hostname]);
        }
      }
      return map;
    },

    proxyStatus(): ProxyStatus {
      return proxy;
    },

    addresses(): Promise<ServerAddresses> {
      return deps.addresses();
    },

    panelDomain(): string | null {
      return getPanelDomain(db);
    },

    async add(appId: string, hostname: string, userId: string): Promise<DomainSummary> {
      const app = db.select().from(apps).where(eq(apps.id, appId)).get();
      if (!app) {
        throw new AppError(404, "app_not_found", "App not found");
      }
      if (!app.hostPort) {
        throw new AppError(
          400,
          "app_has_no_port",
          "This app does not listen on a port, so a domain cannot be routed to it",
        );
      }
      const taken = db.select().from(domains).where(eq(domains.hostname, hostname)).get();
      if (taken) {
        throw new AppError(409, "domain_taken", `${hostname} is already in use on this server`);
      }
      const count = db.select().from(domains).where(eq(domains.appId, appId)).all().length;
      if (count >= MAX_DOMAINS_PER_APP) {
        throw new AppError(400, "too_many_domains", "This app already has too many domains");
      }
      const row = db
        .insert(domains)
        .values({ hostname, appId, kind: "app", createdBy: userId })
        .returning()
        .get();
      await sync();
      await runCheck(row.id).catch((error: unknown) =>
        log(`Domain check failed for ${hostname}: ${errorText(error)}`),
      );
      return toSummary(findRow(row.id));
    },

    async remove(appId: string, id: string): Promise<DomainSummary> {
      const row = findRow(id, appId);
      db.delete(domains).where(eq(domains.id, id)).run();
      await sync();
      return toSummary(row);
    },

    async check(id: string, appId?: string): Promise<DomainSummary> {
      findRow(id, appId);
      if (caddy && !proxy.available) {
        await ensure();
      }
      await runCheck(id);
      return toSummary(findRow(id));
    },

    async tick(): Promise<void> {
      if (checking) {
        return;
      }
      checking = true;
      try {
        await ensure();
        const now = Date.now();
        const due = db
          .select()
          .from(domains)
          .all()
          .filter((row) => isDue(row, now));
        for (const row of due) {
          await runCheck(row.id).catch((error: unknown) =>
            log(`Domain check failed for ${row.hostname}: ${errorText(error)}`),
          );
        }
      } finally {
        checking = false;
      }
    },
  };
}

export type DomainService = ReturnType<typeof createDomainService>;
