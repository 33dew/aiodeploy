import type { PublicUser } from "@aiodeploy/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { databaseQuery } from "@/lib/databases";
import { appQuery } from "@/lib/queries";
import { CommandPalette } from "./command-palette";
import { CurrentUserContext } from "./current-user";
import { MobileHeader, MobileTabBar } from "./mobile-nav";
import { appIdFromPath, crumbsFor, databaseIdFromPath } from "./nav-items";
import { Sidebar } from "./sidebar";
import { Topbar } from "./topbar";

export function useLogout() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return useMutation({
    mutationFn: () => api<void>("/auth/logout", { method: "POST" }),
    onSettled: async () => {
      queryClient.clear();
      await navigate({ to: "/login" });
    },
  });
}

export function AppShell({ user }: { user: PublicUser }) {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const [drawerPath, setDrawerPath] = useState<string | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const logout = useLogout();
  const drawerOpen = drawerPath === pathname;
  const appId = appIdFromPath(pathname);
  const currentApp = useQuery({ ...appQuery(appId ?? ""), enabled: false });
  const databaseId = databaseIdFromPath(pathname);
  const currentDatabase = useQuery({ ...databaseQuery(databaseId ?? ""), enabled: false });
  const crumbs = crumbsFor(
    pathname,
    appId ? currentApp.data?.app.name : undefined,
    databaseId ? currentDatabase.data?.database.name : undefined,
  );

  const openPalette = useCallback(() => setPaletteOpen(true), []);
  const closePalette = useCallback(() => setPaletteOpen(false), []);
  const runLogout = useCallback(() => logout.mutate(), [logout]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <CurrentUserContext.Provider value={user}>
      <div className="flex h-full bg-bg">
        <aside className="hidden w-[232px] shrink-0 lg:flex">
          <Sidebar user={user} />
        </aside>

        {drawerOpen ? (
          <div className="fixed inset-0 z-40 flex lg:hidden">
            <button
              type="button"
              aria-label="Close menu"
              className="absolute inset-0 bg-[var(--overlay)]"
              onClick={() => setDrawerPath(null)}
            />
            <div className="relative flex w-[264px] max-w-[85vw]">
              <Sidebar user={user} onClose={() => setDrawerPath(null)} />
            </div>
          </div>
        ) : null}

        <div className="flex min-w-0 flex-1 flex-col">
          <div className="hidden lg:block">
            <Topbar crumbs={crumbs} onSearch={openPalette} />
          </div>
          <div className="lg:hidden">
            <MobileHeader onMenu={() => setDrawerPath(pathname)} onSearch={openPalette} />
          </div>
          <main className="flex-1 overflow-y-auto">
            <div className="content">
              <Outlet />
            </div>
          </main>
          <div className="lg:hidden">
            <MobileTabBar />
          </div>
        </div>

        {paletteOpen ? <CommandPalette onClose={closePalette} onLogout={runLogout} /> : null}
      </div>
    </CurrentUserContext.Provider>
  );
}
