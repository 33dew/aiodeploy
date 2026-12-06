export type ProxyRoute = { hostname: string; upstream: string };

export type ProxyPlan = {
  routes: ProxyRoute[];
  fallbackUpstream: string | null;
  acmeEmail: string | undefined;
};

export type CaddyConfig = Record<string, unknown>;

export type CaddyClient = {
  load(config: CaddyConfig): Promise<void>;
  config(): Promise<unknown>;
};

const REQUEST_TIMEOUT_MS = 15_000;

const STOPPED_PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>App unavailable</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:15px/1.5 system-ui,sans-serif;background:#0b0d10;color:#c9cdd3}main{text-align:center;padding:24px}h1{font-size:20px;color:#f1f3f5;margin:0 0 6px}</style></head><body><main><h1>This app is not responding</h1><p>It may be stopped, restarting or still deploying. Try again in a moment.</p></main></body></html>`;

const NOT_FOUND_PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Not found</title></head><body style="font:15px system-ui,sans-serif;text-align:center;padding:48px">No app is configured for this address.</body></html>`;

function proxyHandler(upstream: string) {
  return {
    handler: "reverse_proxy",
    upstreams: [{ dial: upstream }],
  };
}

function htmlResponse(status: number | string, body: string) {
  return {
    handler: "static_response",
    status_code: status,
    headers: { "Content-Type": ["text/html; charset=utf-8"] },
    body,
  };
}

export function adminListenFrom(url: string): string {
  return new URL(url).host;
}

export function buildCaddyConfig(plan: ProxyPlan, adminListen: string): CaddyConfig {
  const routes = [...plan.routes].sort((a, b) => a.hostname.localeCompare(b.hostname));
  const servers: Record<string, unknown> = {};

  if (routes.length > 0) {
    servers.aiodeploy_https = {
      listen: [":443"],
      routes: routes.map((route) => ({
        match: [{ host: [route.hostname] }],
        handle: [proxyHandler(route.upstream)],
        terminal: true,
      })),
      errors: {
        routes: [
          {
            match: [{ expression: "{http.error.status_code} >= 502" }],
            handle: [htmlResponse("{http.error.status_code}", STOPPED_PAGE)],
          },
        ],
      },
    };
  }

  servers.aiodeploy_http = {
    listen: [":80"],
    routes: [
      {
        handle: [
          plan.fallbackUpstream
            ? proxyHandler(plan.fallbackUpstream)
            : htmlResponse(404, NOT_FOUND_PAGE),
        ],
        terminal: true,
      },
    ],
  };

  const apps: Record<string, unknown> = { http: { servers } };
  if (plan.acmeEmail) {
    apps.tls = {
      automation: { policies: [{ issuers: [{ module: "acme", email: plan.acmeEmail }] }] },
    };
  }

  return { admin: { listen: adminListen }, apps };
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortKeys);
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => [key, sortKeys(item)]),
    );
  }
  return value;
}

export function sameConfig(a: unknown, b: unknown): boolean {
  return JSON.stringify(sortKeys(a)) === JSON.stringify(sortKeys(b));
}

async function caddyError(response: Response): Promise<Error> {
  const text = await response.text().catch(() => "");
  let message = text.trim();
  try {
    const parsed = JSON.parse(text) as { error?: unknown };
    if (typeof parsed.error === "string") {
      message = parsed.error;
    }
  } catch {}
  return new Error(`Caddy responded with ${response.status}${message ? `: ${message}` : ""}`);
}

export function createCaddyClient(baseUrl: string): CaddyClient {
  const base = baseUrl.replace(/\/+$/, "");
  const origin = new URL(base).origin;
  return {
    async load(config) {
      const response = await fetch(`${base}/load`, {
        method: "POST",
        headers: { "content-type": "application/json", origin },
        body: JSON.stringify(config),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!response.ok) {
        throw await caddyError(response);
      }
    },
    async config() {
      const response = await fetch(`${base}/config/`, {
        headers: { origin },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!response.ok) {
        throw await caddyError(response);
      }
      return response.json();
    },
  };
}
