import { useEffect, useId, useState, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { setCategoryLimits } from "@/api/tracker";
import { MAX_CARDS } from "@/components/dashboard/CategoryBudgetCards";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { invalidateDashboardOverview } from "@/lib/dashboardQuery";
import { formatInrAmount } from "@/lib/format";
import { setTrackerConfigCategories } from "@/lib/trackerConfigQuery";
import { cn } from "@/lib/utils";
import type { Category } from "@/lib/types";

/** Mirrors MAX_CATEGORY_MONTHLY_LIMIT in backend/tracker/constants.py. */
export const MAX_MONTHLY_BUDGET = 10_000_000;
const AMOUNT_ERROR = "Enter an amount above ₹0.";
const AMOUNT_TOO_HIGH_ERROR = "Enter at most ₹1,00,00,000.";
const columnHeadClass = "text-[11px] font-semibold uppercase tracking-[0.06em] text-parsel-muted";
/** How long refilled amounts take to count to their new value. */
const AMOUNT_TWEEN_MS = 320;

function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function inputId(name: string): string {
  // Encoded, not slugged: "Food & Drink" and "Food Drink" (or two non-Latin names) must not share an id.
  return `budget-${encodeURIComponent(name)}`;
}

function sameSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  return a.size === b.size && [...a].every((name) => b.has(name));
}

/**
 * Inline monthly budgets with a per-row "Dashboard" pick; one save sends every edit.
 * `initialLimits` pre-fills amounts as unsaved edits (remount with `key` to replace them).
 * `saveBarTarget` moves the status + submit into a host's footer (the setup flow), where
 * `idleHint` explains why Save is disabled before anything is entered.
 * `countFrom` (with `initialLimits`) makes each refilled amount count from its old value and blink.
 */
export function CategoryLimits({
  categories,
  rowActions,
  rowClassName,
  initialLimits,
  submitLabel = "Save changes",
  onSaved,
  saveBarTarget,
  idleHint,
  countFrom,
}: {
  categories: Category[];
  rowActions?: (category: Category) => ReactNode;
  rowClassName?: (category: Category) => string | undefined;
  initialLimits?: Record<string, number>;
  submitLabel?: string;
  onSaved?: () => void;
  saveBarTarget?: HTMLElement | null;
  idleHint?: string;
  countFrom?: Record<string, number>;
}): JSX.Element {
  const formId = useId();
  // Amounts that refill to a new value; they start at the old one and count over.
  const [moving] = useState<Array<[string, number, number]>>(() =>
    countFrom && !prefersReducedMotion()
      ? Object.entries(initialLimits ?? {})
          .filter(([name, to]) => (countFrom[name] ?? 0) !== to)
          .map(([name, to]) => [name, countFrom[name] ?? 0, to])
      : [],
  );
  const [drafts, setDrafts] = useState<Record<string, string>>(() => ({
    ...Object.fromEntries(Object.entries(initialLimits ?? {}).map(([name, value]) => [name, String(value)])),
    ...Object.fromEntries(moving.map(([name, from]) => [name, String(from)])),
  }));

  useEffect(() => {
    if (moving.length === 0) return;
    const start = performance.now();
    let frame = 0;
    const step = (now: number): void => {
      const t = Math.min(1, (now - start) / AMOUNT_TWEEN_MS);
      const eased = 1 - (1 - t) ** 3;
      setDrafts((prev) => ({
        ...prev,
        ...Object.fromEntries(moving.map(([name, from, to]) => [name, String(Math.round(from + (to - from) * eased))])),
      }));
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [moving]);
  const [picks, setPicks] = useState<ReadonlySet<string> | null>(null);
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const budgetable = categories
    .filter((item) => item.budgetable)
    .sort((a, b) => a.name.localeCompare(b.name));
  const notBudgeted = categories.filter((item) => !item.budgetable);

  const savedText = (item: Category): string =>
    item.monthly_limit === null ? "" : String(item.monthly_limit);
  const amountText = (item: Category): string => drafts[item.name] ?? savedText(item);
  const isDirty = (item: Category): boolean => {
    const text = amountText(item).trim();
    return (text === "" ? null : Number(text)) !== item.monthly_limit;
  };

  const savedPicks: ReadonlySet<string> = new Set(
    budgetable.filter((item) => item.on_dashboard).map((item) => item.name),
  );
  const activePicks = picks ?? savedPicks;
  const pickedCount = budgetable.filter(
    (item) => activePicks.has(item.name) && amountText(item).trim() !== "",
  ).length;
  const atMax = pickedCount >= MAX_CARDS;
  const dirtyRows = budgetable.filter(isDirty);
  const picksChanged = picks !== null && !sameSet(picks, savedPicks);
  const pickChanges = picksChanged
    ? budgetable.filter((item) => picks.has(item.name) !== savedPicks.has(item.name)).length
    : 0;
  const changeCount = dirtyRows.length + pickChanges;

  function setAmount(item: Category, value: string): void {
    setDrafts((prev) => ({ ...prev, [item.name]: value }));
    setRowErrors((prev) => {
      const next = { ...prev };
      delete next[item.name];
      return next;
    });
    setError(null);
    if (value.trim() === "" && activePicks.has(item.name)) {
      const next = new Set(activePicks);
      next.delete(item.name);
      setPicks(next);
    }
  }

  function setPicked(item: Category, checked: boolean): void {
    const next = new Set(activePicks);
    if (checked) next.add(item.name);
    else next.delete(item.name);
    setPicks(next);
    setError(null);
  }

  async function handleSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
    const limits: Record<string, number | null> = {};
    const errors: Record<string, string> = {};
    for (const item of dirtyRows) {
      const text = amountText(item).trim();
      const value = text === "" ? null : Number(text);
      if (value !== null && (!Number.isFinite(value) || value <= 0)) errors[item.name] = AMOUNT_ERROR;
      else if (value !== null && value > MAX_MONTHLY_BUDGET) errors[item.name] = AMOUNT_TOO_HIGH_ERROR;
      else limits[item.name] = value;
    }
    setRowErrors(errors);
    const invalid = Object.keys(errors);
    if (invalid.length > 0) {
      setError(null);
      document.getElementById(inputId(invalid[0]))?.focus();
      return;
    }
    const dashboard = picksChanged
      ? budgetable
          .filter((item) => picks.has(item.name) && amountText(item).trim() !== "")
          .map((item) => item.name)
      : null;
    setBusy(true);
    setError(null);
    try {
      const updated = await setCategoryLimits(limits, dashboard);
      setTrackerConfigCategories(updated);
      void invalidateDashboardOverview();
      setDrafts({});
      setPicks(null);
      onSaved?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save budgets.");
    } finally {
      setBusy(false);
    }
  }

  const disabledReason = changeCount === 0 && !busy && Boolean(idleHint);
  // In a host footer the status leads the row (and takes its own line on phones), before the host's buttons.
  const saveBar = (
    <>
      <p
        id={`${formId}-status`}
        className={cn(
          "min-w-0 text-xs",
          saveBarTarget ? "order-first max-sm:w-full sm:text-right" : "flex-1 text-right",
        )}
        aria-live="polite"
      >
        {error ? (
          <span role="alert" className="text-destructive">
            {error}
          </span>
        ) : Object.keys(rowErrors).length > 0 ? (
          <span className="text-destructive">Fix the highlighted amounts. Nothing was saved.</span>
        ) : changeCount > 0 ? (
          <span className="text-parsel-muted">
            <span key={changeCount} className="count-pop inline-block font-semibold text-parsel-text">
              {changeCount}
            </span>{" "}
            unsaved change{changeCount === 1 ? "" : "s"}
          </span>
        ) : disabledReason ? (
          <span className="text-parsel-muted">{idleHint}</span>
        ) : null}
      </p>
      <Button
        type="submit"
        form={formId}
        className={cn("max-sm:h-11", saveBarTarget ? "max-sm:flex-1" : "max-sm:w-full")}
        disabled={changeCount === 0}
        busy={busy}
        aria-describedby={disabledReason ? `${formId}-status` : undefined}
      >
        {busy ? "Saving…" : submitLabel}
      </Button>
    </>
  );

  // Rows without action buttons are narrow enough to sit in two columns on wide screens.
  const half = Math.ceil(budgetable.length / 2);
  const columns = rowActions ? [budgetable] : [budgetable.slice(0, half), budgetable.slice(half)];
  const columnHead = (extraClass?: string) => (
    <div
      aria-hidden
      className={cn(
        "flex h-[30px] items-center justify-between border-b border-parsel-border",
        columnHeadClass,
        extraClass,
      )}
    >
      <span>Category</span>
      <span className="flex items-center">
        <span className="w-16 text-center max-sm:text-[10px] max-sm:tracking-normal sm:w-20">Dashboard</span>
        <span className="w-28 sm:w-36">Budget</span>
      </span>
    </div>
  );

  return (
    <form id={formId} onSubmit={(e) => void handleSubmit(e)} noValidate>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
        <h3 className="text-xs font-semibold uppercase tracking-[0.06em]">Monthly budgets</h3>
        <p className="text-xs text-parsel-muted" aria-live="polite">
          {pickedCount === 0 ? (
            <>
              <span className="font-semibold text-parsel-text">Auto · top spending</span> · Pick up to{" "}
              {MAX_CARDS} to choose yourself
            </>
          ) : (
            <>
              <span className={cn("tabular-nums", atMax && "font-semibold text-parsel-text")}>
                {pickedCount} / {MAX_CARDS}
              </span>{" "}
              on dashboard
            </>
          )}
          {" · "}
          {/* Also the accessible description of every disabled pick box. */}
          <span id={`${formId}-pick-hint`}>
            {atMax ? `The dashboard shows up to ${MAX_CARDS}. Uncheck one to pick another.` : "Set an amount to pin"}
          </span>
        </p>
      </div>

      <div className={cn("grid gap-x-10", columns.length > 1 && "lg:grid-cols-2")}>
        {columns.map((rows, index) => (
          <div key={index}>
            {columnHead(index > 0 ? "hidden lg:flex" : undefined)}
            {rows.map((item) => {
              const text = amountText(item);
              const hasAmount = text.trim() !== "";
              const picked = activePicks.has(item.name) && hasAmount;
              const pickBlocked = !hasAmount || (atMax && !picked);
              const rowError = rowErrors[item.name];
              const id = inputId(item.name);
              // Only edits to an existing budget are flagged; fresh amounts (Step 4 suggestions) stay plain.
              const changed = item.monthly_limit !== null && isDirty(item);
              return (
                <div key={item.name} className={rowClassName?.(item)}>
                <div className="flex flex-wrap items-center justify-between gap-x-3 border-b border-parsel-border py-1.5">
                  <label htmlFor={id} className="flex min-w-0 flex-1 items-center gap-2 text-sm">
                    <span className="truncate" title={item.name}>
                      {item.name}
                    </span>
                    {item.is_system ? null : <span className="hidden shrink-0 text-xs text-parsel-muted sm:inline">Custom</span>}
                  </label>
                  <div className="flex shrink-0 items-center">
                    {changed && item.monthly_limit !== null ? (
                      <span className="mr-2 hidden text-xs text-parsel-primary sm:inline">
                        was {formatInrAmount(item.monthly_limit)}
                      </span>
                    ) : null}
                    {rowActions ? <div className="flex items-center">{rowActions(item)}</div> : null}
                    {/* `relative` contains the hidden input Radix adds inside a form, so it can't stretch the page. */}
                <label className="relative flex h-11 w-16 items-center justify-center sm:h-9 sm:w-20" htmlFor={`${id}-dash`}>
                      <Checkbox
                        id={`${id}-dash`}
                        checked={picked}
                        disabled={busy || pickBlocked}
                        onCheckedChange={(checked) => setPicked(item, checked === true)}
                        aria-label={`Show ${item.name} on dashboard`}
                        aria-describedby={pickBlocked ? `${formId}-pick-hint` : undefined}
                      />
                    </label>
                    <div className="relative w-28 sm:w-36">
                      <span
                        aria-hidden
                        className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-sm text-parsel-muted"
                      >
                        ₹
                      </span>
                      <Input
                        id={id}
                        type="number"
                        min={0}
                        step="1"
                        inputMode="decimal"
                        value={text}
                        onChange={(e) => setAmount(item, e.target.value)}
                        disabled={busy}
                        aria-invalid={rowError ? true : undefined}
                        aria-describedby={rowError ? `${id}-error` : undefined}
                        className={cn(
                          "h-11 scroll-mb-32 pl-6 tabular-nums sm:h-9",
                          moving.some(([name]) => name === item.name) && "blink",
                          changed && "border-primary",
                          rowError && "border-destructive focus-visible:ring-destructive",
                        )}
                      />
                    </div>
                  </div>
                  {rowError ? (
                    <p id={`${id}-error`} role="alert" className="w-full pt-1 text-right text-xs text-destructive">
                      {rowError}
                    </p>
                  ) : null}
                </div>
                </div>
              );
            })}
          </div>
        ))}
      </div>

      {notBudgeted.length > 0 ? (
        <div className="mt-3 flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
          <h3 className={columnHeadClass}>Not budgeted</h3>
          <p className="text-xs text-parsel-muted">{notBudgeted.map((item) => item.name).join(" · ")}</p>
        </div>
      ) : null}

      {saveBarTarget ? createPortal(saveBar, saveBarTarget) : (
        <div className="sticky bottom-0 mt-3 flex flex-wrap items-center justify-end gap-3 border-t border-parsel-border bg-parsel-surface py-2">
          {saveBar}
        </div>
      )}
    </form>
  );
}

