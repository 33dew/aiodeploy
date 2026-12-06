import { isIP } from "node:net";
import { networkInterfaces } from "node:os";
import type { ServerAddresses } from "@aiodeploy/shared";

const LOOKUP_TIMEOUT_MS = 4000;
const CACHE_MS = 30 * 60_000;

function isPrivateV4(address: string): boolean {
  const [a = 0, b = 0] = address.split(".").map(Number);
  return (
    a === 10 ||
    a === 127 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}

function isPrivateV6(address: string): boolean {
  const lower = address.toLowerCase();
  return (
    lower === "::1" ||
    lower.startsWith("fe8") ||
    lower.startsWith("fe9") ||
    lower.startsWith("fea") ||
    lower.startsWith("feb") ||
    lower.startsWith("fc") ||
    lower.startsWith("fd")
  );
}

export function splitAddresses(list: string[]): ServerAddresses {
  const ipv4 = new Set<string>();
  const ipv6 = new Set<string>();
  for (const address of list) {
    const version = isIP(address);
    if (version === 4) {
      ipv4.add(address);
    } else if (version === 6) {
      ipv6.add(address.toLowerCase());
    }
  }
  return { ipv4: [...ipv4], ipv6: [...ipv6] };
}

export function interfaceAddresses(): ServerAddresses {
  const found: string[] = [];
  for (const entries of Object.values(networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.internal) {
        continue;
      }
      const isPublic =
        entry.family === "IPv4" ? !isPrivateV4(entry.address) : !isPrivateV6(entry.address);
      if (isPublic) {
        found.push(entry.address);
      }
    }
  }
  return splitAddresses(found);
}

async function lookupPublic(url: string, version: 4 | 6): Promise<string | null> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS) });
    if (!response.ok) {
      return null;
    }
    const text = (await response.text()).trim();
    return isIP(text) === version ? text : null;
  } catch {
    return null;
  }
}

export type AddressResolver = () => Promise<ServerAddresses>;

export function createAddressResolver(configured: string[]): AddressResolver {
  let cached: { at: number; value: ServerAddresses } | null = null;
  let pending: Promise<ServerAddresses> | null = null;

  async function detect(): Promise<ServerAddresses> {
    if (configured.length > 0) {
      return splitAddresses(configured);
    }
    const local = interfaceAddresses();
    const [ipv4, ipv6] = await Promise.all([
      local.ipv4.length > 0 ? null : lookupPublic("https://api.ipify.org", 4),
      local.ipv6.length > 0 ? null : lookupPublic("https://api6.ipify.org", 6),
    ]);
    return {
      ipv4: ipv4 ? [...local.ipv4, ipv4] : local.ipv4,
      ipv6: ipv6 ? [...local.ipv6, ipv6] : local.ipv6,
    };
  }

  return async () => {
    if (cached && Date.now() - cached.at < CACHE_MS) {
      return cached.value;
    }
    pending ??= detect().finally(() => {
      pending = null;
    });
    const value = await pending;
    cached = { at: Date.now(), value };
    return value;
  };
}
