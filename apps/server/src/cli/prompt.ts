import { stdin, stdout } from "node:process";
import { createInterface, type Interface } from "node:readline/promises";

let piped: { rl: Interface; lines: AsyncIterator<string> } | null = null;

async function readPipedLine(prompt: string): Promise<string> {
  if (!piped) {
    const rl = createInterface({ input: stdin, terminal: false });
    piped = { rl, lines: rl[Symbol.asyncIterator]() };
  }
  stdout.write(prompt);
  const next = await piped.lines.next();
  stdout.write("\n");
  if (next.done) {
    throw new Error("No more input");
  }
  return next.value;
}

export function closePrompts(): void {
  piped?.rl.close();
  piped = null;
}

async function readLine(prompt: string): Promise<string> {
  if (!stdin.isTTY) {
    return readPipedLine(prompt);
  }
  const rl = createInterface({ input: stdin, output: stdout });
  try {
    return await rl.question(prompt);
  } finally {
    rl.close();
  }
}

export async function ask(question: string, fallback?: string): Promise<string> {
  const suffix = fallback ? ` [${fallback}]` : "";
  const answer = (await readLine(`${question}${suffix}: `)).trim();
  return answer || fallback || "";
}

export async function confirm(question: string, fallback = false): Promise<boolean> {
  const answer = (await ask(`${question} (${fallback ? "Y/n" : "y/N"})`)).toLowerCase();
  if (!answer) {
    return fallback;
  }
  return answer === "y" || answer === "yes";
}

export function askHidden(question: string): Promise<string> {
  if (!stdin.isTTY) {
    return readPipedLine(`${question}: `);
  }
  return new Promise((resolve, reject) => {
    stdout.write(`${question}: `);
    let value = "";
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    const cleanup = () => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.off("data", onData);
    };
    const onData = (chunk: string) => {
      for (const char of chunk) {
        if (char === "\r" || char === "\n") {
          cleanup();
          stdout.write("\n");
          resolve(value);
          return;
        }
        if (char === "\u0003") {
          cleanup();
          stdout.write("\n");
          reject(new Error("Cancelled"));
          return;
        }
        if (char === "\u007f" || char === "\b") {
          value = value.slice(0, -1);
        } else if (char >= " ") {
          value += char;
        }
      }
    };
    stdin.on("data", onData);
  });
}
