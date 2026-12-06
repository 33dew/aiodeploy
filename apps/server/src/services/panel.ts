import { eq } from "drizzle-orm";
import type { Db } from "../db/index.ts";
import { domains } from "../db/schema.ts";

export function getPanelDomain(db: Db): string | null {
  return (
    db.select({ hostname: domains.hostname }).from(domains).where(eq(domains.kind, "panel")).get()
      ?.hostname ?? null
  );
}

export function setPanelDomain(db: Db, hostname: string | null): void {
  db.transaction((tx) => {
    if (hostname) {
      const taken = tx.select().from(domains).where(eq(domains.hostname, hostname)).get();
      if (taken && taken.kind !== "panel") {
        throw new Error(`${hostname} is already used by an app`);
      }
    }
    tx.delete(domains).where(eq(domains.kind, "panel")).run();
    if (hostname) {
      tx.insert(domains).values({ hostname, kind: "panel" }).run();
    }
  });
}
