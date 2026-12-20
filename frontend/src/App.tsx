import { lazy, Suspense, type ComponentType, type LazyExoticComponent } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { Navigate, Outlet, Route, Routes } from "react-router-dom";

import { RequireAuth } from "./components/auth/RequireAuth";
import { RequireProfileBanks } from "./components/auth/RequireProfileBanks";
import { LatticeLoader } from "./components/ui/lattice-loader";
import { AuthProvider } from "./lib/auth";
import { queryClient } from "./lib/queryClient";
import { ThemeProvider } from "./lib/theme";
import { cn } from "./lib/utils";
import { AuthPage } from "./pages/AuthPage";
import { LandingPage } from "./pages/LandingPage";

/** Signed-in pages load on first visit, so the landing and sign-in pages don't download the whole app. */
function lazyPage<P extends object>(load: () => Promise<ComponentType<P>>): LazyExoticComponent<ComponentType<P>> {
  return lazy(async () => ({ default: await load() }));
}

const AppShell = lazyPage(() => import("./components/layout/AppShell").then((m) => m.AppShell));
const AddPage = lazyPage(() => import("./pages/AddPage").then((m) => m.AddPage));
const BankSetupPage = lazyPage(() => import("./pages/BankSetupPage").then((m) => m.BankSetupPage));
const ChatPage = lazyPage(() => import("./pages/ChatPage").then((m) => m.ChatPage));
const OverviewPage = lazyPage(() => import("./pages/OverviewPage").then((m) => m.OverviewPage));
const SearchPage = lazyPage(() => import("./pages/SearchPage").then((m) => m.SearchPage));
const SettingsPage = lazyPage(() => import("./pages/SettingsPage").then((m) => m.SettingsPage));
const SetupAiPage = lazyPage(() => import("./pages/SetupAiPage").then((m) => m.SetupAiPage));
const SetupBudgetsPage = lazyPage(() => import("./pages/SetupBudgetsPage").then((m) => m.SetupBudgetsPage));
const SetupCategoriesPage = lazyPage(() => import("./pages/SetupCategoriesPage").then((m) => m.SetupCategoriesPage));
const SetupImportPage = lazyPage(() => import("./pages/SetupImportPage").then((m) => m.SetupImportPage));

function PageLoading({ className }: { className: string }): JSX.Element {
  return (
    <div role="status" className={cn("flex w-full items-center justify-center text-parsel-primary", className)}>
      <LatticeLoader />
      <span className="sr-only">Loading…</span>
    </div>
  );
}

function AuthenticatedShell() {
  return (
    <AppShell>
      <div className="flex h-full min-h-0 flex-col [&>*]:h-full [&>*]:min-h-0">
        <Suspense fallback={<PageLoading className="h-full" />}>
          <Outlet />
        </Suspense>
      </div>
    </AppShell>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <Suspense fallback={<PageLoading className="h-screen" />}>
            <Routes>
              <Route path="/" element={<LandingPage />} />
              <Route path="/login" element={<AuthPage mode="login" />} />
              <Route path="/register" element={<AuthPage mode="register" />} />
              <Route element={<RequireAuth />}>
                <Route path="/setup/banks" element={<BankSetupPage />} />
                <Route element={<RequireProfileBanks />}>
                  <Route path="/setup/import" element={<SetupImportPage />} />
                  <Route path="/setup/categories" element={<SetupCategoriesPage />} />
                  <Route path="/setup/budgets" element={<SetupBudgetsPage />} />
                  <Route path="/setup/ai" element={<SetupAiPage />} />
                  <Route element={<AuthenticatedShell />}>
                    <Route path="/overview" element={<OverviewPage />} />
                    <Route path="/ledger/search" element={<SearchPage />} />
                    <Route path="/ledger/add" element={<AddPage />} />
                    <Route path="/chat" element={<ChatPage />} />
                    <Route path="/settings" element={<SettingsPage />} />
                  </Route>
                </Route>
              </Route>
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </AuthProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}
