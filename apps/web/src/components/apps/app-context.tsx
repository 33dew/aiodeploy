import type { AppDetail } from "@aiodeploy/shared";
import { createContext, useContext } from "react";

export const AppContext = createContext<AppDetail | null>(null);

export function useCurrentApp(): AppDetail {
  const app = useContext(AppContext);
  if (!app) {
    throw new Error("useCurrentApp must be used inside an app page");
  }
  return app;
}
