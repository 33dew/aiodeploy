import type { DatabaseDetail } from "@aiodeploy/shared";
import { createContext, useContext } from "react";

export const DatabaseContext = createContext<DatabaseDetail | null>(null);

export function useCurrentDatabase(): DatabaseDetail {
  const database = useContext(DatabaseContext);
  if (!database) {
    throw new Error("useCurrentDatabase must be used inside a database page");
  }
  return database;
}
