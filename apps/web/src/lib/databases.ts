import {
  type BackupsResponse,
  type BackupTrigger,
  type Cell,
  DATABASE_VERSIONS,
  type DatabaseCredentialsResponse,
  type DatabaseEngine,
  type DatabaseResponse,
  type DatabaseStatus,
  type DatabasesResponse,
  type DataCapabilities,
  type TablesResponse,
} from "@aiodeploy/shared";
import { queryOptions } from "@tanstack/react-query";
import { api } from "./api";
import type { StatusView } from "./apps";

export type EngineView = {
  label: string;
  monogram: string;
  className: string;
  versions: string;
  idleMemoryMb: number;
};

export const ENGINE_VIEWS: Record<DatabaseEngine, EngineView> = {
  postgres: {
    label: "PostgreSQL",
    monogram: "PG",
    className: "pg",
    versions: "17 · 16 · 15",
    idleMemoryMb: 120,
  },
  mysql: {
    label: "MySQL",
    monogram: "My",
    className: "my",
    versions: "8.4 LTS · MariaDB 11",
    idleMemoryMb: 400,
  },
  redis: {
    label: "Redis",
    monogram: "Rd",
    className: "rd",
    versions: "7.4 · Valkey 8",
    idleMemoryMb: 10,
  },
  mongodb: {
    label: "MongoDB",
    monogram: "Mg",
    className: "mo",
    versions: "8.0 · 7.0",
    idleMemoryMb: 200,
  },
};

export const ENGINE_ORDER: DatabaseEngine[] = ["postgres", "mysql", "redis", "mongodb"];

export function defaultVersion(engine: DatabaseEngine): string {
  return DATABASE_VERSIONS[engine][0]?.id ?? "";
}

const STATUS: Record<DatabaseStatus, StatusView> = {
  creating: { tone: "dep", label: "Creating", indicator: "spin", color: "var(--warn)" },
  starting: { tone: "dep", label: "Starting", indicator: "spin", color: "var(--warn)" },
  running: { tone: "run", label: "Running", indicator: "dot", color: "var(--ok)" },
  unhealthy: { tone: "err", label: "Unhealthy", indicator: "dot", color: "var(--err)" },
  restarting: { tone: "dep", label: "Restarting", indicator: "spin", color: "var(--warn)" },
  stopped: { tone: "stop", label: "Stopped", indicator: "dot", color: "var(--off)" },
  crashed: { tone: "err", label: "Crashed", indicator: "dot", color: "var(--err)" },
  missing: { tone: "err", label: "Missing", indicator: "dot", color: "var(--err)" },
  failed: { tone: "err", label: "Setup failed", indicator: "dot", color: "var(--err)" },
  unknown: { tone: "stop", label: "Unknown", indicator: "dot", color: "var(--off)" },
};

export function databaseStatusView(status: DatabaseStatus): StatusView {
  return STATUS[status];
}

export function isDatabaseUp(status: DatabaseStatus): boolean {
  return status === "running" || status === "starting" || status === "unhealthy";
}

export function isDatabaseBusy(status: DatabaseStatus): boolean {
  return status === "creating" || status === "starting" || status === "restarting";
}

export const databasesQuery = queryOptions({
  queryKey: ["databases"],
  queryFn: () => api<DatabasesResponse>("/databases"),
  refetchInterval: (query) =>
    query.state.data?.databases.some((database) => isDatabaseBusy(database.status)) ? 2000 : 10_000,
});

export function databaseQuery(id: string) {
  return queryOptions({
    queryKey: ["databases", id],
    queryFn: () => api<DatabaseResponse>(`/databases/${id}`),
    refetchInterval: (query) => {
      const status = query.state.data?.database.status;
      return status && isDatabaseBusy(status) ? 1500 : 8000;
    },
  });
}

export function credentialsQuery(id: string) {
  return queryOptions({
    queryKey: ["databases", id, "credentials"],
    queryFn: () =>
      api<DatabaseCredentialsResponse>(`/databases/${id}/credentials`).then(
        (result) => result.credentials,
      ),
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });
}

export const DATA_LABELS: Record<
  DataCapabilities["console"],
  { data: string; console: string; item: string }
> = {
  sql: { data: "Tables", console: "SQL console", item: "table" },
  mongo: { data: "Collections", console: "Commands", item: "collection" },
  redis: { data: "Keys", console: "Commands", item: "key" },
};

export function tablesQuery(id: string) {
  return queryOptions({
    queryKey: ["databases", id, "tables"],
    queryFn: () => api<TablesResponse>(`/databases/${id}/tables`).then((result) => result.tables),
    retry: false,
  });
}

export function backupsQuery(id: string) {
  return queryOptions({
    queryKey: ["databases", id, "backups"],
    queryFn: () => api<BackupsResponse>(`/databases/${id}/backups`),
    refetchInterval: (query) => {
      const data = query.state.data;
      const active =
        data?.activity !== null || data?.backups.some((backup) => backup.status === "running");
      return data && active ? 2000 : 20_000;
    },
  });
}

export const TRIGGER_LABELS: Record<BackupTrigger, string> = {
  manual: "manual",
  scheduled: "nightly",
  "pre-restore": "before restore",
};

export function formatHour(hour: number): string {
  return `${String(hour).padStart(2, "0")}:00`;
}

export function cellText(cell: Cell): string {
  if (cell === null) {
    return "NULL";
  }
  return typeof cell === "string" ? cell : String(cell);
}

export function toCsv(columns: string[], rows: Cell[][]): string {
  const quote = (value: string) =>
    /[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
  return [columns, ...rows.map((row) => row.map((cell) => (cell === null ? "" : cellText(cell))))]
    .map((row) => row.map(quote).join(","))
    .join("\n");
}
