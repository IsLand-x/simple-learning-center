import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { lazy, Suspense, useEffect, type ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes, useSearchParams } from "react-router-dom";
import { AppShell } from "@/components/AppShell";
import { Skeleton } from "@/components/ui/skeleton";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { LoginPage, resolveSafeNextPath } from "@/features/auth/LoginPage";
import { ApiError } from "@/lib/api";
import { authClient } from "@/lib/auth-client";
import { resolveTheme, useUiStore } from "@/stores/ui-store";

const loadLibraryPage = () =>
  import("@/features/library/LibraryPage").then((m) => ({ default: m.LibraryPage }));
const loadReaderPage = () =>
  import("@/features/reader/ReaderPage").then((m) => ({ default: m.ReaderPage }));
const loadSettingsPage = () =>
  import("@/features/settings/SettingsPage").then((m) => ({ default: m.SettingsPage }));

const OAuthAuthorizePage = lazy(() =>
  import("@/features/auth/OAuthAuthorizePage").then((m) => ({ default: m.OAuthAuthorizePage })),
);

const LibraryPage = lazy(loadLibraryPage);
const ReaderPage = lazy(loadReaderPage);
const SettingsPage = lazy(loadSettingsPage);
const BookSharePage = lazy(() =>
  import("@/features/share/BookSharePage").then((m) => ({ default: m.BookSharePage })),
);

let redirectingForAuth = false;

function handleUnauthorizedError(err: unknown) {
  if (!(err instanceof ApiError) || err.status !== 401) return;
  if (
    typeof window === "undefined" ||
    window.location.pathname === "/login" ||
    window.location.pathname.startsWith("/share/") ||
    redirectingForAuth
  ) {
    return;
  }
  redirectingForAuth = true;
  queryClient.clear();
  const next =
    window.location.pathname === "/oauth/authorize"
      ? `?next=${encodeURIComponent(`${window.location.pathname}${window.location.search}`)}`
      : "";
  window.location.replace(`/login${next}`);
}

const queryClient = new QueryClient({
  queryCache: new QueryCache({ onError: handleUnauthorizedError }),
  mutationCache: new MutationCache({ onError: handleUnauthorizedError }),
  defaultOptions: {
    queries: {
      retry: (failureCount, err) =>
        !(err instanceof ApiError && err.status >= 400 && err.status < 500) && failureCount < 1,
      refetchOnWindowFocus: false,
    },
  },
});

function ThemeSync() {
  const themeMode = useUiStore((s) => s.themeMode);

  useEffect(() => {
    const apply = () => {
      const resolved = resolveTheme(themeMode);
      useUiStore.getState().setResolvedTheme(resolved);
      document.documentElement.classList.toggle("dark", resolved === "dark");
      document.documentElement.style.colorScheme = resolved;
      const themeColor = resolved === "dark" ? "#191919" : "#ffffff";
      document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => {
        meta.setAttribute("content", themeColor);
      });
    };
    apply();

    if (themeMode === "system") {
      const mq = window.matchMedia("(prefers-color-scheme: dark)");
      mq.addEventListener("change", apply);
      return () => mq.removeEventListener("change", apply);
    }
  }, [themeMode]);

  return null;
}

function PageFallback() {
  return (
    <div className="flex h-full w-full items-center justify-center bg-background">
      <div className="flex w-64 flex-col gap-3">
        <Skeleton className="h-6 w-3/4" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-2/3" />
      </div>
    </div>
  );
}

function ProtectedShell({
  children,
  preload,
}: {
  children: ReactNode;
  preload?: () => Promise<unknown>;
}) {
  const { data: session, isPending } = authClient.useSession();

  // Start loading the route's lazy JS chunk in parallel with session verification
  // so authenticated refreshes don't pay an extra waterfall round-trip.
  useEffect(() => {
    if (preload) void preload();
  }, [preload]);

  if (isPending) {
    return (
      <div className="flex h-dvh w-screen items-center justify-center bg-background">
        <PageFallback />
      </div>
    );
  }

  if (!session?.user) {
    return <Navigate to="/login" replace />;
  }

  return (
    <AppShell>
      <Suspense fallback={<PageFallback />}>{children}</Suspense>
    </AppShell>
  );
}

function LoginRoute() {
  const { data: session, isPending } = authClient.useSession();
  const [searchParams] = useSearchParams();
  if (isPending) return null;
  if (session?.user) {
    return <Navigate to={resolveSafeNextPath(searchParams.get("next"))} replace />;
  }
  return <LoginPage />;
}

export function App() {
  const resolvedTheme = useUiStore((s) => s.resolvedTheme);

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider delayDuration={300}>
        <ThemeSync />
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<LoginRoute />} />
            <Route
              path="/oauth/authorize"
              element={
                <Suspense fallback={<PageFallback />}>
                  <OAuthAuthorizePage />
                </Suspense>
              }
            />
            <Route
              path="/share/:token"
              element={
                <Suspense fallback={<PageFallback />}>
                  <BookSharePage />
                </Suspense>
              }
            />
            <Route
              path="/"
              element={
                <ProtectedShell preload={loadLibraryPage}>
                  <LibraryPage />
                </ProtectedShell>
              }
            />
            <Route
              path="/books/:bookId"
              element={
                <ProtectedShell preload={loadReaderPage}>
                  <ReaderPage />
                </ProtectedShell>
              }
            />
            <Route
              path="/settings"
              element={
                <ProtectedShell preload={loadSettingsPage}>
                  <SettingsPage />
                </ProtectedShell>
              }
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
        <Toaster theme={resolvedTheme} />
      </TooltipProvider>
    </QueryClientProvider>
  );
}
