import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createIgnoreMatcher } from "../src/lib/ignore.ts";
import { createTarStream } from "../src/lib/tar.ts";
import { extractZip, safeEntryPath } from "../src/lib/zip.ts";
import { readTar } from "./fake-driver.ts";
import { buildZip } from "./zip-fixture.ts";

const run = promisify(execFile);
let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "aio-archive-"));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("tar stream", () => {
  it("packs files, long paths, symlinks and virtual files readable by system tar", async () => {
    const src = join(dir, "src");
    const longDir = join(src, "a".repeat(60), "b".repeat(60));
    await mkdir(longDir, { recursive: true });
    await writeFile(join(longDir, "deep.txt"), "deep");
    await writeFile(join(src, "index.js"), "console.log(1)");
    await mkdir(join(src, ".git"));
    await writeFile(join(src, ".git", "HEAD"), "ref");
    await symlink("/etc/passwd", join(src, "link"));
    const archive = join(dir, "out.tar");
    const stream = createTarStream({
      root: src,
      ignore: createIgnoreMatcher(""),
      extraFiles: [{ path: ".aiodeploy/Dockerfile", content: "FROM scratch\n" }],
    });
    const chunks: Buffer[] = [];
    for await (const chunk of stream) {
      chunks.push(chunk as Buffer);
    }
    await writeFile(archive, Buffer.concat(chunks));
    const { stdout } = await run("tar", ["-tf", archive]);
    const names = stdout.trim().split("\n");
    expect(names).toContain("index.js");
    expect(names).toContain(`${"a".repeat(60)}/${"b".repeat(60)}/deep.txt`);
    expect(names).toContain("link");
    expect(names).toContain(".aiodeploy/Dockerfile");
    expect(names.some((name) => name.startsWith(".git"))).toBe(false);
    const files = await readTar(createTarStream({ root: src }));
    expect(files.get("link")).toBe("<link:/etc/passwd>");
  });

  it("applies .dockerignore patterns", () => {
    const ignore = createIgnoreMatcher("node_modules\n*.log\n/dist\n!keep.log\n**/secret.txt");
    expect(ignore("node_modules", true)).toBe(true);
    expect(ignore("node_modules/x/index.js", false)).toBe(true);
    expect(ignore("app.log", false)).toBe(true);
    expect(ignore("keep.log", false)).toBe(false);
    expect(ignore("dist/main.js", false)).toBe(true);
    expect(ignore("src/dist.js", false)).toBe(false);
    expect(ignore("a/b/secret.txt", false)).toBe(true);
    expect(ignore("src/index.js", false)).toBe(false);
  });

  it("enforces the context size limit", async () => {
    await writeFile(join(dir, "big.bin"), Buffer.alloc(2048));
    await expect(readTar(createTarStream({ root: dir, maxBytes: 1024 }))).rejects.toThrow(
      /larger than/,
    );
  });
});

describe("zip extraction", () => {
  it("rejects traversal names", () => {
    expect(safeEntryPath("../../etc/passwd")).toBe("etc/passwd");
    expect(safeEntryPath("/abs/file")).toBe("abs/file");
    expect(safeEntryPath("a/../../b")).toBe("b");
    expect(safeEntryPath("..")).toBeNull();
  });

  it("extracts files safely, skips symlinks and strips a single root folder", async () => {
    const zip = join(dir, "repo.zip");
    await writeFile(
      zip,
      buildZip([
        { name: "repo-main/" },
        { name: "repo-main/package.json", content: "{}" },
        { name: "repo-main/src/index.js", content: "hi" },
        { name: "repo-main/evil", content: "/etc", symlink: true },
        { name: "__MACOSX/repo-main/._index.js", content: "junk" },
      ]),
    );
    const out = join(dir, "out");
    await mkdir(out);
    const result = await extractZip(zip, out, { stripSingleRoot: true });
    expect((await readdir(out)).sort()).toEqual(["package.json", "src"]);
    expect(await readFile(join(out, "src", "index.js"), "utf8")).toBe("hi");
    expect(result.files).toBe(2);
  });

  it("keeps traversal entries inside the destination", async () => {
    const zip = join(dir, "evil.zip");
    await writeFile(zip, buildZip([{ name: "../../escape.txt", content: "nope" }]));
    const out = join(dir, "out");
    await mkdir(out);
    await extractZip(zip, out);
    expect(await readdir(out)).toEqual(["escape.txt"]);
    expect((await readdir(dir)).sort()).toEqual(["evil.zip", "out"]);
  });

  it("stops at the size limit", async () => {
    const zip = join(dir, "big.zip");
    await writeFile(zip, buildZip([{ name: "a.txt", content: "x".repeat(5000) }]));
    const out = join(dir, "out");
    await mkdir(out);
    await expect(extractZip(zip, out, { maxBytes: 1000 })).rejects.toThrow(/larger than allowed/);
  });
});
