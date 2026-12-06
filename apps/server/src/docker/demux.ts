export type StreamKind = "stdout" | "stderr";

export type DemuxChunk = { stream: StreamKind; data: Buffer };

export class DockerStreamDemuxer {
  private buffer: Buffer = Buffer.alloc(0);

  push(chunk: Buffer): DemuxChunk[] {
    this.buffer = this.buffer.length === 0 ? chunk : Buffer.concat([this.buffer, chunk]);
    const result: DemuxChunk[] = [];
    while (this.buffer.length >= 8) {
      const type = this.buffer[0];
      const size = this.buffer.readUInt32BE(4);
      if (this.buffer.length < 8 + size) {
        break;
      }
      const data = this.buffer.subarray(8, 8 + size);
      this.buffer = this.buffer.subarray(8 + size);
      if (type === 1 || type === 2) {
        result.push({ stream: type === 2 ? "stderr" : "stdout", data: Buffer.from(data) });
      }
    }
    return result;
  }
}

export class LineSplitter {
  private pending = "";

  push(text: string): string[] {
    const combined = this.pending + text;
    const lines = combined.split(/\r?\n/);
    this.pending = lines.pop() ?? "";
    return lines;
  }

  flush(): string[] {
    if (!this.pending) {
      return [];
    }
    const rest = this.pending;
    this.pending = "";
    return [rest];
  }
}

export function parseTimestampedLine(line: string): { time: number; text: string } {
  const match = line.match(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z) ?(.*)$/s);
  if (!match) {
    return { time: Date.now(), text: line };
  }
  const time = Date.parse(match[1] as string);
  return { time: Number.isNaN(time) ? Date.now() : time, text: match[2] ?? "" };
}
