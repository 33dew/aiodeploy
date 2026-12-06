import { AlertTriangle, Check, Info, X } from "lucide-react";
import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from "react";
import { Button } from "./button";

type ToastTone = "ok" | "err" | "info";

type Toast = { id: number; tone: ToastTone; title: string; description?: string };

type ToastApi = {
  show: (toast: Omit<Toast, "id">) => void;
};

const ToastContext = createContext<ToastApi | null>(null);

const ICONS = { ok: Check, err: AlertTriangle, info: Info } as const;
const COLORS = { ok: "var(--ok)", err: "var(--err)", info: "var(--ac2)" } as const;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const dismiss = useCallback((id: number) => {
    setToasts((items) => items.filter((item) => item.id !== id));
  }, []);

  const show = useCallback(
    (toast: Omit<Toast, "id">) => {
      const id = Date.now() + Math.random();
      setToasts((items) => [...items.slice(-3), { ...toast, id }]);
      window.setTimeout(() => dismiss(id), toast.tone === "err" ? 8000 : 4000);
    },
    [dismiss],
  );

  const api = useMemo(() => ({ show }), [show]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        className="pointer-events-none fixed right-4 bottom-4 z-[60] flex flex-col items-end gap-2 max-lg:bottom-24 max-sm:left-4"
        aria-live="polite"
      >
        {toasts.map((toast) => {
          const Icon = ICONS[toast.tone];
          return (
            <div
              key={toast.id}
              className="toast pointer-events-auto"
              style={
                toast.tone === "err"
                  ? { borderColor: "color-mix(in srgb, var(--err) 45%, var(--bd2))" }
                  : undefined
              }
            >
              <span style={{ color: COLORS[toast.tone] }}>
                <Icon size={16} strokeWidth={1.7} aria-hidden="true" />
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="font-medium">{toast.title}</span>
                {toast.description ? (
                  <span className="faint" style={{ fontSize: 12 }}>
                    {toast.description}
                  </span>
                ) : null}
              </span>
              <Button
                variant="ghost"
                size="sm"
                icon
                aria-label="Dismiss"
                onClick={() => dismiss(toast.id)}
              >
                <X strokeWidth={1.7} />
              </Button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error("useToast must be used inside ToastProvider");
  }
  return context;
}
