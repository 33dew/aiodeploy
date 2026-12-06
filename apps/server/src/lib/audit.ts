import type { Db } from "../db/index.ts";
import { auditLog } from "../db/schema.ts";

export type AuditEntry = {
  userId: string | null;
  action: string;
  target?: string;
  meta?: Record<string, unknown>;
  ip?: string;
};

export function recordAudit(db: Db, entry: AuditEntry): void {
  db.insert(auditLog)
    .values({
      userId: entry.userId,
      action: entry.action,
      target: entry.target ?? null,
      meta: entry.meta ?? null,
      ip: entry.ip ?? null,
    })
    .run();
}
