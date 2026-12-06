import { parseDotEnv, splitCommand } from "@aiodeploy/shared";
import { describe, expect, it } from "vitest";
import { openDatabase } from "../src/db/index.ts";
import { apps } from "../src/db/schema.ts";
import { DockerStreamDemuxer, LineSplitter, parseTimestampedLine } from "../src/docker/demux.ts";
import { createSecretBox } from "../src/lib/secret-box.ts";
import { allocatePort } from "../src/services/ports.ts";

function frame(type: number, text: string): Buffer {
  const payload = Buffer.from(text);
  const header = Buffer.alloc(8);
  header[0] = type;
  header.writeUInt32BE(payload.length, 4);
  return Buffer.concat([header, payload]);
}

describe("docker stream demuxer", () => {
  it("splits stdout and stderr frames, even across chunks", () => {
    const demuxer = new DockerStreamDemuxer();
    const data = Buffer.concat([frame(1, "hello\n"), frame(2, "oops\n")]);
    const first = demuxer.push(data.subarray(0, 5));
    const rest = demuxer.push(data.subarray(5));
    expect(first).toEqual([]);
    expect(rest.map((chunk) => [chunk.stream, chunk.data.toString()])).toEqual([
      ["stdout", "hello\n"],
      ["stderr", "oops\n"],
    ]);
  });

  it("keeps partial lines until they are complete", () => {
    const splitter = new LineSplitter();
    expect(splitter.push("a\nb")).toEqual(["a"]);
    expect(splitter.push("c\r\nd")).toEqual(["bc"]);
    expect(splitter.flush()).toEqual(["d"]);
  });

  it("parses Docker timestamps", () => {
    const line = parseTimestampedLine("2026-12-06T10:00:00.123456789Z ready on :3000");
    expect(line.text).toBe("ready on :3000");
    expect(line.time).toBe(Date.parse("2026-12-06T10:00:00.123Z"));
  });
});

describe("secret box", () => {
  it("round-trips and uses a fresh IV each time", () => {
    const box = createSecretBox(Buffer.alloc(32, 1));
    const a = box.encrypt("value");
    const b = box.encrypt("value");
    expect(a).not.toBe(b);
    expect(box.decrypt(a)).toBe("value");
  });

  it("rejects tampered payloads", () => {
    const box = createSecretBox(Buffer.alloc(32, 1));
    const parts = box.encrypt("value").split(":");
    parts[3] = Buffer.from("other").toString("base64");
    expect(() => box.decrypt(parts.join(":"))).toThrow();
  });
});

describe("splitCommand", () => {
  it("handles quotes and escapes", () => {
    expect(splitCommand(`node server.js --name "my app" 'a b' c\\ d`)).toEqual([
      "node",
      "server.js",
      "--name",
      "my app",
      "a b",
      "c d",
    ]);
    expect(splitCommand(`echo ""`)).toEqual(["echo", ""]);
  });

  it("rejects unclosed quotes", () => {
    expect(() => splitCommand(`echo "oops`)).toThrow();
  });
});

describe("parseDotEnv", () => {
  it("parses common .env syntax", () => {
    expect(
      parseDotEnv(
        [
          "# comment",
          "export TOKEN=abc",
          'QUOTED="a b\\nc"',
          "SINGLE='x # y'",
          "TRAILING=value # note",
          "TOKEN=override",
          "not a var",
        ].join("\n"),
      ),
    ).toEqual([
      { key: "QUOTED", value: "a b\nc" },
      { key: "SINGLE", value: "x # y" },
      { key: "TRAILING", value: "value" },
      { key: "TOKEN", value: "override" },
    ]);
  });
});

describe("allocatePort", () => {
  it("skips ports used by apps and ports that are busy on the host", async () => {
    const { db, close } = openDatabase(":memory:");
    db.insert(apps)
      .values({ name: "a", template: "docker-image", image: "x", hostPort: 20000 })
      .run();
    const port = await allocatePort(db, async (candidate) => candidate !== 20001, {
      start: 20000,
      end: 20010,
    });
    expect(port).toBe(20002);
    close();
  });

  it("fails when the range is exhausted", async () => {
    const { db, close } = openDatabase(":memory:");
    await expect(allocatePort(db, async () => false, { start: 1, end: 3 })).rejects.toThrow(
      "No free ports",
    );
    close();
  });
});
