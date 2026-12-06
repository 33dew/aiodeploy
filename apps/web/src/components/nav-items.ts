import type { LinkProps } from "@tanstack/react-router";
import {
  Database,
  Globe,
  Layers,
  LayoutGrid,
  type LucideIcon,
  Server,
  UserRound,
  Users,
} from "lucide-react";

export type NavItem = {
  to: NonNullable<LinkProps["to"]>;
  label: string;
  short: string;
  icon: LucideIcon;
};

export const navItems: NavItem[] = [
  { to: "/", label: "Dashboard", short: "Home", icon: LayoutGrid },
  { to: "/apps", label: "Apps", short: "Apps", icon: Layers },
  { to: "/databases", label: "Databases", short: "Data", icon: Database },
  { to: "/domains", label: "Domains", short: "Domains", icon: Globe },
  { to: "/users", label: "Users", short: "Users", icon: Users },
  { to: "/server", label: "Server", short: "Server", icon: Server },
];

export const accountItem: NavItem = {
  to: "/account",
  label: "Account",
  short: "Account",
  icon: UserRound,
};

export const mobileTabs: NavItem[] = navItems.filter((item) =>
  ["/", "/apps", "/databases", "/server"].includes(item.to),
);

export function isActive(item: NavItem, pathname: string): boolean {
  return item.to === "/" ? pathname === "/" : pathname.startsWith(item.to);
}

export function titleFor(pathname: string): string {
  if (pathname.startsWith(accountItem.to)) {
    return accountItem.label;
  }
  return navItems.find((item) => isActive(item, pathname))?.label ?? "aiodeploy";
}

const APP_SECTIONS: Record<string, string> = {
  "": "Overview",
  console: "Console",
  files: "Files",
  deployments: "Deployments",
  environment: "Environment",
  domains: "Domains",
  settings: "Settings",
};

export function appIdFromPath(pathname: string): string | undefined {
  const id = pathname.match(/^\/apps\/([^/]+)/)?.[1];
  return id && id !== "new" ? id : undefined;
}

export function crumbsFor(pathname: string, appName?: string): string[] {
  if (pathname === "/apps/new") {
    return ["Apps", "New app"];
  }
  const match = pathname.match(/^\/apps\/[^/]+\/?([^/]*)/);
  if (match) {
    return ["Apps", appName ?? "…", APP_SECTIONS[match[1] ?? ""] ?? "Overview"];
  }
  return [titleFor(pathname)];
}
