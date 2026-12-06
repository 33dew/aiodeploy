import type { QueryClient } from "@tanstack/react-query";
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  Outlet,
  redirect,
} from "@tanstack/react-router";
import { Database, type LucideIcon, Users } from "lucide-react";
import { z } from "zod";
import { AppShell } from "./components/app-shell";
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
import { DomainsPage } from "./pages/domains";
import { LoginPage } from "./pages/login";
import { PlaceholderPage } from "./pages/placeholder";
import { ServerPage } from "./pages/server";
import { SetupPage } from "./pages/setup";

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
    return <AccountPage user={user} />;
  },
});

const appsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/apps",
  component: AppsListPage,
});

const newAppRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/apps/new",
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

const domainsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/domains",
  component: DomainsPage,
});

const appSettingsRoute = createRoute({
  getParentRoute: () => appDetailRoute,
  path: "/settings",
  component: AppSettingsPage,
});

function placeholder<const TPath extends string>(
  path: TPath,
  props: { title: string; icon: LucideIcon; emptyTitle: string; description: string },
) {
  return createRoute({
    getParentRoute: () => appRoute,
    path,
    component: () => <PlaceholderPage {...props} />,
  });
}

const routeTree = rootRoute.addChildren([
  setupRoute,
  loginRoute,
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
    placeholder("/databases", {
      title: "Databases",
      icon: Database,
      emptyTitle: "No databases yet",
      description:
        "Spin up PostgreSQL, MySQL, Redis or MongoDB in one click and connect it to an app.",
    }),
    domainsRoute,
    placeholder("/users", {
      title: "Users",
      icon: Users,
      emptyTitle: "Just you for now",
      description:
        "Invite friends or teammates with a one-time link and choose what each app lets them do.",
    }),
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
