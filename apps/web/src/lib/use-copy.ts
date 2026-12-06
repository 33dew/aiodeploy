import { useCallback } from "react";
import { useToast } from "@/components/ui/toast";

export function useCopy() {
  const toast = useToast();
  return useCallback(
    async (text: string, label = "Copied to clipboard") => {
      try {
        await navigator.clipboard.writeText(text);
        toast.show({ tone: "info", title: label });
      } catch {
        toast.show({
          tone: "err",
          title: "Could not copy",
          description: "Clipboard access was denied.",
        });
      }
    },
    [toast],
  );
}
