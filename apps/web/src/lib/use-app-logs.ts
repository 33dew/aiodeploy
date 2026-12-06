import type { LogServerMessage, LogStream } from "@aiodeploy/shared";
import { useCallback, useEffect, useRef, useState } from "react";

export type LogLevel = "info" | "warn" | "err" | "dbg" | "ok" | "in" | "sys";

export type ConsoleLine = {
  id: number;
  time: number;
  stream: LogStream;
  text: string;
  level: LogLevel;
};

const MAX_LINES = 2000;

export function detectLevel(stream: LogStream, text: string): LogLevel {
  if (stream === "stdin") return "in";
  if (stream === "system") return "sys";
  if (/\b(error|err|fatal|panic|exception|traceback)\b/i.test(text)) return "err";
  if (/\b(warn|warning)\b/i.test(text)) return "warn";
  if (/\b(debug|trace|verbose)\b/i.test(text)) return "dbg";
  if (/\b(ready|listening|started|success|logged in)\b/i.test(text)) return "ok";
  return "info";
}

export type LogConnection = "connecting" | "live" | "offline";

export function useAppLogs(appId: string, enabled = true) {
  const [lines, setLines] = useState<ConsoleLine[]>([]);
  const [connection, setConnection] = useState<LogConnection>("connecting");
  const [lastError, setLastError] = useState<string | null>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const counter = useRef(0);

  useEffect(() => {
    if (!enabled) {
      return;
    }
    let closed = false;
    let retry: number | undefined;
    let attempt = 0;

    const connect = () => {
      setConnection("connecting");
      const protocol = window.location.protocol === "https:" ? "wss" : "ws";
      const socket = new WebSocket(`${protocol}://${window.location.host}/api/apps/${appId}/logs`);
      socketRef.current = socket;

      socket.onopen = () => {
        attempt = 0;
        setConnection("live");
        setLastError(null);
        setLines([]);
      };
      socket.onmessage = (event) => {
        const message = JSON.parse(String(event.data)) as LogServerMessage;
        if (message.type === "line") {
          counter.current += 1;
          const line: ConsoleLine = {
            id: counter.current,
            time: message.time,
            stream: message.stream,
            text: message.text,
            level: detectLevel(message.stream, message.text),
          };
          setLines((current) => {
            const next =
              current.length >= MAX_LINES ? current.slice(-MAX_LINES + 1) : current.slice();
            next.push(line);
            return next;
          });
        } else if (message.type === "error") {
          setLastError(message.message);
        }
      };
      socket.onclose = () => {
        socketRef.current = null;
        if (closed) {
          return;
        }
        setConnection("offline");
        attempt += 1;
        retry = window.setTimeout(connect, Math.min(10_000, 1000 * 2 ** Math.min(attempt, 4)));
      };
    };

    connect();
    return () => {
      closed = true;
      window.clearTimeout(retry);
      socketRef.current?.close();
      socketRef.current = null;
    };
  }, [appId, enabled]);

  const send = useCallback((data: string) => {
    const socket = socketRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      return false;
    }
    socket.send(JSON.stringify({ type: "stdin", data }));
    return true;
  }, []);

  const clear = useCallback(() => setLines([]), []);

  return { lines, connection, lastError, send, clear };
}
