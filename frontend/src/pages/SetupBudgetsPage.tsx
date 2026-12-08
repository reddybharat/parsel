import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";

import { LoadingState } from "@/components/feedback/LoadingState";
import { CategoryLimits, MAX_MONTHLY_BUDGET } from "@/components/settings/CategoryLimits";
import { SetupLayout } from "@/components/setup/SetupLayout";
import { Button } from "@/components/ui/button";
import { FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { trackerConfigQueryOptions } from "@/lib/trackerConfigQuery";
import { cn } from "@/lib/utils";
import type { Category } from "@/lib/types";

const BUDGET_ROUND_TO = 500;
const FINISH_PATH = "/overview?welcome=1";

function suggestLimits(categories: Category[], income: number): Record<string, number> {
  const out: Record<string, number> = {};
  for (const item of categories) {
    if (!item.budgetable || !item.default_budget_share) continue;
    const amount = Math.round((income * item.default_budget_share) / BUDGET_ROUND_TO) * BUDGET_ROUND_TO;
    if (amount > 0) out[item.name] = Math.min(amount, MAX_MONTHLY_BUDGET);
  }
  return out;
}

function suggestionsFor(categories: Category[], income: string): Record<string, number> | undefined {
  const value = Number(income);
  return income.trim() && Number.isFinite(value) && value > 0 ? suggestLimits(categories, value) : undefined;
}

export function SetupBudgetsPage(): JSX.Element {
  const navigate = useNavigate();
  const { data: trackerConfig, isPending, isError, error } = useQuery(trackerConfigQueryOptions());
  const categories = trackerConfig?.categories ?? [];
  const [income, setIncome] = useState("");
  const [saveBarEl, setSaveBarEl] = useState<HTMLDivElement | null>(null);
  // Suggestions refill the editor only when the income is committed (blur or Enter), not per keystroke.
  // `previous` is the income before it, so the refilled amounts can count from their old values.
  const [applied, setApplied] = useState({ income: "", previous: "" });
  const suggestions = suggestionsFor(categories, applied.income);
  const previousSuggestions = suggestionsFor(categories, applied.previous);
  const incomeError = applied.income.trim() && !(Number(applied.income) > 0) ? "Enter an amount above ₹0." : null;

  function applyIncome(): void {
    setApplied((current) => (current.income === income ? current : { income, previous: current.income }));
  }

  function finish(): void {
    navigate(FINISH_PATH, { replace: true });
  }

  return (
    <SetupLayout
      title="Set monthly budgets"
      columnClassName="max-w-4xl"
      hint="You can change budgets any time in Settings."
      actions={
        <>
          <Button type="button" variant="ghost" onClick={finish}>
            Skip for now
          </Button>
          {/* CategoryLimits portals its status and "Save budgets & finish" in here. */}
          <div ref={setSaveBarEl} className="contents" />
        </>
      }
    >
      <div className="mt-2 grid items-center gap-x-5 gap-y-2 border border-parsel-border bg-parsel-surface px-5 py-4 sm:grid-cols-[300px_1fr]">
        <div className="grid gap-2">
          <FieldLabel htmlFor="setup-income">Monthly take-home income (₹)</FieldLabel>
          <Input
            id="setup-income"
            type="number"
            min={0}
            step="1000"
            inputMode="numeric"
            value={income}
            onChange={(e) => setIncome(e.target.value)}
            onBlur={applyIncome}
            onKeyDown={(e) => {
              if (e.key === "Enter") applyIncome();
            }}
            aria-invalid={incomeError ? true : undefined}
            aria-describedby={incomeError ? "setup-income-hint setup-income-error" : "setup-income-hint"}
            className={cn("max-sm:h-11", incomeError && "border-destructive")}
          />
          {incomeError ? (
            <FieldError id="setup-income-error" className="text-xs">
              {incomeError}
            </FieldError>
          ) : null}
        </div>
        <p id="setup-income-hint" className="text-[13px] text-parsel-muted">
          We use this only to suggest a starting budget for each category. It isn't saved, and you
          can change any amount below. Changing the income refills the amounts.
        </p>
      </div>

      <div className="mt-3 border border-parsel-border bg-parsel-surface px-3 pb-3 pt-1.5 sm:px-5">
        {isError ? (
          <p role="alert" className="py-3 text-sm text-destructive">
            {error instanceof Error ? error.message : "Could not load categories."}
          </p>
        ) : isPending ? (
          <LoadingState label="Loading categories…" className="my-1.5" />
        ) : (
          <CategoryLimits
            key={applied.income}
            categories={categories}
            initialLimits={suggestions}
            countFrom={suggestions ? previousSuggestions ?? {} : undefined}
            submitLabel="Save budgets & finish"
            onSaved={finish}
            saveBarTarget={saveBarEl}
            idleHint="Enter your income or any amount"
          />
        )}
      </div>
    </SetupLayout>
  );
}
