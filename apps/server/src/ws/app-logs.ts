import type { LogClientMessage, LogServerMessage } from "@aiodeploy/shared";
import type { Context, MiddlewareHandler } from "hono";
import type { UpgradeWebSocket, WSContext } from "hono/ws";
import { z } from "zod";
import type { AppEnv } from "../context.ts";
import type { App } from "../db/schema.ts";
import type { RuntimeDriver } from "../runtime/types.ts";
import type { AppService } from "../services/apps.ts";

const INITIAL_TAIL = 500;
const RETRY_MS = 1500;
const MAX_STDIN = 4096;

const clientMessageSchema = z.object({
  type: z.literal("stdin"),
  data: z.string().max(MAX_STDIN),
});

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}

export function appLogsSocket(
  upgradeWebSocket: UpgradeWebSocket,
  apps: AppService,
  driver: RuntimeDriver,
  canWrite: (c: Context<AppEnv>) => boolean,
): MiddlewareHandler<AppEnv> {
  return upgradeWebSocket((c) => {
    const appId = c.req.param("id") ?? "";
    const writable = canWrite(c);
    const controller = new AbortController();

    function send(ws: WSContext, message: LogServerMessage) {
      if (ws.readyState === 1) {
        ws.send(JSON.stringify(message));
      }
    }

    function currentApp(): App | null {
      try {
        return apps.findApp(appId);
      } catch {
        return null;
      }
    }

    async function follow(ws: WSContext) {
      let lastTime = 0;
      let first = true;
      let announcedMissing = false;
      while (!controller.signal.aborted) {
        const app = currentApp();
        if (!app) {
          send(ws, { type: "error", message: "App not found" });
          ws.close(1008, "App not found");
          return;
        }
        try {
          const state = await driver.inspect(app);
          if (!state) {
            if (!announcedMissing) {
              send(ws, {
                type: "line",
                stream: "system",
                time: Date.now(),
                text: "No container yet. Waiting for a deployment…",
              });
              announcedMissing = true;
            }
            await sleep(RETRY_MS, controller.signal);
            continue;
          }
          announcedMissing = false;
          await driver.logs(
            app,
            {
              tail: first ? INITIAL_TAIL : 10_000,
              since: first ? undefined : Math.floor(lastTime / 1000),
              follow: true,
              signal: controller.signal,
            },
            (line) => {
              if (!first && line.time <= lastTime) {
                return;
              }
              lastTime = Math.max(lastTime, line.time);
              send(ws, { type: "line", ...line });
            },
          );
          first = false;
          if (!controller.signal.aborted) {
            const after = await driver.inspect(app);
            if (!after?.running) {
              send(ws, {
                type: "line",
                stream: "system",
                time: Date.now(),
                text:
                  after?.exitCode !== null && after?.exitCode !== undefined
                    ? `Process exited with code ${after.exitCode}`
                    : "Process stopped",
              });
            }
          }
        } catch (error) {
          if (controller.signal.aborted) {
            return;
          }
          send(ws, {
            type: "error",
            message: error instanceof Error ? error.message : "Log stream failed",
          });
        }
        await sleep(RETRY_MS, controller.signal);
      }
    }

    async function writeStdin(ws: WSContext, message: LogClientMessage) {
      const app = currentApp();
      if (!app) {
        return;
      }
      try {
        const handle = await driver.attach(app);
        handle.write(`${message.data}\n`);
        setTimeout(() => handle.close(), 250).unref();
        send(ws, { type: "line", stream: "stdin", time: Date.now(), text: message.data });
      } catch (error) {
        send(ws, {
          type: "error",
          message: error instanceof Error ? `stdin: ${error.message}` : "Could not send input",
        });
      }
    }

    return {
      onOpen(_event, ws) {
        void follow(ws);
      },
      onMessage(event, ws) {
        if (typeof event.data !== "string") {
          return;
        }
        let parsed: unknown;
        try {
          parsed = JSON.parse(event.data);
        } catch {
          return;
        }
        const result = clientMessageSchema.safeParse(parsed);
        if (!result.success) {
          return;
        }
        if (!writable) {
          send(ws, { type: "error", message: "You do not have access to the console of this app" });
          return;
        }
        void writeStdin(ws, result.data);
      },
      onClose() {
        controller.abort();
      },
      onError() {
        controller.abort();
      },
    };
  });
}
