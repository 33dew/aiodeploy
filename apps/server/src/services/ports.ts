import net from "node:net";
import { PORT_RANGE } from "@aiodeploy/shared";
import { isNotNull } from "drizzle-orm";
import type { Db } from "../db/index.ts";
import { apps, databases } from "../db/schema.ts";
import { AppError } from "../lib/errors.ts";

export type PortProbe = (port: number) => Promise<boolean>;

export const probePort: PortProbe = (port) =>
  new Promise((resolve) => {
    const server = net.createServer();
    server.once("error", () => resolve(false));
    server.listen({ host: "127.0.0.1", port, exclusive: true }, () => {
      server.close(() => resolve(true));
    });
  });

export async function allocatePort(
  db: Db,
  probe: PortProbe = probePort,
  range: { start: number; end: number } = PORT_RANGE,
): Promise<number> {
  const used = new Set<number | null>([
    ...db
      .select({ port: apps.hostPort })
      .from(apps)
      .where(isNotNull(apps.hostPort))
      .all()
      .map((row) => row.port),
    ...db
      .select({ port: databases.hostPort })
      .from(databases)
      .all()
      .map((row) => row.port),
  ]);
  for (let port = range.start; port <= range.end; port++) {
    if (!used.has(port) && (await probe(port))) {
      return port;
    }
  }
  throw new AppError(503, "no_free_ports", "No free ports left in the app port range");
}
