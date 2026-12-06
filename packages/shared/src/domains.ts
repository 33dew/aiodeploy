import { z } from "zod";

export const DNS_STATUSES = ["unknown", "ok", "mismatch", "missing", "error"] as const;
export const CERT_STATUSES = ["unknown", "pending", "active", "error"] as const;
export const DOMAIN_KINDS = ["app", "panel"] as const;

export type DnsStatus = (typeof DNS_STATUSES)[number];
export type CertStatus = (typeof CERT_STATUSES)[number];
export type DomainKind = (typeof DOMAIN_KINDS)[number];

const LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;
const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/;

export const hostnameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .transform((value) =>
    value
      .replace(/^https?:\/\//, "")
      .replace(/\/+$/, "")
      .replace(/\.$/, ""),
  )
  .pipe(
    z
      .string()
      .min(1, "Domain is required")
      .max(253, "Domain is too long")
      .refine(
        (value) => !IPV4.test(value) && !value.includes(":"),
        "Use a domain, not an IP address",
      )
      .refine((value) => !value.includes("*"), "Wildcard domains are not supported")
      .refine((value) => {
        const labels = value.split(".");
        return labels.length >= 2 && labels.every((label) => LABEL.test(label));
      }, "Not a valid domain name")
      .refine(
        (value) => !/^(localhost|.*\.local|.*\.localhost|.*\.internal)$/.test(value),
        "Use a public domain name",
      )
      .refine((value) => /[a-z]/.test(value.split(".").at(-1) ?? ""), "Not a valid domain name"),
  );

export const addDomainSchema = z.object({ hostname: hostnameSchema });
export type AddDomainInput = z.infer<typeof addDomainSchema>;

export type DomainDns = {
  status: DnsStatus;
  addresses: string[];
  checkedAt: number | null;
};

export type DomainCertificate = {
  status: CertStatus;
  issuer: string | null;
  expiresAt: number | null;
  error: string | null;
  checkedAt: number | null;
};

export type DomainSummary = {
  id: string;
  hostname: string;
  kind: DomainKind;
  appId: string | null;
  appName: string | null;
  target: string | null;
  createdAt: number;
  createdBy: string | null;
  dns: DomainDns;
  certificate: DomainCertificate;
};

export type ProxyStatus = {
  available: boolean;
  error: string | null;
  syncedAt: number | null;
};

export type ServerAddresses = { ipv4: string[]; ipv6: string[] };

export type DomainsResponse = {
  domains: DomainSummary[];
  addresses: ServerAddresses;
  proxy: ProxyStatus;
};
export type DomainResponse = { domain: DomainSummary };

export type ServerNetworkResponse = {
  addresses: ServerAddresses;
  panelDomain: string | null;
  panelUrl: string | null;
  proxy: ProxyStatus;
};

const MULTI_PART_SUFFIXES = new Set([
  "co.uk",
  "org.uk",
  "me.uk",
  "ac.uk",
  "com.pl",
  "net.pl",
  "org.pl",
  "edu.pl",
  "info.pl",
  "biz.pl",
  "waw.pl",
  "com.au",
  "net.au",
  "org.au",
  "co.nz",
  "co.jp",
  "com.br",
  "com.tr",
  "co.za",
  "com.mx",
  "co.in",
  "eu.org",
]);

export function registrableDomain(hostname: string): string {
  const labels = hostname.split(".");
  const lastTwo = labels.slice(-2).join(".");
  const size = MULTI_PART_SUFFIXES.has(lastTwo) ? 3 : 2;
  return labels.slice(-size).join(".");
}

export function recordName(hostname: string): string {
  const root = registrableDomain(hostname);
  if (hostname === root) {
    return "@";
  }
  return hostname.slice(0, -(root.length + 1));
}
