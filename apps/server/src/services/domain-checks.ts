import { Resolver } from "node:dns/promises";
import { checkServerIdentity, connect, type PeerCertificate } from "node:tls";
import type { CertStatus, DnsStatus, ServerAddresses } from "@aiodeploy/shared";

const DNS_SERVERS = ["1.1.1.1", "8.8.8.8", "9.9.9.9"];
const TLS_TIMEOUT_MS = 6000;
const ALLOWED_CAS = ["letsencrypt.org", "sectigo.com", "zerossl.com"];

export type DnsResult = { status: DnsStatus; addresses: string[]; error: string | null };

export type CertResult = {
  status: CertStatus;
  issuer: string | null;
  expiresAt: number | null;
  error: string | null;
};

export type DomainProbe = {
  dns(hostname: string, expected: ServerAddresses): Promise<DnsResult>;
  caa(hostname: string): Promise<string | null>;
  certificate(hostname: string): Promise<CertResult>;
};

function errorCode(error: unknown): string | undefined {
  return error && typeof error === "object" && "code" in error
    ? String((error as { code: unknown }).code)
    : undefined;
}

const EMPTY_CODES = new Set(["ENODATA", "ENOTFOUND", "ENONAME", "NXDOMAIN"]);

function createResolver(): Resolver {
  const resolver = new Resolver({ timeout: 3000, tries: 2 });
  resolver.setServers(DNS_SERVERS);
  return resolver;
}

async function resolveOrEmpty(task: () => Promise<string[]>): Promise<string[]> {
  try {
    return await task();
  } catch (error) {
    if (EMPTY_CODES.has(errorCode(error) ?? "")) {
      return [];
    }
    throw error;
  }
}

export function evaluateDns(ipv4: string[], ipv6: string[], expected: ServerAddresses): DnsStatus {
  if (ipv4.length === 0 && ipv6.length === 0) {
    return "missing";
  }
  const wrongV4 = ipv4.some((address) => !expected.ipv4.includes(address));
  const wrongV6 = ipv6.some((address) => !expected.ipv6.includes(address.toLowerCase()));
  return wrongV4 || wrongV6 ? "mismatch" : "ok";
}

export function caaBlocks(records: { issue?: string; issuewild?: string }[]): boolean {
  const issuers = records
    .map((record) => record.issue)
    .filter((value): value is string => value !== undefined)
    .map((value) => value.split(";")[0]?.trim().toLowerCase() ?? "");
  if (issuers.length === 0) {
    return false;
  }
  return !issuers.some((issuer) => ALLOWED_CAS.includes(issuer));
}

function issuerName(certificate: PeerCertificate): string | null {
  const issuer = certificate.issuer as Partial<Record<string, string>> | undefined;
  return issuer?.O ?? issuer?.CN ?? null;
}

export function createDomainProbe(tlsHost = "127.0.0.1", tlsPort = 443): DomainProbe {
  return {
    async dns(hostname, expected) {
      const resolver = createResolver();
      try {
        const [ipv4, ipv6] = await Promise.all([
          resolveOrEmpty(() => resolver.resolve4(hostname)),
          resolveOrEmpty(() => resolver.resolve6(hostname)),
        ]);
        return {
          status: evaluateDns(ipv4, ipv6, expected),
          addresses: [...ipv4, ...ipv6],
          error: null,
        };
      } catch (error) {
        return {
          status: "error",
          addresses: [],
          error: `DNS lookup failed (${errorCode(error) ?? "unknown error"})`,
        };
      }
    },

    async caa(hostname) {
      const resolver = createResolver();
      const labels = hostname.split(".");
      for (let index = 0; index < labels.length - 1; index += 1) {
        const name = labels.slice(index).join(".");
        try {
          const records = await resolver.resolveCaa(name);
          if (records.length > 0) {
            return caaBlocks(records)
              ? `CAA record on ${name} blocks Let’s Encrypt. Add 0 issue "letsencrypt.org" and check again.`
              : null;
          }
        } catch (error) {
          if (!EMPTY_CODES.has(errorCode(error) ?? "")) {
            return null;
          }
        }
      }
      return null;
    },

    certificate(hostname) {
      return new Promise<CertResult>((resolve) => {
        const socket = connect({
          host: tlsHost,
          port: tlsPort,
          servername: hostname,
          rejectUnauthorized: false,
          ALPNProtocols: ["http/1.1"],
        });
        const finish = (result: CertResult) => {
          socket.destroy();
          resolve(result);
        };
        socket.setTimeout(TLS_TIMEOUT_MS, () =>
          finish({ status: "pending", issuer: null, expiresAt: null, error: null }),
        );
        socket.once("error", () =>
          finish({ status: "pending", issuer: null, expiresAt: null, error: null }),
        );
        socket.once("secureConnect", () => {
          const certificate = socket.getPeerCertificate();
          if (!certificate || Object.keys(certificate).length === 0) {
            finish({ status: "pending", issuer: null, expiresAt: null, error: null });
            return;
          }
          const expiresAt = Date.parse(certificate.valid_to);
          const identityError = checkServerIdentity(hostname, certificate);
          const trusted = socket.authorized && !identityError;
          finish({
            status: trusted && expiresAt > Date.now() ? "active" : "pending",
            issuer: issuerName(certificate),
            expiresAt: Number.isNaN(expiresAt) ? null : expiresAt,
            error: null,
          });
        });
      });
    },
  };
}
