import type { PublicUser, Role } from "@aiodeploy/shared";
import { createContext, useContext } from "react";

export const CurrentUserContext = createContext<PublicUser | null>(null);

export function isManagerRole(role: Role): boolean {
  return role === "owner" || role === "admin";
}

export function useCurrentUser(): PublicUser {
  const user = useContext(CurrentUserContext);
  if (!user) {
    throw new Error("useCurrentUser must be used inside the app shell");
  }
  return user;
}

export function useIsManager(): boolean {
  return isManagerRole(useCurrentUser().role);
}
