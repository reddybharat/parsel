import type { ReactNode } from "react";
import { Link } from "react-router-dom";

import { EmptyState } from "@/components/feedback/EmptyState";
import { ledgerHref, monthRange } from "@/components/transactions/LedgerDateRange";
import { formatInrAmount } from "@/lib/format";
import type { Category, DashboardOverview } from "@/lib/types";

export const MAX_CARDS = 8;
const NEAR_LIMIT_PCT = 90;
const BUDGETS_PATH = "/settings#categories";
/** Card totals drop paise so "₹1,251 of ₹8,000" fits the tile. */
const WHOLE_RUPEES = 0;

type SpendItem = DashboardOverview["category_spend"]["items"][number];

type Card = {
  category: string;
  spend: number;
  prevSpend: number;
  limit: number | null;
};

const pctUsed = (card: Card): number => card.spend / (card.limit ?? 1);

export function buildCards(
  items: SpendItem[],
  categories: Category[],
): { cards: Card[]; hasPicks: boolean; anyBudget: boolean } {
  const spendByCategory = new Map(items.map((item) => [item.category, item]));
  const nonBudgetable = new Set(
    categories.filter((category) => !category.budgetable).map((category) => category.name),
  );
  const budgetable = categories.filter((category) => category.budgetable);
  const toCard = (category: Category): Card => {
    const item = spendByCategory.get(category.name);
    return {
      category: category.name,
      spend: item?.spend ?? 0,
      prevSpend: item?.prev_spend ?? 0,
      limit: category.monthly_limit,
    };
  };
  const picked = budgetable.filter((category) => category.on_dashboard).map(toCard);
  const budgeted = budgetable.filter((category) => category.monthly_limit !== null).map(toCard);
  const anyBudget = budgeted.length > 0;
  if (picked.length > 0) {
    return { cards: picked.sort((a, b) => pctUsed(b) - pctUsed(a)).slice(0, MAX_CARDS), hasPicks: true, anyBudget };
  }

  const budgetedNames = new Set(budgeted.map((card) => card.category));
  const unbudgeted: Card[] = items
    .filter((item) => !budgetedNames.has(item.category) && !nonBudgetable.has(item.category))
    .sort((a, b) => b.spend - a.spend)
    .map((item) => ({ category: item.category, spend: item.spend, prevSpend: item.prev_spend, limit: null }));
  const spent = budgeted.filter((card) => card.spend > 0).sort((a, b) => pctUsed(b) - pctUsed(a));
  const idle = budgeted.filter((card) => card.spend <= 0);
  return { cards: [...spent, ...idle, ...unbudgeted].slice(0, MAX_CARDS), hasPicks: false, anyBudget };
}

function statusFor(pct: number): { label: string; className: string } {
  if (pct > 100) return { label: "over", className: "border-parsel-outflow text-parsel-outflow" };
  if (pct >= NEAR_LIMIT_PCT) {
    return { label: "near limit", className: "border-parsel-outflow/60 text-parsel-outflow" };
  }
  return { label: "on track", className: "border-parsel-border text-parsel-muted" };
}

function Delta({ spend, prevSpend }: { spend: number; prevSpend: number }) {
  if (prevSpend <= 0) return null;
  const pct = ((spend - prevSpend) / prevSpend) * 100;
  const up = pct >= 0;
  return (
    <span className={up ? "text-parsel-outflow" : "text-parsel-inflow"}>
      <span aria-hidden="true">{up ? "▲" : "▼"}</span> {Math.abs(pct).toFixed(0)}%
      <span className="sr-only"> {up ? "up" : "down"} vs previous month</span>
    </span>
  );
}

export function CategoryBudgetCards({
  items,
  categories,
  month,
  daysElapsed,
  bank,
  className,
  emptyAction,
}: {
  items: SpendItem[];
  categories: Category[];
  month: string;
  daysElapsed: number;
  bank?: string;
  className?: string;
  emptyAction?: ReactNode;
}) {
  const { cards, hasPicks, anyBudget } = buildCards(items, categories);
  if (cards.length === 0) {
    return (
      <div className={className}>
        <div className="col-span-full row-span-full flex min-h-0 overflow-hidden border border-parsel-border bg-parsel-surface p-3">
          <EmptyState
            title="No spending this month"
            detail="Spend by category shows here once you add transactions."
            action={emptyAction}
          />
        </div>
      </div>
    );
  }

  const freeSlots = MAX_CARDS - cards.length;
  const nudge =
    hasPicks || anyBudget
      ? {
          title: `${freeSlots} ${freeSlots === 1 ? "slot" : "slots"} free`,
          detail: hasPicks
            ? `Pick up to ${freeSlots} more ${freeSlots === 1 ? "category" : "categories"} to show here.`
            : "Pick categories to show here.",
          cta: "Pick categories",
        }
      : {
          title: "No budgets yet",
          detail: "Set a monthly budget per category to see what's left.",
          cta: "Set budgets",
        };
  const { start, end } = monthRange(month);
  return (
    <div className={className}>
      {cards.map((card, index) => {
        const pct = card.limit === null ? null : (card.spend / card.limit) * 100;
        const status = pct === null ? null : statusFor(pct);
        const remaining = card.limit === null ? null : card.limit - card.spend;
        const leftLabel =
          remaining === null
            ? null
            : remaining >= 0
              ? `${formatInrAmount(remaining, WHOLE_RUPEES)} left`
              : `${formatInrAmount(remaining, WHOLE_RUPEES)} over`;
        return (
          <div
            key={card.category}
            className="ov-link spot ov-cell relative flex min-h-0 flex-col justify-between gap-1 overflow-hidden border border-parsel-border bg-parsel-surface p-2.5"
          >
            <div className="flex items-start justify-between gap-2">
              <Link
                to={ledgerHref({ category: card.category, start, end, bank })}
                className="min-w-0 truncate text-sm font-semibold text-parsel-neutral after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring"
              >
                {card.category}
              </Link>
              <span className="flex shrink-0 items-center gap-2 text-[11px]">
                <span className="ov-lt105">
                  <Delta spend={card.spend} prevSpend={card.prevSpend} />
                </span>
                {status ? (
                  <span className={`border px-1 leading-4 ${status.className}`}>{status.label}</span>
                ) : null}
              </span>
            </div>

            <p className="truncate text-xs text-parsel-muted">
              <span className="tabular-nums text-base font-semibold text-parsel-neutral">
                {formatInrAmount(card.spend, WHOLE_RUPEES)}
              </span>
              {card.limit === null ? null : (
                <>
                  {" "}
                  of {formatInrAmount(card.limit, WHOLE_RUPEES)}
                  <span className="ov-lt130"> · {leftLabel}</span>
                </>
              )}
            </p>

            {card.limit === null ? (
              <p className="text-xs text-parsel-muted">
                No limit ·{" "}
                <Link to={BUDGETS_PATH} className="tlink relative z-10 font-semibold text-parsel-primary">
                  Set limit
                </Link>
              </p>
            ) : null}

            {pct !== null ? (
              <div className="flex shrink-0 items-center gap-2">
                <div
                  role="progressbar"
                  aria-label={`${card.category} budget used`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.min(100, Math.round(pct))}
                  className="h-1.5 min-w-0 flex-1 bg-parsel-soft"
                >
                  <div
                    className={`bar-fill h-full ${pct > 100 ? "bg-parsel-outflow" : "bg-chart-1"}`}
                    style={{ width: `${Math.min(100, pct)}%`, "--n": index } as React.CSSProperties}
                  />
                </div>
                <span className="shrink-0 tabular-nums text-[11px] text-parsel-muted">{Math.round(pct)}%</span>
              </div>
            ) : null}

            <p className="ov-mid truncate text-[11px] text-parsel-muted">
              <Delta spend={card.spend} prevSpend={card.prevSpend} />
              {card.prevSpend > 0 ? " vs previous month" : "No spend previous month"}
            </p>

            <p className="ov-full flex items-center justify-between gap-2 text-[11px] text-parsel-muted">
              <span className="tabular-nums">{formatInrAmount(card.spend / daysElapsed)}/day</span>
              {leftLabel ? <span className="tabular-nums">{leftLabel}</span> : null}
            </p>
          </div>
        );
      })}
      {Array.from({ length: freeSlots }, (_, index) =>
        index === 0 ? (
          <div
            key="nudge"
            className="ov-link ov-cell relative flex min-h-0 flex-col gap-2 overflow-hidden border border-dashed border-parsel-border p-2.5"
          >
            <p className="truncate text-sm font-semibold text-parsel-neutral">{nudge.title}</p>
            <p className="ov-mid text-xs text-parsel-muted">{nudge.detail}</p>
            <Link
              to={BUDGETS_PATH}
              className="mt-auto text-[13px] font-semibold text-parsel-primary after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring"
            >
              {nudge.cta} <span aria-hidden="true" className="arrow">→</span>
            </Link>
          </div>
        ) : (
          <div key={`slot-${index}`} aria-hidden="true" className="ov-empty-slot border border-dashed border-parsel-border" />
        ),
      )}
    </div>
  );
}
