import type {
  AppResponse,
  AppsResponse,
  AuditResponse,
  DeploymentResponse,
  DeploymentsResponse,
  DomainsResponse,
  EnvResponse,
  FileListResponse,
  FileUsageResponse,
  MeResponse,
  PublicUser,
  ServerNetworkResponse,
  ServerStatsResponse,
  SessionsResponse,
  SetupStatusResponse,
  UpdateResponse,
} from "@aiodeploy/shared";
import { queryOptions } from "@tanstack/react-query";
import { ApiError, api } from "./api";

export const meQuery = queryOptions({
  queryKey: ["me"],
  queryFn: async (): Promise<PublicUser | null> => {
    try {
      const { user } = await api<MeResponse>("/auth/me");
      return user;
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        return null;
      }
      throw error;
    }
  },
  staleTime: 60_000,
});

export const setupStatusQuery = queryOptions({
  queryKey: ["setup-status"],
  queryFn: () => api<SetupStatusResponse>("/setup/status"),
  staleTime: 60_000,
});

export const serverStatsQuery = queryOptions({
  queryKey: ["server-stats"],
  queryFn: () => api<ServerStatsResponse>("/server/stats"),
  refetchInterval: 5000,
  staleTime: 4000,
});

export const updateQuery = queryOptions({
  queryKey: ["server-update"],
  queryFn: () => api<UpdateResponse>("/server/update"),
  staleTime: 5 * 60_000,
  refetchInterval: 30 * 60_000,
});

export function auditQuery(limit: number) {
  return queryOptions({
    queryKey: ["audit", limit],
    queryFn: () => api<AuditResponse>(`/audit?limit=${limit}`),
    refetchInterval: 15_000,
  });
}

export const sessionsQuery = queryOptions({
  queryKey: ["sessions"],
  queryFn: () => api<SessionsResponse>("/auth/sessions"),
});

export const appsQuery = queryOptions({
  queryKey: ["apps"],
  queryFn: () => api<AppsResponse>("/apps"),
  refetchInterval: 5000,
});

export function appQuery(id: string) {
  return queryOptions({
    queryKey: ["apps", id],
    queryFn: () => api<AppResponse>(`/apps/${id}`),
    refetchInterval: 3000,
  });
}

export function appEnvQuery(id: string) {
  return queryOptions({
    queryKey: ["apps", id, "env"],
    queryFn: () => api<EnvResponse>(`/apps/${id}/env`),
  });
}

export function deploymentsQuery(id: string) {
  return queryOptions({
    queryKey: ["apps", id, "deployments"],
    queryFn: () => api<DeploymentsResponse>(`/apps/${id}/deployments`),
    refetchInterval: 4000,
  });
}

export function deploymentQuery(appId: string, deploymentId: string) {
  return queryOptions({
    queryKey: ["apps", appId, "deployments", deploymentId],
    queryFn: () => api<DeploymentResponse>(`/apps/${appId}/deployments/${deploymentId}`),
    refetchInterval: (query) => {
      const status = query.state.data?.deployment.status;
      return status === "succeeded" || status === "failed" ? false : 1000;
    },
  });
}

export function filesQuery(appId: string, path: string) {
  return queryOptions({
    queryKey: ["apps", appId, "files", path],
    queryFn: () => api<FileListResponse>(`/apps/${appId}/files?path=${encodeURIComponent(path)}`),
  });
}

export function fileUsageQuery(appId: string) {
  return queryOptions({
    queryKey: ["apps", appId, "files-usage"],
    queryFn: () => api<FileUsageResponse>(`/apps/${appId}/files/usage`),
    staleTime: 30_000,
  });
}

function domainsInterval(data: DomainsResponse | undefined): number {
  const settled = data?.domains.every(
    (domain) => domain.dns.status === "ok" && domain.certificate.status === "active",
  );
  return settled ? 30_000 : 5000;
}

export const domainsQuery = queryOptions({
  queryKey: ["domains"],
  queryFn: () => api<DomainsResponse>("/domains"),
  refetchInterval: (query) => domainsInterval(query.state.data),
});

export function appDomainsQuery(appId: string) {
  return queryOptions({
    queryKey: ["apps", appId, "domains"],
    queryFn: () => api<DomainsResponse>(`/apps/${appId}/domains`),
    refetchInterval: (query) => domainsInterval(query.state.data),
  });
}

export const serverNetworkQuery = queryOptions({
  queryKey: ["server-network"],
  queryFn: () => api<ServerNetworkResponse>("/server/network"),
  staleTime: 60_000,
});
