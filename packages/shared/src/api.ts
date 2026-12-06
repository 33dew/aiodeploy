import type { PublicUser } from "./schemas.ts";

export type ApiErrorBody = {
  error: {
    code: string;
    message: string;
    issues?: { path: string; message: string }[];
  };
};

export type HealthResponse = { ok: true; version: string };

export type SetupStatusResponse = { needsSetup: boolean };

export type MeResponse = { user: PublicUser };

export type SessionInfo = {
  id: string;
  current: boolean;
  createdAt: number;
  expiresAt: number;
  ip: string | null;
  userAgent: string | null;
};

export type SessionsResponse = { sessions: SessionInfo[] };

export type AuditEvent = {
  id: number;
  action: string;
  target: string | null;
  meta: Record<string, unknown> | null;
  username: string | null;
  ip: string | null;
  createdAt: number;
};

export type AuditResponse = { events: AuditEvent[] };

export type ServerStats = {
  hostname: string;
  os: string;
  kernel: string;
  timezone: string;
  ip: string | null;
  uptimeSeconds: number;
  cpu: { cores: number; percent: number; load: [number, number, number]; history: number[] };
  memory: { totalBytes: number; usedBytes: number; history: number[] };
  disk: { path: string; totalBytes: number; usedBytes: number } | null;
  network: {
    interface: string;
    rxBytesPerSec: number;
    txBytesPerSec: number;
    rxHistory: number[];
    txHistory: number[];
  } | null;
};

export type ServerStatsResponse = { stats: ServerStats; version: string };

export type UpdateInfo = {
  enabled: boolean;
  current: string;
  latest: string | null;
  available: boolean;
  notes: string[];
  url: string | null;
  checkedAt: number | null;
  error: string | null;
};

export type UpdateResponse = { update: UpdateInfo };
