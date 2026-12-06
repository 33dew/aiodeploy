import {
  type AppResponse,
  type CreateAppResponse,
  type DomainResponse,
  type DomainsResponse,
  hostnameSchema,
  recordName,
  type ServerNetworkResponse,
} from "@aiodeploy/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { domains } from "../src/db/schema.ts";
import { buildCaddyConfig } from "../src/services/caddy.ts";
import { caaBlocks, evaluateDns } from "../src/services/domain-checks.ts";
import { panelUpstreamFor } from "../src/services/domains.ts";
import { createTestApp } from "./helpers.ts";

let t: ReturnType<typeof createTestApp>;
let cookie: string | undefined;

beforeEach(async () => {
  t = createTestApp();
  cookie = (await t.setupOwner()).cookie;
});

afterEach(() => {
  t.close();
});

async function createApp(body: Record<string, unknown> = {}) {
  const response = await t.request("/api/apps", {
    method: "POST",
    cookie,
    body: {
      name: "web",
      template: "docker-image",
      source: { type: "image", image: "nginx:alpine" },
      command: null,
      internalPort: 80,
      memoryMb: 256,
      cpus: 0.5,
      autoRestart: true,
      ...body,
    },
  });
  const json = (await response.json()) as CreateAppResponse;
  await t.apps.waitForIdle(json.app.id);
  return json.app;
}

async function addDomain(appId: string, hostname: string) {
  const response = await t.request(`/api/apps/${appId}/domains`, {
    method: "POST",
    cookie,
    body: { hostname },
  });
  return { response, json: (await response.json()) as DomainResponse };
}

type HttpServer = {
  listen: string[];
  routes: { match?: { host: string[] }[]; handle: unknown[] }[];
};

function servers(): Record<string, HttpServer> {
  const config = t.caddy.current as { apps: { http: { servers: Record<string, HttpServer> } } };
  return config.apps.http.servers;
}

describe("domains", () => {
  it("adds a domain, routes it through Caddy and reports DNS", async () => {
    const app = await createApp();
    t.probe.records.set("app.example.dev", ["203.0.113.24"]);
    const { response, json } = await addDomain(app.id, "https://App.Example.dev/");
    expect(response.status).toBe(201);
    expect(json.domain).toMatchObject({
      hostname: "app.example.dev",
      kind: "app",
      appName: "web",
      target: `127.0.0.1:${app.hostPort}`,
      createdBy: "owner",
      dns: { status: "ok", addresses: ["203.0.113.24"] },
      certificate: { status: "pending" },
    });

    const https = servers().aiodeploy_https;
    expect(https?.listen).toEqual([":443"]);
    expect(https?.routes[0]?.match?.[0]?.host).toEqual(["app.example.dev"]);
    expect(https?.routes[0]?.handle[0]).toMatchObject({
      handler: "reverse_proxy",
      upstreams: [{ dial: `127.0.0.1:${app.hostPort}` }],
    });
    expect(servers().aiodeploy_http?.routes[0]?.handle[0]).toMatchObject({
      upstreams: [{ dial: "127.0.0.1:3000" }],
    });

    const detail = (await (
      await t.request(`/api/apps/${app.id}`, { cookie })
    ).json()) as AppResponse;
    expect(detail.app.domains).toEqual(["app.example.dev"]);
  });

  it("validates hostnames and rejects duplicates", async () => {
    const app = await createApp();
    for (const hostname of ["localhost", "1.2.3.4", "*.example.dev", "bad_host.dev", "nodot"]) {
      expect((await addDomain(app.id, hostname)).response.status).toBe(400);
    }
    expect((await addDomain(app.id, "app.example.dev")).response.status).toBe(201);
    const duplicate = await addDomain(app.id, "app.example.dev");
    expect(duplicate.response.status).toBe(409);
  });

  it("refuses domains for apps without a port", async () => {
    const bot = await createApp({
      name: "bot",
      template: "discord-bot",
      source: { type: "image", image: "node:24-alpine" },
      internalPort: null,
    });
    const { response } = await addDomain(bot.id, "bot.example.dev");
    expect(response.status).toBe(400);
    expect((await t.request(`/api/apps/missing/domains`, { cookie })).status).toBe(404);
  });

  it("reports DNS that points elsewhere and lists all domains", async () => {
    const app = await createApp();
    t.probe.records.set("shop.example.dev", ["198.51.100.7"]);
    const { json } = await addDomain(app.id, "shop.example.dev");
    expect(json.domain.dns.status).toBe("mismatch");
    expect(json.domain.certificate.status).toBe("unknown");

    const list = await t.request("/api/domains", { cookie });
    const body = (await list.json()) as DomainsResponse;
    expect(body.domains.map((domain) => domain.hostname)).toEqual(["shop.example.dev"]);
    expect(body.addresses.ipv4).toEqual(["203.0.113.24"]);
    expect(body.proxy.available).toBe(true);
  });

  it("re-checks a domain and picks up the certificate", async () => {
    const app = await createApp();
    t.probe.records.set("app.example.dev", ["203.0.113.24"]);
    const { json } = await addDomain(app.id, "app.example.dev");
    t.probe.certs.set("app.example.dev", {
      status: "active",
      issuer: "Let's Encrypt",
      expiresAt: Date.now() + 80 * 86_400_000,
      error: null,
    });
    const response = await t.request(`/api/apps/${app.id}/domains/${json.domain.id}/check`, {
      method: "POST",
      cookie,
    });
    const checked = (await response.json()) as DomainResponse;
    expect(checked.domain.certificate).toMatchObject({ status: "active", issuer: "Let's Encrypt" });
  });

  it("surfaces a CAA problem as a certificate error", async () => {
    const app = await createApp();
    t.probe.records.set("app.example.dev", ["203.0.113.24"]);
    t.probe.caaErrors.set("app.example.dev", "CAA blocks Let’s Encrypt");
    const { json } = await addDomain(app.id, "app.example.dev");
    expect(json.domain.certificate).toMatchObject({
      status: "error",
      error: "CAA blocks Let’s Encrypt",
    });
  });

  it("removes domains and their routes, also when the app is deleted", async () => {
    const app = await createApp();
    const first = await addDomain(app.id, "a.example.dev");
    await addDomain(app.id, "b.example.dev");
    const removed = await t.request(`/api/apps/${app.id}/domains/${first.json.domain.id}`, {
      method: "DELETE",
      cookie,
    });
    expect(removed.status).toBe(204);
    expect(servers().aiodeploy_https?.routes.map((route) => route.match?.[0]?.host[0])).toEqual([
      "b.example.dev",
    ]);

    await t.request(`/api/apps/${app.id}`, { method: "DELETE", cookie });
    expect(t.db.select().from(domains).all()).toEqual([]);
    expect(servers().aiodeploy_https).toBeUndefined();
  });

  it("keeps the domain when Caddy is down and recovers on the next tick", async () => {
    const app = await createApp();
    t.caddy.failing = "connect ECONNREFUSED 127.0.0.1:2019";
    const { response, json } = await addDomain(app.id, "app.example.dev");
    expect(response.status).toBe(201);
    expect(json.domain.certificate).toMatchObject({
      status: "unknown",
      error: "The proxy (Caddy) is not reachable",
    });
    expect(t.domains.proxyStatus()).toMatchObject({ available: false });

    t.caddy.failing = null;
    t.caddy.current = null;
    await t.domains.tick();
    expect(t.domains.proxyStatus().available).toBe(true);
    expect(servers().aiodeploy_https?.routes).toHaveLength(1);
  });

  it("does not reload Caddy when the config already matches", async () => {
    const app = await createApp();
    await addDomain(app.id, "app.example.dev");
    const loads = t.caddy.loaded.length;
    await t.domains.ensure();
    expect(t.caddy.loaded.length).toBe(loads);
  });

  it("routes the panel domain and stops serving the panel on plain HTTP", async () => {
    t.db.insert(domains).values({ hostname: "panel.example.dev", kind: "panel" }).run();
    await t.domains.sync();
    const https = servers().aiodeploy_https;
    expect(https?.routes[0]?.handle[0]).toMatchObject({ upstreams: [{ dial: "127.0.0.1:3000" }] });
    expect(servers().aiodeploy_http?.routes[0]?.handle[0]).toMatchObject({
      handler: "static_response",
      status_code: 404,
    });

    const network = await t.request("/api/server/network", { cookie });
    const body = (await network.json()) as ServerNetworkResponse;
    expect(body).toMatchObject({
      panelDomain: "panel.example.dev",
      panelUrl: "https://panel.example.dev",
    });
  });

  it("requires an admin role", async () => {
    expect((await t.request("/api/domains")).status).toBe(401);
  });
});

describe("domain helpers", () => {
  it("normalizes hostnames", () => {
    expect(hostnameSchema.parse(" HTTPS://Shop.Example.DEV./ ")).toBe("shop.example.dev");
    expect(hostnameSchema.safeParse("-bad.example.dev").success).toBe(false);
    expect(hostnameSchema.safeParse("example.123").success).toBe(false);
  });

  it("derives the DNS record name", () => {
    expect(recordName("example.dev")).toBe("@");
    expect(recordName("shop.example.dev")).toBe("shop");
    expect(recordName("api.shop.example.co.uk")).toBe("api.shop");
    expect(recordName("sklep.firma.com.pl")).toBe("sklep");
  });

  it("evaluates DNS answers", () => {
    const expected = { ipv4: ["203.0.113.24"], ipv6: ["2001:db8::24"] };
    expect(evaluateDns([], [], expected)).toBe("missing");
    expect(evaluateDns(["203.0.113.24"], [], expected)).toBe("ok");
    expect(evaluateDns(["203.0.113.24"], ["2001:DB8::24"], expected)).toBe("ok");
    expect(evaluateDns(["203.0.113.24", "198.51.100.7"], [], expected)).toBe("mismatch");
    expect(evaluateDns(["203.0.113.24"], ["2001:db8::99"], expected)).toBe("mismatch");
  });

  it("detects CAA records that block Let's Encrypt", () => {
    expect(caaBlocks([])).toBe(false);
    expect(caaBlocks([{ issue: "letsencrypt.org" }])).toBe(false);
    expect(
      caaBlocks([
        { issue: "digicert.com" },
        { issue: "letsencrypt.org; validationmethods=dns-01" },
      ]),
    ).toBe(false);
    expect(caaBlocks([{ issue: "digicert.com" }])).toBe(true);
    expect(caaBlocks([{ issuewild: "digicert.com" }])).toBe(false);
  });

  it("builds a Caddy config with ACME email and sorted routes", () => {
    const config = buildCaddyConfig(
      {
        routes: [
          { hostname: "b.example.dev", upstream: "127.0.0.1:20001" },
          { hostname: "a.example.dev", upstream: "127.0.0.1:20000" },
        ],
        fallbackUpstream: null,
        acmeEmail: "ops@example.dev",
      },
      "127.0.0.1:2019",
    );
    expect(config).toMatchObject({
      admin: { listen: "127.0.0.1:2019" },
      apps: {
        tls: {
          automation: { policies: [{ issuers: [{ module: "acme", email: "ops@example.dev" }] }] },
        },
      },
    });
    const text = JSON.stringify(config);
    expect(text.indexOf("a.example.dev")).toBeLessThan(text.indexOf("b.example.dev"));
  });

  it("derives the panel upstream", () => {
    expect(panelUpstreamFor("0.0.0.0", 3000)).toBe("127.0.0.1:3000");
    expect(panelUpstreamFor("127.0.0.1", 8080)).toBe("127.0.0.1:8080");
    expect(panelUpstreamFor("::1", 3000)).toBe("[::1]:3000");
  });
});
