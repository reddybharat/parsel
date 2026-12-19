import { useEffect, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft } from "lucide-react";

import { ParselMark } from "@/components/brand/ParselMark";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";

/**
 * The step shown last, so the next step knows which way it was reached.
 * shortcut: module state, so a full reload forgets it and the step just appears; move to router state if that matters.
 */
let lastStepIndex: number | null = null;

export const SETUP_STEPS = [
  { label: "Banks", path: "/setup/banks" },
  { label: "Import", path: "/setup/import" },
  { label: "Categories", path: "/setup/categories" },
  { label: "Budgets", path: "/setup/budgets" },
  { label: "Ask Parsel", path: "/setup/ai" },
] as const;

/**
 * Full-screen onboarding frame: brand, step list and account in the header, a scrolling
 * content column, and a footer with a hint on the left and the step's actions on the right.
 * `columnClassName` sets the column width; add `min-h-0` to bound its height instead of
 * letting the page scroll (the import step's review table scrolls inside itself).
 * Steps after the first get a Back button; `onBack` replaces its plain navigation.
 */
export function SetupLayout({
  title,
  description,
  hint,
  actions,
  columnClassName,
  onBack,
  children,
}: {
  title: string;
  description?: ReactNode;
  hint: ReactNode;
  actions: ReactNode;
  columnClassName: string;
  onBack?: () => void;
  children: ReactNode;
}): JSX.Element {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { username, email, logout } = useAuth();
  const current = SETUP_STEPS.findIndex((step) => step.path === pathname);
  // 1 = reached with Continue, -1 = with Back, 0 = first paint.
  const [direction] = useState(() => (lastStepIndex === null ? 0 : Math.sign(current - lastStepIndex)));
  useEffect(() => {
    lastStepIndex = current;
  }, [current]);

  function handleLogout(): void {
    logout();
    navigate("/", { replace: true });
  }

  return (
    <div className="flex h-dvh w-full flex-col bg-parsel-canvas text-parsel-text">
      <header className="flex h-16 shrink-0 items-center justify-between gap-3 border-b border-parsel-border bg-parsel-surface px-4 sm:px-8">
        <span className="flex items-center gap-2 text-xl font-bold tracking-[0.02em] text-parsel-primary">
          <ParselMark fit="fitted" className="h-[0.72em] w-[0.84em]" />
          Parsel
        </span>
        <nav aria-label="Setup steps">
          <ol className="flex items-center">
            {SETUP_STEPS.map((step, index) => {
              const done = index < current;
              const active = index === current;
              // The step just finished (reached by Continue) draws its tick and fills the line into this one.
              const justDone = direction > 0 && index === current - 1;
              const content = (
                <>
                  <span
                    className={cn(
                      "grid size-6 place-items-center border text-xs font-semibold transition-colors duration-200",
                      active && "border-primary bg-primary text-primary-foreground",
                      done && "border-parsel-nav-active-bg bg-parsel-nav-active-bg text-parsel-nav-active-text",
                      !active && !done && "border-parsel-border",
                    )}
                  >
                    {done ? (
                      <svg viewBox="0 0 12 12" className="size-3 fill-none stroke-current" strokeWidth={2.5} role="img" aria-label="Done">
                        <path className={justDone ? "tick-draw" : undefined} d="M2 6.5l2.5 2.5L10 3.5" />
                      </svg>
                    ) : (
                      index + 1
                    )}
                  </span>
                  {step.label}
                </>
              );
              return (
                <li
                  key={step.path}
                  aria-current={active ? "step" : undefined}
                  className={cn(
                    "items-center gap-2 text-[13px]",
                    active ? "flex font-semibold text-parsel-text" : "hidden sm:flex",
                    done ? "text-parsel-text" : !active && "text-parsel-muted",
                  )}
                >
                  {index > 0 ? (
                    <span aria-hidden="true" className="relative mx-3 hidden h-px w-9 overflow-hidden bg-parsel-border sm:block">
                      {index <= current ? (
                        <span
                          className={cn(
                            "absolute inset-0 bg-parsel-nav-active-bg",
                            direction > 0 && index === current && "line-fill",
                          )}
                        />
                      ) : null}
                    </span>
                  ) : null}
                  {done ? (
                    <Link
                      to={step.path}
                      className="flex items-center gap-2 underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {content}
                    </Link>
                  ) : (
                    content
                  )}
                </li>
              );
            })}
          </ol>
        </nav>
        <div className="flex min-w-0 items-center gap-3 text-[13px] text-parsel-muted">
          <span className="hidden truncate md:inline">{username ?? email}</span>
          <Button type="button" variant="ghost" size="sm" className="max-sm:h-11" onClick={handleLogout}>
            Log out
          </Button>
        </div>
      </header>

      <main className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <div
          className={cn(
            "mx-auto flex w-full flex-1 flex-col px-4 pb-8 pt-6 sm:pt-9",
            direction > 0 && "step-in-right",
            direction < 0 && "step-in-left",
            columnClassName,
          )}
        >
          <p className="text-[13px] font-semibold text-parsel-primary">
            Step {current + 1} of {SETUP_STEPS.length}
          </p>
          <h1 className="mb-2 mt-1.5 text-[22px] font-semibold leading-tight">{title}</h1>
          {description ? <p className="max-w-[64ch] text-sm text-parsel-muted">{description}</p> : null}
          {children}
        </div>
      </main>

      {/* The min height sits on the footer so a column's `min-h-*` can't override it. */}
      <footer className="flex shrink-0 border-t border-parsel-border bg-parsel-surface sm:min-h-[72px]">
        <div
          className={cn(
            "mx-auto flex w-full flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4",
            columnClassName,
          )}
        >
          <div className="text-xs text-parsel-muted" aria-live="polite">
            {hint}
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2 sm:shrink-0 sm:flex-nowrap max-sm:[&>*]:h-11 max-sm:[&>*]:flex-1">
            {current > 0 ? (
              <Button
                type="button"
                variant="ghost"
                onClick={onBack ?? (() => navigate(SETUP_STEPS[current - 1].path))}
              >
                <ArrowLeft aria-hidden />
                Back
              </Button>
            ) : null}
            {actions}
          </div>
        </div>
      </footer>
    </div>
  );
}
