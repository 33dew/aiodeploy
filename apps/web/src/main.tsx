import { QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ToastProvider } from "./components/ui/toast";
import { ApiError } from "./lib/api";
import { meQuery } from "./lib/queries";
import { applyTheme, useSystemThemeSync } from "./lib/theme";
import { createAppRouter } from "./router";
import "./styles.css";

applyTheme();

const queryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: (error, query) => {
      if (
        error instanceof ApiError &&
        error.status === 401 &&
        query.queryKey[0] !== meQuery.queryKey[0]
      ) {
        queryClient.setQueryData(meQuery.queryKey, null);
        void router.navigate({ to: "/login" });
      }
    },
  }),
  defaultOptions: {
    queries: { retry: 1, refetchOnWindowFocus: false },
  },
});

const router = createAppRouter(queryClient);

function App() {
  useSystemThemeSync();
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </QueryClientProvider>
  );
}

const root = document.getElementById("root");
if (!root) {
  throw new Error("Root element not found");
}

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
