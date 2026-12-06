import { describe, expect, it } from "vitest";
import { parseEnvFile, quoteEnvValue, updateEnvContent } from "../src/cli/env-file.ts";
import { checksumFor, releaseArch } from "../src/cli/release.ts";
import { openDatabase } from "../src/db/index.ts";
import { apps, domains } from "../src/db/schema.ts";
import { compareVersions } from "../src/lib/releases.ts";
import { getPanelDomain, setPanelDomain } from "../src/services/panel.ts";

describe("env file", () => {
  it("parses values, quotes and comments", () => {
    expect(
      parseEnvFile(
        '# comment\nNODE_ENV=production\nAIO_PUBLIC_URL="https://panel.example.dev"\nEMPTY=\nQUOTED="a \\"b\\""\n  SPACED = x  \nnot a line\n',
      ),
    ).toEqual({
      NODE_ENV: "production",
      AIO_PUBLIC_URL: "https://panel.example.dev",
      EMPTY: "",
      QUOTED: 'a "b"',
      SPACED: "x",
    });
  });

  it("updates, adds and removes keys while keeping the rest", () => {
    const next = updateEnvContent(
      "# aiodeploy\nAIO_PORT=3000\nAIO_PUBLIC_URL=http://1.2.3.4\nAIO_ACME_EMAIL=a@b.c\n",
      {
        AIO_PUBLIC_URL: "https://panel.example.dev",
        AIO_ACME_EMAIL: null,
        AIO_REPO: "owner/repo",
      },
    );
    expect(next).toBe(
      "# aiodeploy\nAIO_PORT=3000\nAIO_PUBLIC_URL=https://panel.example.dev\nAIO_REPO=owner/repo\n",
    );
    expect(updateEnvContent("", { A: "1" })).toBe("A=1\n");
  });

  it("quotes values that need it and refuses line breaks", () => {
    expect(quoteEnvValue("ops@example.dev")).toBe("ops@example.dev");
    expect(quoteEnvValue('has space "q"')).toBe('"has space \\"q\\""');
    expect(() => quoteEnvValue("a\nb")).toThrow();
    expect(parseEnvFile(`K=${quoteEnvValue('x "y" \\ z')}`).K).toBe('x "y" \\ z');
  });
});

describe("release helpers", () => {
  it("compares versions", () => {
    expect(compareVersions("v0.2.0", "0.1.9")).toBeGreaterThan(0);
    expect(compareVersions("0.10.0", "0.9.2")).toBeGreaterThan(0);
    expect(compareVersions("v1.0.0", "1.0.0")).toBe(0);
    expect(compareVersions("1.0.0-rc.1", "1.0.0")).toBeLessThan(0);
    expect(compareVersions("0.1.0", "0.1.1")).toBeLessThan(0);
  });

  it("finds checksums", () => {
    const hash = "a".repeat(64);
    const sums = `${"b".repeat(64)}  other.tar.gz\n${hash} *aiodeploy-v1-linux-amd64.tar.gz\n`;
    expect(checksumFor(sums, "aiodeploy-v1-linux-amd64.tar.gz")).toBe(hash);
    expect(checksumFor(sums, "missing.tar.gz")).toBeNull();
  });

  it("maps architectures", () => {
    expect(releaseArch("x64")).toBe("amd64");
    expect(releaseArch("arm64")).toBe("arm64");
    expect(() => releaseArch("ia32")).toThrow();
  });
});

describe("panel domain", () => {
  it("sets, replaces and clears the panel domain", () => {
    const { db, close } = openDatabase(":memory:");
    try {
      expect(getPanelDomain(db)).toBeNull();
      setPanelDomain(db, "panel.example.dev");
      setPanelDomain(db, "admin.example.dev");
      expect(getPanelDomain(db)).toBe("admin.example.dev");
      expect(db.select().from(domains).all()).toHaveLength(1);

      const app = db
        .insert(apps)
        .values({ name: "web", template: "docker-image", image: "nginx" })
        .returning()
        .get();
      db.insert(domains).values({ hostname: "web.example.dev", appId: app.id }).run();
      expect(() => setPanelDomain(db, "web.example.dev")).toThrow(/already used/);

      setPanelDomain(db, null);
      expect(getPanelDomain(db)).toBeNull();
      expect(db.select().from(domains).all()).toHaveLength(1);
    } finally {
      close();
    }
  });
});
