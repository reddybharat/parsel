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
const DASH_HINT = `Ticked budgets show as cards on your Overview dashboard, up to ${MAX_CARDS}. We tick the first ${MAX_CARDS} you set.`;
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

/** The row error for a typed amount; blank is valid (it clears the budget). */
function amountError(text: string): string | null {
  const trimmed = text.trim();
  if (trimmed === "") return null;
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value <= 0) return AMOUNT_ERROR;
  if (value > MAX_MONTHLY_BUDGET) return AMOUNT_TOO_HIGH_ERROR;
  return null;
}

function isSetAmount(text: string): boolean {
  return text.trim() !== "" && amountError(text) === null;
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
 * A row that gets an amount is ticked for the dashboard while fewer than MAX_CARDS are, unless
 * the user unticked it; `initialLimits` count as set, in list order.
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
  const budgetable = categories
    .filter((item) => item.budgetable)
    .sort((a, b) => a.name.localeCompare(b.name));
  const notBudgeted = categories.filter((item) => !item.budgetable);
  const savedPicks: ReadonlySet<string> = new Set(
    budgetable.filter((item) => item.on_dashboard).map((item) => item.name),
  );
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
  // null = the saved picks.
  const [picks, setPicks] = useState<ReadonlySet<string> | null>(() => {
    if (!initialLimits) return null;
    const next = new Set(savedPicks);
    for (const item of budgetable) {
      if (next.size >= MAX_CARDS) break;
      if (isSetAmount(String(initialLimits[item.name] ?? ""))) next.add(item.name);
    }
    return next;
  });
  // Rows the user unticked by hand; auto-ticking leaves them alone.
  const [manualOff, setManualOff] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const savedText = (item: Category): string =>
    item.monthly_limit === null ? "" : String(item.monthly_limit);
  const amountText = (item: Category): string => drafts[item.name] ?? savedText(item);
  const isDirty = (item: Category): boolean => {
    const text = amountText(item).trim();
    return (text === "" ? null : Number(text)) !== item.monthly_limit;
  };

  const activePicks = picks ?? savedPicks;
  const isPicked = (item: Category): boolean => activePicks.has(item.name) && isSetAmount(amountText(item));
  const pickedCount = budgetable.filter(isPicked).length;
  const atMax = pickedCount >= MAX_CARDS;
  const dirtyRows = budgetable.filter(isDirty);
  const rowErrors: Record<string, string> = {};
  for (const item of dirtyRows) {
    const message = amountError(amountText(item));
    if (message) rowErrors[item.name] = message;
  }
  const invalidRows = Object.keys(rowErrors);
  const picksChanged = picks !== null && !sameSet(picks, savedPicks);
  // A row whose amount also changed already counts once.
  const pickChanges = picksChanged
    ? budgetable.filter((item) => picks.has(item.name) !== savedPicks.has(item.name) && !isDirty(item)).length
    : 0;
  const changeCount = dirtyRows.length + pickChanges;

  function setAmount(item: Category, value: string): void {
    setDrafts((prev) => ({ ...prev, [item.name]: value }));
    setError(null);
    const set = isSetAmount(value);
    if (!set && activePicks.has(item.name)) {
      const next = new Set(activePicks);
      next.delete(item.name);
      setPicks(next);
    } else if (
      set &&
      !isSetAmount(amountText(item)) &&
      !activePicks.has(item.name) &&
      !manualOff.has(item.name) &&
      !atMax
    ) {
      setPicks(new Set(activePicks).add(item.name));
    }
  }

  function setPicked(item: Category, checked: boolean): void {
    const next = new Set(activePicks);
    const off = new Set(manualOff);
    if (checked) {
      next.add(item.name);
      off.delete(item.name);
    } else {
      next.delete(item.name);
      off.add(item.name);
    }
    setPicks(next);
    setManualOff(off);
    setError(null);
  }

  async function handleSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (invalidRows.length > 0) {
      document.getElementById(inputId(invalidRows[0]))?.focus();
      return;
    }
    const limits: Record<string, number | null> = Object.fromEntries(
      dirtyRows.map((item) => {
        const text = amountText(item).trim();
        return [item.name, text === "" ? null : Number(text)];
      }),
    );
    const dashboard = picksChanged ? budgetable.filter(isPicked).map((item) => item.name) : null;
    setBusy(true);
    setError(null);
    try {
      const updated = await setCategoryLimits(limits, dashboard);
      setTrackerConfigCategories(updated);
      void invalidateDashboardOverview();
      setDrafts({});
      setPicks(null);
      setManualOff(new Set());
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
        ) : invalidRows.length > 0 ? (
          <span className="text-destructive">Fix the highlighted amounts.</span>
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
        disabled={changeCount === 0 || invalidRows.length > 0}
        busy={busy}
        aria-describedby={disabledReason || invalidRows.length > 0 ? `${formId}-status` : undefined}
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
      <div className="grid gap-1 py-2">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h3 className="text-xs font-semibold uppercase tracking-[0.06em]">Monthly budgets</h3>
          <p className="text-xs text-parsel-muted" aria-live="polite">
            <span className="font-semibold tabular-nums text-parsel-text">
              {pickedCount} / {MAX_CARDS}
            </span>{" "}
            on dashboard
          </p>
        </div>
        {/* Also the accessible description of every pick box. */}
        <p id={`${formId}-pick-hint`} className="text-xs text-parsel-muted">
          {DASH_HINT}
          {atMax
            ? ` All ${MAX_CARDS} are taken, so untick one to pick a different budget.`
            : " Untick any you'd rather leave off."}
        </p>
      </div>

      <div className={cn("grid gap-x-10", columns.length > 1 && "lg:grid-cols-2")}>
        {columns.map((rows, index) => (
          <div key={index}>
            {columnHead(index > 0 ? "hidden lg:flex" : undefined)}
            {rows.map((item) => {
              const text = amountText(item);
              const picked = isPicked(item);
              const pickBlocked = !isSetAmount(text) || (atMax && !picked);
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
                        aria-describedby={`${formId}-pick-hint`}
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

