import type { ActionResponse } from "@aiodeploy/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/components/ui/toast";
import { api } from "./api";
import { errorMessage } from "./form-errors";

export type AppAction = "start" | "stop" | "restart" | "redeploy";

const DONE: Record<AppAction, string> = {
  start: "started",
  stop: "stopped",
  restart: "restarted",
  redeploy: "redeploying",
};

export function useAppAction() {
  const queryClient = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: ({ id, action }: { id: string; name: string; action: AppAction }) =>
      api<ActionResponse>(`/apps/${id}/${action}`, { method: "POST" }),
    onSuccess: (result, { name, action }) => {
      void queryClient.invalidateQueries({ queryKey: ["apps"] });
      toast.show({
        tone: "ok",
        title: `${name} ${DONE[action]}`,
        description: result.deploymentId ? "A new deployment was started." : undefined,
      });
    },
    onError: (error, { name, action }) => {
      toast.show({
        tone: "err",
        title: `Could not ${action} ${name}`,
        description: errorMessage(error),
      });
    },
  });
}
