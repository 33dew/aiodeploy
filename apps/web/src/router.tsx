import type { PublicUser } from "@aiodeploy/shared";
import { type QueryClient, useQuery } from "@tanstack/react-query";
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  Outlet,
  redirect,
} from "@tanstack/react-router";
import { z } from "zod";
import { AppShell } from "./components/app-shell";
import { isManagerRole } from "./components/current-user";
import { meQuery, setupStatusQuery } from "./lib/queries";
import { AccountPage } from "./pages/account";
import { AppConsolePage } from "./pages/apps/console";
import { AppDeploymentsPage } from "./pages/apps/deployments";
import { AppDomainsPage } from "./pages/apps/domains";
import { AppEnvironmentPage } from "./pages/apps/environment";
import { AppFilesPage } from "./pages/apps/files";
import { AppLayout } from "./pages/apps/layout";
import { AppsListPage } from "./pages/apps/list";
import { NewAppPage } from "./pages/apps/new";
import { AppOverviewPage } from "./pages/apps/overview";
import { AppSettingsPage } from "./pages/apps/settings";
import { DashboardPage } from "./pages/dashboard";
import { DatabaseBackupsPage } from "./pages/databases/backups";
import { DatabaseConsolePage } from "./pages/databases/console";
import { DatabaseDataPage } from "./pages/databases/data";
import { DatabaseLayout } from "./pages/databases/layout";
import { DatabasesListPage } from "./pages/databases/list";
import { DatabaseOverviewPage } from "./pages/databases/overview";
import { DomainsPage } from "./pages/domains";
import { InvitePage } from "./pages/invite";
import { LoginPage } from "./pages/login";
import { ServerPage } from "./pages/server";
import { SetupPage } from "./pages/setup";
import { UsersPage } from "./pages/users";

type RouterContext = { queryClient: QueryClient };

const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: Outlet,
});

const setupRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/setup",
  validateSearch: z.object({ token: z.string().optional().catch(undefined) }),
  beforeLoad: async ({ context }) => {
    const { needsSetup } = await context.queryClient.ensureQueryData(setupStatusQuery);
    if (!needsSetup) {
      throw redirect({ to: "/login" });
    }
  },
  component: function SetupRouteComponent() {
    const { token } = setupRoute.useSearch();
    return <SetupPage token={token ?? ""} />;
  },
});

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/login",
  beforeLoad: async ({ context }) => {
    const { needsSetup } = await context.queryClient.ensureQueryData(setupStatusQuery);
    if (needsSetup) {
      throw redirect({ to: "/setup" });
    }
    const user = await context.queryClient.ensureQueryData(meQuery);
    if (user) {
      throw redirect({ to: "/" });
    }
  },
  component: LoginPage,
});

const appRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "app",
  beforeLoad: async ({ context }) => {
    const user = await context.queryClient.ensureQueryData(meQuery);
    if (!user) {
      const { needsSetup } = await context.queryClient.fetchQuery(setupStatusQuery);
      throw redirect({ to: needsSetup ? "/setup" : "/login" });
    }
    return { user };
  },
  component: function AppRouteComponent() {
    const { user } = appRoute.useRouteContext();
    return <AppShell user={user} />;
  },
});

const dashboardRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/",
  component: DashboardPage,
});

const serverRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/server",
  component: ServerPage,
});

const accountRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/account",
  component: function AccountRouteComponent() {
    const { user } = accountRoute.useRouteContext();
    const me = useQuery(meQuery);
    return <AccountPage user={me.data ?? user} />;
  },
});

const appsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/apps",
  component: AppsListPage,
});

function requireManager(user: PublicUser) {
  if (!isManagerRole(user.role)) {
    throw redirect({ to: "/" });
  }
}

const newAppRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/apps/new",
  beforeLoad: ({ context }) => requireManager(context.user),
  component: NewAppPage,
});

const appDetailRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/apps/$appId",
  component: function AppDetailRouteComponent() {
    const { appId } = appDetailRoute.useParams();
    return <AppLayout appId={appId} />;
  },
});

const appOverviewRoute = createRoute({
  getParentRoute: () => appDetailRoute,
  path: "/",
  component: AppOverviewPage,
});

const appConsoleRoute = createRoute({
  getParentRoute: () => appDetailRoute,
  path: "/console",
  component: AppConsolePage,
});

const appDeploymentsRoute = createRoute({
  getParentRoute: () => appDetailRoute,
  path: "/deployments",
  validateSearch: z.object({ open: z.string().optional().catch(undefined) }),
  component: function AppDeploymentsRouteComponent() {
    const { open } = appDeploymentsRoute.useSearch();
    const navigate = appDeploymentsRoute.useNavigate();
    return (
      <AppDeploymentsPage
        open={open}
        onOpenChange={(next) => void navigate({ search: { open: next }, replace: true })}
      />
    );
  },
});

const appFilesRoute = createRoute({
  getParentRoute: () => appDetailRoute,
  path: "/files",
  validateSearch: z.object({ path: z.string().optional().catch(undefined) }),
  component: function AppFilesRouteComponent() {
    const { path } = appFilesRoute.useSearch();
    const navigate = appFilesRoute.useNavigate();
    return (
      <AppFilesPage
        path={path ?? ""}
        onPathChange={(next) => void navigate({ search: { path: next || undefined } })}
      />
    );
  },
});

const appEnvironmentRoute = createRoute({
  getParentRoute: () => appDetailRoute,
  path: "/environment",
  component: AppEnvironmentPage,
});

const appDomainsRoute = createRoute({
  getParentRoute: () => appDetailRoute,
  path: "/domains",
  component: AppDomainsPage,
});

const databasesRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/databases",
  beforeLoad: ({ context }) => requireManager(context.user),
  component: DatabasesListPage,
});

const databaseDetailRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/databases/$databaseId",
  beforeLoad: ({ context }) => requireManager(context.user),
  component: function DatabaseDetailRouteComponent() {
    const { databaseId } = databaseDetailRoute.useParams();
    return <DatabaseLayout key={databaseId} databaseId={databaseId} />;
  },
});

const databaseOverviewRoute = createRoute({
  getParentRoute: () => databaseDetailRoute,
  path: "/",
  component: DatabaseOverviewPage,
});

const databaseDataRoute = createRoute({
  getParentRoute: () => databaseDetailRoute,
  path: "/data",
  component: DatabaseDataPage,
});

const databaseConsoleRoute = createRoute({
  getParentRoute: () => databaseDetailRoute,
  path: "/console",
  component: DatabaseConsolePage,
});

const databaseBackupsRoute = createRoute({
  getParentRoute: () => databaseDetailRoute,
  path: "/backups",
  component: DatabaseBackupsPage,
});

const domainsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/domains",
  beforeLoad: ({ context }) => requireManager(context.user),
  component: DomainsPage,
});

const appSettingsRoute = createRoute({
  getParentRoute: () => appDetailRoute,
  path: "/settings",
  component: AppSettingsPage,
});

const usersRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/users",
  beforeLoad: ({ context }) => requireManager(context.user),
  component: function UsersRouteComponent() {
    const { user } = usersRoute.useRouteContext();
    return <UsersPage user={user} />;
  },
});

const inviteRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/invite/$token",
  component: function InviteRouteComponent() {
    const { token } = inviteRoute.useParams();
    return <InvitePage token={token} />;
  },
});

const routeTree = rootRoute.addChildren([
  setupRoute,
  loginRoute,
  inviteRoute,
  appRoute.addChildren([
    dashboardRoute,
    appsRoute,
    newAppRoute,
    appDetailRoute.addChildren([
      appOverviewRoute,
      appConsoleRoute,
      appDeploymentsRoute,
      appFilesRoute,
      appEnvironmentRoute,
      appDomainsRoute,
      appSettingsRoute,
    ]),
    databasesRoute,
    databaseDetailRoute.addChildren([
      databaseOverviewRoute,
      databaseDataRoute,
      databaseConsoleRoute,
      databaseBackupsRoute,
    ]),
    domainsRoute,
    usersRoute,
    serverRoute,
    accountRoute,
  ]),
]);

export function createAppRouter(queryClient: QueryClient) {
  return createRouter({
    routeTree,
    context: { queryClient },
    defaultPreload: "intent",
    defaultPreloadStaleTime: 0,
  });
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
