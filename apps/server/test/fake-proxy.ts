import type { ServerAddresses } from "@aiodeploy/shared";
import type { CaddyClient, CaddyConfig } from "../src/services/caddy.ts";
import type { CertResult, DnsResult, DomainProbe } from "../src/services/domain-checks.ts";

export type FakeCaddy = CaddyClient & {
  loaded: CaddyConfig[];
  current: CaddyConfig | null;
  failing: string | null;
};

export function createFakeCaddy(): FakeCaddy {
  const caddy: FakeCaddy = {
    loaded: [],
    current: null,
    failing: null,
    async load(config) {
      if (caddy.failing) {
        throw new Error(caddy.failing);
      }
      caddy.loaded.push(config);
      caddy.current = structuredClone(config);
    },
    async config() {
      if (caddy.failing) {
        throw new Error(caddy.failing);
      }
      return caddy.current;
    },
  };
  return caddy;
}

export type FakeProbe = DomainProbe & {
  records: Map<string, string[]>;
  certs: Map<string, CertResult>;
  caaErrors: Map<string, string>;
};

export const SERVER_ADDRESSES: ServerAddresses = { ipv4: ["203.0.113.24"], ipv6: [] };

export function createFakeProbe(): FakeProbe {
  const probe: FakeProbe = {
    records: new Map(),
    certs: new Map(),
    caaErrors: new Map(),
    async dns(hostname, expected): Promise<DnsResult> {
      const addresses = probe.records.get(hostname) ?? [];
      if (addresses.length === 0) {
        return { status: "missing", addresses, error: null };
      }
      const ok = addresses.every((address) => expected.ipv4.includes(address));
      return { status: ok ? "ok" : "mismatch", addresses, error: null };
    },
    async caa(hostname) {
      return probe.caaErrors.get(hostname) ?? null;
    },
    async certificate(hostname) {
      return (
        probe.certs.get(hostname) ?? {
          status: "pending",
          issuer: null,
          expiresAt: null,
          error: null,
        }
      );
    },
  };
  return probe;
}
