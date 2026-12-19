import { lazy, Suspense, useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { X } from "lucide-react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";

import { BankBalanceLegend } from "@/components/dashboard/BankBalanceLegend";
import { MonthlyInsightCard } from "@/components/dashboard/MonthlyInsightCard";
import { CategoryBudgetCards } from "@/components/dashboard/CategoryBudgetCards";
import { ChartSkeleton } from "@/components/dashboard/ChartSkeleton";
import { DataFreshnessStrip } from "@/components/dashboard/DataFreshnessStrip";
import { OverviewLoading } from "@/components/dashboard/OverviewLoading";
import {
  OverviewPortfolioControls,
  type SpendChartKind,
} from "@/components/dashboard/OverviewPortfolioControls";
import { RecentActivityList } from "@/components/dashboard/RecentActivityList";
import { EmptyState } from "@/components/feedback/EmptyState";
import { ErrorState } from "@/components/feedback/ErrorState";
import { Button } from "@/components/ui/button";
import { CountUp } from "@/components/ui/count-up";
import { ledgerHref, monthRange } from "@/components/transactions/LedgerDateRange";
import {
  currentMonthValue,
  dashboardOverviewQueryOptions,
  formatMonthValueLabel,
  TREND_MONTHS,
} from "@/lib/dashboardQuery";
import { formatInrAmount, formatInrSigned } from "@/lib/format";
import { trackerConfigQueryOptions } from "@/lib/trackerConfigQuery";
import type { DashboardOverview } from "@/lib/types";

const MonthlySpendAreaChart = lazy(() =>
  import("@/components/dashboard/MonthlySpendAreaChart").then((m) => ({
    default: m.MonthlySpendAreaChart,
  })),
);
const DailySpendAreaChart = lazy(() =>
  import("@/components/dashboard/DailySpendAreaChart").then((m) => ({
    default: m.DailySpendAreaChart,
  })),
);

const SPEND_CHART_STORAGE_KEY = "parsel.overview.spendChart";
const CHART_TITLE_ID = "overview-spend-chart-title";
const SECTION_LABEL = "text-[11px] font-semibold uppercase tracking-wide text-parsel-secondary";
const TILE = "flex min-h-0 flex-col overflow-hidden border border-parsel-border bg-parsel-surface p-3";
const INVESTMENTS_CATEGORY = "Investments";
const IMPORT_PATH = "/ledger/add";
const CHAT_PATH = "/chat";
/** Onboarding lands here with `?welcome=1`; dismissing drops it so a reload doesn't repeat it. */
const WELCOME_PARAM = "welcome";
const STRIP_LINK = "tlink font-semibold text-parsel-primary";
/** KPI numbers count up one after another, this far apart. */
const KPI_STAGGER_MS = 40;

type TrendPoint = DashboardOverview["trend"]["points"][number];

function readSpendChart(): SpendChartKind {
  try {
    return localStorage.getItem(SPEND_CHART_STORAGE_KEY) === "daily" ? "daily" : "monthly";
  } catch {
    return "monthly";
  }
}

function writeSpendChart(chart: SpendChartKind) {
  try {
    localStorage.setItem(SPEND_CHART_STORAGE_KEY, chart);
  } catch {
    // Storage blocked (private window): the choice just isn't remembered.
  }
}

function ensureFocusMonthPoint(
  points: TrendPoint[],
  months: number,
  monthLabel: string,
): TrendPoint[] {
  if (points.length === 0) return points;

  const focusLabel = monthLabel.split(" ")[0] || monthLabel;
  const lastPoint = points[points.length - 1];
  if (lastPoint?.month_label === focusLabel) return points;

  const withFocusMonth = [...points, { month_label: focusLabel, spend: 0 }];
  if (withFocusMonth.length <= months) return withFocusMonth;
  return withFocusMonth.slice(withFocusMonth.length - months);
}

function sameBankSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return b.every((item) => set.has(item));
}

/** "YYYY-MM" shifted by a whole number of months. */
function shiftMonth(month: string, delta: number): string {
  const [year, monthNumber] = month.split("-").map(Number);
  const shifted = new Date(year, monthNumber - 1 + delta, 1);
  return `${shifted.getFullYear()}-${String(shifted.getMonth() + 1).padStart(2, "0")}`;
}

/** Both charts stay mounted and crossfade (220ms, 3px blur) when Daily | Monthly changes. Hidden one leaves the tab order. */
function chartLayer(visible: boolean): string {
  return `absolute inset-0 transition-[opacity,filter,visibility] duration-[220ms] motion-reduce:filter-none ${
    visible ? "visible opacity-100" : "invisible opacity-0 blur-[3px] pointer-events-none"
  }`;
}

function daysInMonth(month: string): number {
  const [year, monthNumber] = month.split("-").map(Number);
  return new Date(year, monthNumber, 0).getDate();
}

function formatSignedInr(amount: number): string {
  return `${amount < 0 ? "−" : ""}${formatInrAmount(amount)}`;
}

function KpiTile({
  label,
  amount,
  index,
  format = formatInrAmount,
  valueClassName = "text-parsel-neutral",
  sub,
  hint,
  to,
}: {
  label: string;
  amount: number;
  /** Position in the row: staggers the first-load count-up. */
  index: number;
  format?: (amount: number) => string;
  valueClassName?: string;
  sub?: string;
  hint: string;
  to?: string;
}) {
  const body = (
    <>
      <span className="flex items-center justify-between">
        <span className={SECTION_LABEL}>{label}</span>
        {to ? (
          <span aria-hidden="true" className="ov-arrow text-xs text-parsel-primary">
            ↗
          </span>
        ) : null}
      </span>
      <span className={`mt-0.5 block truncate tabular-nums text-lg font-semibold ${valueClassName}`}>
        <CountUp value={amount} format={format} delay={index * KPI_STAGGER_MS} />
      </span>
      <span className="block h-4 truncate text-[11px] text-parsel-muted">{sub}</span>
    </>
  );
  const className = "relative block min-w-0 border border-parsel-border bg-parsel-surface px-3 py-2";
  return to ? (
    <Link to={to} title={hint} className={`ov-link spot ${className}`}>
      {body}
    </Link>
  ) : (
    <div title={hint} className={className}>
      {body}
    </div>
  );
}

export function OverviewPage() {
  const [month, setMonth] = useState(currentMonthValue);
  const [selectedBanks, setSelectedBanks] = useState<string[] | null>(null);
  const [chartCategory, setChartCategory] = useState<string | null>(null);
  const [chart, setChart] = useState<SpendChartKind>(readSpendChart);
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const showWelcome = searchParams.has(WELCOME_PARAM);

  const { data, isPending, isError, error, refetch, isFetching } = useQuery(
    dashboardOverviewQueryOptions({ month, banks: selectedBanks, chartCategory }),
  );
  const { data: trackerConfig } = useQuery(trackerConfigQueryOptions());

  const activeBanks = data?.active_banks ?? [];
  const displaySelectedBanks = selectedBanks ?? activeBanks;

  useEffect(() => {
    if (!selectedBanks || activeBanks.length === 0) return;
    const pruned = selectedBanks.filter((bank) => activeBanks.includes(bank));
    if (pruned.length === 0 || sameBankSet(pruned, activeBanks)) {
      setSelectedBanks(null);
      return;
    }
    if (!sameBankSet(pruned, selectedBanks)) {
      setSelectedBanks(pruned);
    }
  }, [activeBanks, selectedBanks]);

  function handleSelectedBanksChange(banks: string[]) {
    setSelectedBanks(activeBanks.length > 0 && sameBankSet(banks, activeBanks) ? null : banks);
  }

  function dismissWelcome(): void {
    setSearchParams(
      (params) => {
        params.delete(WELCOME_PARAM);
        return params;
      },
      { replace: true },
    );
  }

  function handleChartChange(next: SpendChartKind) {
    setChart(next);
    writeSpendChart(next);
  }

  if (isError) {
    return (
      <ErrorState
        message={error instanceof Error ? error.message : "Failed to load overview."}
        onRetry={() => void refetch()}
      />
    );
  }

  if (isPending && !data) {
    return <OverviewLoading />;
  }

  const trendPoints = data
    ? ensureFocusMonthPoint(data.trend.points, TREND_MONTHS, data.daily_spend.month_label)
    : [];
  const categories = trackerConfig?.categories ?? [];
  const importedBanks = trackerConfig?.banks;
  const hasStatementBank = (importedBanks ?? []).some((bank) => trackerConfig?.bank_catalog.includes(bank));
  const addDataAction = (
    <Button asChild>
      <Link to={IMPORT_PATH}>{hasStatementBank ? "Import a statement" : "Add transactions"}</Link>
    </Button>
  );
  const freshness = (data?.freshness ?? []).filter(
    (item) => !importedBanks || importedBanks.includes(item.bank),
  );

  const monthDays = daysInMonth(month);
  const daysElapsed = month === currentMonthValue() ? new Date().getDate() : monthDays;
  const linkBank = displaySelectedBanks.length === 1 ? displaySelectedBanks[0] : undefined;
  const { start, end } = monthRange(month);
  const monthLink = { start, end, bank: linkBank };

  const spend = data?.summary.current_month_spend ?? 0;
  const inflow = data?.highlights.total_inflow ?? 0;
  const invested = data?.highlights.current_month_investments ?? 0;
  const leftOver = inflow - spend - invested;
  const spendDelta = data?.summary.spend_delta_pct ?? null;
  // shortcut: straight-line pace (spend so far / days elapsed); ignores rent-style lump payments.
  const projectedSpend = daysElapsed < monthDays && spend > 0 ? (spend / daysElapsed) * monthDays : null;

  return (
    <div className="ov-grid grid h-full min-h-0 auto-rows-max grid-cols-1 content-start gap-1.5 overflow-y-auto">
      <div className="ov-kpis grid grid-cols-2 gap-1.5 lg:grid-cols-5 [&>:last-child]:col-span-2 lg:[&>:last-child]:col-span-1">
        <KpiTile
          label="Inflow"
          amount={inflow}
          index={0}
          valueClassName="text-parsel-inflow"
          sub="Not counting your own transfers"
          hint="Money that came into your accounts this month, like salary or refunds. Moving money between your own accounts is not counted."
          to={ledgerHref({ ...monthLink, direction: "credit" })}
        />
        <KpiTile
          label="Spending"
          amount={spend}
          index={1}
          sub={
            `Avg ${formatInrAmount(spend / daysElapsed)}/day` +
            (spendDelta === null
              ? ""
              : ` · ${spendDelta >= 0 ? "▲" : "▼"} ${Math.abs(spendDelta).toFixed(0)}% vs last month`)
          }
          hint="Money you spent this month. Investments and moving money between your own accounts are not counted."
          to={ledgerHref({ ...monthLink, direction: "debit" })}
        />
        <KpiTile
          label="Invested"
          amount={invested}
          index={2}
          sub={inflow <= 0 ? "No inflow this month" : `${((invested / inflow) * 100).toFixed(0)}% of inflow`}
          hint="Money you put into investments this month."
          to={ledgerHref({ ...monthLink, category: INVESTMENTS_CATEGORY })}
        />
        <KpiTile
          label="Left over this month"
          amount={leftOver}
          index={3}
          format={formatSignedInr}
          valueClassName={leftOver < 0 && inflow > 0 ? "text-parsel-outflow" : "text-parsel-neutral"}
          sub={
            inflow <= 0
              ? "Add income to see what's left"
              : leftOver < 0
                ? "Spent more than came in"
                : `${((leftOver / inflow) * 100).toFixed(0)}% of inflow`
          }
          hint="This month's inflow minus spending minus invested, so far. Money already in your accounts before the month started is not counted."
        />
        <KpiTile
          label="Projected spend"
          amount={projectedSpend ?? spend}
          index={4}
          sub={daysElapsed < monthDays ? "By month end, at current pace" : "Month complete"}
          hint="Estimate of what you'll spend by month end if you keep spending at this month's daily pace. Big one-off payments like rent can skew it."
        />
      </div>

      <div className="ov-fresh">
        {showWelcome ? (
          <section
            aria-label="Welcome"
            className="flex flex-wrap items-center gap-x-4 gap-y-1 border border-parsel-border bg-parsel-surface px-3 py-1.5 text-xs"
          >
            <span className="font-semibold text-parsel-neutral">You're set up.</span>
            <Link to={IMPORT_PATH} className={STRIP_LINK}>
              Import last month <span aria-hidden="true">→</span>
            </Link>
            <Link to={CHAT_PATH} className={STRIP_LINK}>
              Ask Parsel AI <span aria-hidden="true">→</span>
            </Link>
            <button
              type="button"
              onClick={dismissWelcome}
              aria-label="Dismiss welcome message"
              className="ml-auto inline-flex size-6 items-center justify-center text-parsel-muted hover:text-parsel-neutral focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X aria-hidden="true" className="size-4" />
            </button>
          </section>
        ) : (
          <DataFreshnessStrip freshness={freshness} />
        )}
      </div>

      <article className={`ov-balance ${TILE} gap-3 sm:flex-row`}>
        <div className="flex min-h-0 shrink-0 flex-col sm:w-44">
          <p className={SECTION_LABEL}>Net balance</p>
          {data ? (
            <p className="mt-1 tabular-nums text-xl font-semibold text-parsel-neutral">
              <CountUp value={data.summary.portfolio_net} format={formatInrSigned} />
            </p>
          ) : null}
          {data && data.summary.missing_opening_banks.length > 0 ? (
            <p className="mt-1 text-[11px] leading-snug text-parsel-muted">
              Not counted: {data.summary.missing_opening_banks.join(", ")} (opens later).{" "}
              <Link to="/settings#banks" className="tlink font-semibold text-parsel-primary">
                Edit
              </Link>
            </p>
          ) : null}
          {data ? (
            <BankBalanceLegend
              className="mt-3"
              balances={data.summary.bank_balances}
              series={data.daily_spend.series}
              showSwatches={chart === "daily"}
              start={start}
              end={end}
            />
          ) : null}
        </div>
        <div className="ov-balance-chart flex min-h-[9rem] min-w-0 flex-1 flex-col">
          {/* Wraps: the title shares the controls' row when it fits, else sits above it. */}
          <div className="mb-1 flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1">
            <p id={CHART_TITLE_ID} className={`${SECTION_LABEL} min-w-0 truncate`}>
              {chart === "daily" ? "Spending per day · by bank" : `Spending per month · last ${TREND_MONTHS} months`}
            </p>
            <OverviewPortfolioControls
              className="w-full lg:w-auto lg:flex-auto"
              chart={chart}
              onChartChange={handleChartChange}
              month={month}
              onMonthChange={setMonth}
              activeBanks={activeBanks}
              selectedBanks={displaySelectedBanks}
              onSelectedBanksChange={handleSelectedBanksChange}
              categories={categories.map((item) => item.name)}
              selectedCategory={chartCategory}
              onSelectedCategoryChange={setChartCategory}
            />
          </div>
          <div role="group" aria-labelledby={CHART_TITLE_ID} className="relative min-h-40 flex-1 lg:min-h-0">
          {data ? (
            <Suspense fallback={<ChartSkeleton />}>
              <div className={chartLayer(chart === "monthly")} aria-hidden={chart !== "monthly"}>
                <MonthlySpendAreaChart
                  compact
                  points={trendPoints}
                  spendDeltaPct={data.summary.spend_delta_pct}
                  partialLast={month === currentMonthValue()}
                  onMonthClick={(index) => {
                    const barMonth = shiftMonth(month, index - (trendPoints.length - 1));
                    const range = monthRange(barMonth);
                    navigate(
                      ledgerHref({
                        ...range,
                        bank: linkBank,
                        direction: "debit",
                        category: chartCategory ?? undefined,
                      }),
                    );
                  }}
                />
              </div>
              <div className={chartLayer(chart === "daily")} aria-hidden={chart !== "daily"}>
                <DailySpendAreaChart
                  compact
                  series={data.daily_spend.series}
                  monthLabel={data.daily_spend.month_label}
                  monthTotal={data.daily_spend.total}
                  onDayClick={(day) => {
                    const date = `${month}-${String(day).padStart(2, "0")}`;
                    navigate(
                      ledgerHref({
                        start: date,
                        end: date,
                        bank: linkBank,
                        category: chartCategory ?? undefined,
                      }),
                    );
                  }}
                />
              </div>
            </Suspense>
          ) : null}
          </div>
        </div>
      </article>

      {data ? (
        <CategoryBudgetCards
          className="ov-budgets"
          items={data.category_spend.items}
          categories={categories}
          month={month}
          daysElapsed={daysElapsed}
          bank={linkBank}
          emptyAction={addDataAction}
        />
      ) : null}

      <div className="ov-side grid min-h-0 gap-1.5">
        <article className={TILE}>
          <div className="flex items-center justify-between gap-2">
            <p className={SECTION_LABEL}>Insights</p>
            <span className="text-[11px] text-parsel-muted">{formatMonthValueLabel(month)}</span>
          </div>
          <MonthlyInsightCard month={month} banks={selectedBanks} bank={linkBank} />
        </article>

        <article className={`${TILE} min-h-[12rem]`}>
          <div className="mb-1 flex shrink-0 items-center justify-between border-b border-parsel-border pb-2">
            <p className={SECTION_LABEL}>Recent Activity</p>
            <Link to="/ledger/search" className="tlink text-xs font-semibold text-parsel-primary">
              View All
            </Link>
          </div>
          {data && data.recent.items.length === 0 ? (
            <EmptyState
              title="No recent transactions"
              detail="New entries will show here."
              action={addDataAction}
            />
          ) : (
            data && <RecentActivityList rows={data.recent.items} />
          )}
        </article>
      </div>

      {isFetching && data && (
        <span className="sr-only" aria-live="polite">
          Refreshing overview
        </span>
      )}
    </div>
  );
}
