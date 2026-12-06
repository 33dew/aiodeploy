import { mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type {
  CreateAppResponse,
  FileContentResponse,
  FileListResponse,
  FileUsageResponse,
  FileWriteResponse,
} from "@aiodeploy/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestApp } from "./helpers.ts";
import { buildZip } from "./zip-fixture.ts";

let t: ReturnType<typeof createTestApp>;
let cookie: string | undefined;
let appId: string;

beforeEach(async () => {
  t = createTestApp();
  cookie = (await t.setupOwner()).cookie;
  const response = await t.request("/api/apps", {
    method: "POST",
    cookie,
    body: {
      name: "bot",
      template: "discord-bot",
      source: { type: "git", url: "https://github.com/a/bot" },
      command: null,
      internalPort: null,
      memoryMb: null,
      cpus: null,
      autoRestart: true,
    },
  });
  appId = ((await response.json()) as CreateAppResponse).app.id;
  await t.apps.waitForIdle(appId);
});

afterEach(() => {
  t.close();
});

const files = (path: string) => `/api/apps/${appId}/files${path}`;

async function json<T>(response: Response): Promise<T> {
  return (await response.json()) as T;
}

describe("file manager", () => {
  it("requires authentication", async () => {
    expect((await t.request(files(""))).status).toBe(401);
  });

  it("lists the app folder with source and data", async () => {
    const response = await t.request(files("?path="), { cookie });
    expect(response.status).toBe(200);
    const body = await json<FileListResponse>(response);
    expect(body.entries.map((entry) => `${entry.type}:${entry.name}`)).toEqual([
      "dir:data",
      "dir:source",
    ]);
    const source = await json<FileListResponse>(await t.request(files("?path=source"), { cookie }));
    expect(source.entries.map((entry) => entry.name).sort()).toEqual(["bot.js", "package.json"]);
  });

  it("reads, writes and detects concurrent edits", async () => {
    const read = await json<FileContentResponse>(
      await t.request(files("/content?path=source/package.json"), { cookie }),
    );
    expect(read.content).toContain("node bot.js");
    const write = await t.request(files("/content"), {
      method: "PUT",
      cookie,
      body: { path: "source/package.json", content: "{}", expectedModifiedAt: read.modifiedAt },
    });
    expect(write.status).toBe(200);
    expect(await readFile(join(t.workspace.sourceDir(appId), "package.json"), "utf8")).toBe("{}");
    const stale = await t.request(files("/content"), {
      method: "PUT",
      cookie,
      body: { path: "source/package.json", content: "[]", expectedModifiedAt: 1 },
    });
    expect(stale.status).toBe(409);
  });

  it("blocks path traversal and symlinks that leave the app folder", async () => {
    const traversal = await t.request(files("/content?path=../../../../etc/hosts"), { cookie });
    expect(traversal.status).toBe(404);
    await symlink("/etc", join(t.workspace.sourceDir(appId), "etc-link"));
    await symlink("/etc/hosts", join(t.workspace.sourceDir(appId), "hosts-link"));
    expect((await t.request(files("?path=source/etc-link"), { cookie })).status).toBe(403);
    expect((await t.request(files("/content?path=source/hosts-link"), { cookie })).status).toBe(
      403,
    );
    expect((await t.request(files("/content?path=source/etc-link/hosts"), { cookie })).status).toBe(
      404,
    );
    const write = await t.request(files("/content"), {
      method: "PUT",
      cookie,
      body: { path: "source/hosts-link", content: "pwned" },
    });
    expect(write.status).toBe(403);
    const remove = await t.request(files("/delete"), {
      method: "POST",
      cookie,
      body: { paths: ["source/etc-link"] },
    });
    expect(remove.status).toBe(200);
    expect((await readFile("/etc/hosts", "utf8")).length).toBeGreaterThan(0);
  });

  it("creates folders, renames, uploads, downloads and deletes", async () => {
    expect(
      (await t.request(files("/mkdir"), { method: "POST", cookie, body: { path: "data/db" } }))
        .status,
    ).toBe(201);
    const upload = await t.request(files("/upload?path=data/db/notes.txt"), {
      method: "PUT",
      cookie,
      raw: new TextEncoder().encode("hello"),
    });
    expect(upload.status).toBe(201);
    expect((await json<FileWriteResponse>(upload)).size).toBe(5);

    const rename = await t.request(files("/rename"), {
      method: "POST",
      cookie,
      body: { from: "data/db/notes.txt", to: "data/db/readme.txt" },
    });
    expect(rename.status).toBe(200);

    const download = await t.request(files("/download?path=data/db/readme.txt"), { cookie });
    expect(download.status).toBe(200);
    expect(download.headers.get("content-disposition")).toContain('filename="readme.txt"');
    expect(await download.text()).toBe("hello");

    const remove = await t.request(files("/delete"), {
      method: "POST",
      cookie,
      body: { paths: ["data/db"] },
    });
    expect(remove.status).toBe(200);
    const data = await json<FileListResponse>(await t.request(files("?path=data"), { cookie }));
    expect(data.entries).toEqual([]);
  });

  it("protects the managed top-level folders", async () => {
    const remove = await t.request(files("/delete"), {
      method: "POST",
      cookie,
      body: { paths: ["source"] },
    });
    expect(remove.status).toBe(400);
    const rename = await t.request(files("/rename"), {
      method: "POST",
      cookie,
      body: { from: "data", to: "data2" },
    });
    expect(rename.status).toBe(400);
  });

  it("refuses binary and oversized files in the editor", async () => {
    await writeFile(join(t.workspace.dataDir(appId), "image.bin"), Buffer.from([1, 0, 2]));
    expect((await t.request(files("/content?path=data/image.bin"), { cookie })).status).toBe(415);
    await writeFile(join(t.workspace.dataDir(appId), "big.txt"), "x".repeat(3 * 1024 * 1024));
    expect((await t.request(files("/content?path=data/big.txt"), { cookie })).status).toBe(413);
  });

  it("extracts a ZIP into a new folder", async () => {
    await mkdir(join(t.workspace.dataDir(appId)), { recursive: true });
    await writeFile(
      join(t.workspace.dataDir(appId), "assets.zip"),
      buildZip([{ name: "img/logo.svg", content: "<svg/>" }]),
    );
    const response = await t.request(files("/extract"), {
      method: "POST",
      cookie,
      body: { path: "data/assets.zip" },
    });
    expect(response.status).toBe(200);
    expect(
      await readFile(join(t.workspace.dataDir(appId), "assets", "img", "logo.svg"), "utf8"),
    ).toBe("<svg/>");
    const again = await t.request(files("/extract"), {
      method: "POST",
      cookie,
      body: { path: "data/assets.zip" },
    });
    expect(again.status).toBe(409);
  });

  it("reports disk usage", async () => {
    const usage = await json<FileUsageResponse>(await t.request(files("/usage"), { cookie }));
    expect(usage.files).toBe(2);
    expect(usage.bytes).toBeGreaterThan(0);
  });
});
