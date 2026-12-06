import type { DatabaseDetail, DatabaseResponse } from "@aiodeploy/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/form-errors";

export type DatabaseAction = "start" | "stop" | "restart";

const DONE: Record<DatabaseAction, string> = {
  start: "started",
  stop: "stopped",
  restart: "restarted",
};

export function useDatabaseAction(database: DatabaseDetail) {
  const queryClient = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: (action: DatabaseAction) =>
      api<DatabaseResponse>(`/databases/${database.id}/${action}`, { method: "POST" }),
    onSuccess: (_result, action) => {
      void queryClient.invalidateQueries({ queryKey: ["databases"] });
      toast.show({ tone: "ok", title: `${database.name} ${DONE[action]}` });
    },
    onError: (error, action) =>
      toast.show({
        tone: "err",
        title: `Could not ${action} ${database.name}`,
        description: errorMessage(error),
      }),
  });
}
