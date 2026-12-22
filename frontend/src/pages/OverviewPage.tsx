import { lazy, Suspense, useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { X } from "lucide-react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";

import { BankBalanceLegend } from "@/components/dashboard/BankBalanceLegend";
import { MonthlyInsightCard } from "@/components/dashboard/MonthlyInsightCard";
import { CategoryBudgetCards } from "@/components/dashboard/CategoryBudgetCards";
import { ChartSkeleton } from "@/components/dashboard/ChartSkeleton";
import { DataFreshnessStrip } from "@/components/dashboard/DataFreshnessStrip";
import { InvestmentsCard } from "@/components/dashboard/InvestmentsCard";
import { OverviewLoading } from "@/components/dashboard/OverviewLoading";
import {
  OverviewChartControls,
  OverviewFilters,
  type SpendChartKind,
} from "@/components/dashboard/OverviewPortfolioControls";
import { RecentActivityList } from "@/components/dashboard/RecentActivityList";
import { BankLogo } from "@/components/settings/BankLogo";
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
import { useAuth } from "@/lib/auth";
import { formatInrAmount, formatInrSigned, formatRelativeDate } from "@/lib/format";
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
const TILE = "flex min-h-0 min-w-0 flex-col overflow-hidden border border-parsel-border bg-parsel-surface p-3";
const INVESTMENTS_CATEGORY = "Investments";
const IMPORT_PATH = "/ledger/add";
const CHAT_PATH = "/chat";
/** Onboarding lands here with `?welcome=1`; dismissing drops it so a reload doesn't repeat it. */
const WELCOME_PARAM = "welcome";
const STRIP_LINK = "tlink font-semibold text-parsel-primary";
/** This month's figures count up one after another, this far apart. */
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

function monthTitle(month: string): string {
  if (month === currentMonthValue()) return "This month";
  const [year, monthNumber] = month.split("-").map(Number);
  return new Date(year, monthNumber - 1, 1).toLocaleString("en-US", { month: "long", year: "numeric" });
}

/** One figure of the This month card: label (↗ when it opens the ledger), counted-up value, sub-line. */
function MonthFigure({
  label,
  amount,
  index,
  format = formatInrAmount,
  valueClassName = "text-parsel-neutral",
  large = false,
  sub,
  hint,
  to,
  className = "",
}: {
  label: string;
  amount: number;
  /** Position in the card: staggers the first-load count-up. */
  index: number;
  format?: (amount: number) => string;
  valueClassName?: string;
  large?: boolean;
  sub?: string;
  hint: string;
  to?: string;
  className?: string;
}): JSX.Element {
  const body = (
    <>
      <span className="flex items-center gap-1">
        <span className={SECTION_LABEL}>{label}</span>
        {to ? (
          <span aria-hidden="true" className="ov-arrow text-xs text-parsel-primary">
            ↗
          </span>
        ) : null}
      </span>
      <span
        className={`block truncate tabular-nums font-semibold ${large ? "text-xl leading-tight" : "text-sm"} ${valueClassName}`}
      >
        <CountUp value={amount} format={format} delay={index * KPI_STAGGER_MS} />
      </span>
      {sub ? <span className="block truncate text-[11px] text-parsel-muted">{sub}</span> : null}
    </>
  );
  const base = `relative block min-w-0 ${className}`;
  return to ? (
    <Link to={to} title={hint} className={`ov-link spot ${base}`}>
      {body}
    </Link>
  ) : (
    <div title={hint} className={base}>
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
  const { firstName, username } = useAuth();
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

  const isCurrentMonth = month === currentMonthValue();
  const monthDays = daysInMonth(month);
  const daysElapsed = isCurrentMonth ? new Date().getDate() : monthDays;
  // Where spend would sit today at an even pace; past months are complete, so no tick.
  const pacePct = isCurrentMonth ? (daysElapsed / monthDays) * 100 : null;
  const linkBank = displaySelectedBanks.length === 1 ? displaySelectedBanks[0] : undefined;
  const { start, end } = monthRange(month);
  const monthLink = { start, end, bank: linkBank };

  const spend = data?.summary.current_month_spend ?? 0;
  const inflow = data?.highlights.total_inflow ?? 0;
  const invested = data?.highlights.current_month_investments ?? 0;
  const leftOver = inflow - spend - invested;
  const spendDelta = data?.summary.spend_delta_pct ?? null;
  const biggest = data?.biggest.items ?? [];
  // shortcut: straight-line pace (spend so far / days elapsed); ignores rent-style lump payments.
  const projectedSpend = daysElapsed < monthDays && spend > 0 ? (spend / daysElapsed) * monthDays : null;

  // Every category with a limit, not just the dashboard picks.
  const limited = categories.filter((category) => category.budgetable && category.monthly_limit !== null);
  const spendByCategory = new Map((data?.category_spend.items ?? []).map((item) => [item.category, item.spend]));
  const budgetLimit = limited.reduce((total, category) => total + (category.monthly_limit ?? 0), 0);
  const budgetSpent = limited.reduce((total, category) => total + (spendByCategory.get(category.name) ?? 0), 0);
  const budgetPct = budgetLimit > 0 ? (budgetSpent / budgetLimit) * 100 : 0;

  return (
    <div className="ov-grid grid h-full min-h-0 auto-rows-max grid-cols-1 content-start gap-1.5 overflow-y-auto">
      <section className="ov-greet flex flex-wrap items-end justify-between gap-x-6 gap-y-2 px-0.5 pb-1">
        <div className="min-w-0 max-w-full">
          <h1 className="truncate text-[26px] font-semibold leading-tight tracking-[-0.01em]">
            Welcome back, {firstName?.trim() || username}
          </h1>
          <OverviewFilters
            className="mt-1"
            month={month}
            onMonthChange={setMonth}
            activeBanks={activeBanks}
            selectedBanks={displaySelectedBanks}
            onSelectedBanksChange={handleSelectedBanksChange}
          />
        </div>
        <div className="flex min-w-0 flex-1 basis-80 justify-end pb-0.5">
            {showWelcome ? (
              <section aria-label="Welcome" className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                <span className="font-semibold text-parsel-neutral">You're set up.</span>
                <Link to={IMPORT_PATH} className={STRIP_LINK}>
                  Import last month <span aria-hidden="true">→</span>
                </Link>
                <Link to={CHAT_PATH} className={STRIP_LINK}>
                  Ask Parsel <span aria-hidden="true">→</span>
                </Link>
                <button
                  type="button"
                  onClick={dismissWelcome}
                  aria-label="Dismiss welcome message"
                  className="inline-flex size-5 items-center justify-center text-parsel-muted hover:text-parsel-neutral focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <X aria-hidden="true" className="size-3.5" />
                </button>
              </section>
            ) : (
              <DataFreshnessStrip freshness={freshness} />
            )}
        </div>
      </section>

      <div className="ov-lcol">
        <article className={`ov-hero ${TILE} gap-1.5`}>
          <div className="shrink-0">
            <p className={SECTION_LABEL}>Net balance</p>
            {data ? (
              <p className="mt-0.5 tabular-nums text-2xl font-semibold leading-tight text-parsel-neutral">
                <CountUp value={data.summary.portfolio_net} format={formatInrSigned} />
              </p>
            ) : null}
            {data && data.summary.missing_opening_banks.length > 0 ? (
              <p className="mt-0.5 text-[11px] leading-snug text-parsel-muted">
                Not counted: {data.summary.missing_opening_banks.join(", ")} (opens later).{" "}
                <Link to="/settings#banks" className="tlink font-semibold text-parsel-primary">
                  Edit
                </Link>
              </p>
            ) : null}
          </div>
          {/* Wraps: the title shares the controls' row when it fits, else sits above it. */}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <p id={CHART_TITLE_ID} className={`${SECTION_LABEL} min-w-0 truncate`}>
              {chart === "daily" ? "Spending per day · by bank" : `Spending per month · last ${TREND_MONTHS} months`}
            </p>
            <OverviewChartControls
              chart={chart}
              onChartChange={handleChartChange}
              categories={categories.map((item) => item.name)}
              selectedCategory={chartCategory}
              onSelectedCategoryChange={setChartCategory}
            />
          </div>
          <div role="group" aria-labelledby={CHART_TITLE_ID} className="ov-chart relative flex-1">
            {data ? (
              <Suspense fallback={<ChartSkeleton />}>
                <div className={chartLayer(chart === "monthly")} aria-hidden={chart !== "monthly"}>
                  <MonthlySpendAreaChart
                    compact
                    points={trendPoints}
                    spendDeltaPct={data.summary.spend_delta_pct}
                    partialLast={isCurrentMonth}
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
          {data ? (
            <BankBalanceLegend
              className="shrink-0"
              balances={data.summary.bank_balances}
              series={data.daily_spend.series}
              showSwatches={chart === "daily"}
              start={start}
              end={end}
            />
          ) : null}
        </article>

        <article className={`ov-recent-card ${TILE}`}>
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

        {data ? (
          <CategoryBudgetCards
            className="ov-budgets"
            items={data.category_spend.items}
            categories={categories}
            month={month}
            daysElapsed={daysElapsed}
            monthDays={monthDays}
            bank={linkBank}
            emptyAction={addDataAction}
          />
        ) : null}
      </div>

      <div className="ov-rcol">
        <article className={`ov-month ${TILE} gap-1`}>
          <p className={SECTION_LABEL}>{monthTitle(month)}</p>
          <MonthFigure
            large
            label="Spending"
            amount={spend}
            index={0}
            sub={
              `Avg ${formatInrAmount(spend / daysElapsed)}/day` +
              (spendDelta === null
                ? ""
                : ` · ${spendDelta >= 0 ? "▲" : "▼"} ${Math.abs(spendDelta).toFixed(0)}% vs last month`)
            }
            hint="Money you spent this month. Investments and moving money between your own accounts are not counted."
            to={ledgerHref({ ...monthLink, direction: "debit" })}
          />
          <div className="grid shrink-0 grid-cols-3 divide-x divide-parsel-border border-y border-parsel-border">
            <MonthFigure
              className="py-1 pr-2"
              label="Inflow"
              amount={inflow}
              index={1}
              valueClassName="text-parsel-inflow"
              sub="Excl. own transfers"
              hint="Money that came into your accounts this month, like salary or refunds. Moving money between your own accounts is not counted."
              to={ledgerHref({ ...monthLink, direction: "credit" })}
            />
            <MonthFigure
              className="px-2 py-1"
              label="Invested"
              amount={invested}
              index={2}
              sub={inflow <= 0 ? "No inflow this month" : `${((invested / inflow) * 100).toFixed(0)}% of inflow`}
              hint="Money you put into investments this month."
              to={ledgerHref({ ...monthLink, category: INVESTMENTS_CATEGORY })}
            />
            <MonthFigure
              className="py-1 pl-2"
              label="Left over"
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
          </div>
          <p
            className="shrink-0 truncate text-xs text-parsel-muted"
            title="Estimate of what you'll spend by month end if you keep spending at this month's daily pace. Big one-off payments like rent can skew it."
          >
            {daysElapsed < monthDays ? (
              <>
                Projected spend{" "}
                <span className="font-semibold tabular-nums text-parsel-neutral">
                  <CountUp value={projectedSpend ?? spend} format={formatInrAmount} delay={4 * KPI_STAGGER_MS} />
                </span>{" "}
                · By month end, at current pace
              </>
            ) : (
              "Month complete"
            )}
          </p>
          {biggest.length > 0 ? (
            <div className="ov-biggest shrink-0">
              <p className={`${SECTION_LABEL} mt-1`}>Biggest spends</p>
              <ul aria-label="Biggest spends this month">
                {biggest.map((row) => {
                  const label = row.description || row.category;
                  return (
                    <li key={row.id}>
                      <Link
                        to={ledgerHref({ q: label, start: row.transaction_date, end: row.transaction_date })}
                        title={label}
                        className="ov-link grid grid-cols-[1rem_minmax(0,1fr)_auto_5.5rem] items-center gap-2 border-b border-parsel-border py-1 text-xs"
                      >
                        {row.bank ? <BankLogo bank={row.bank} className="size-4" /> : <span />}
                        <span className="truncate">{label}</span>
                        <span className="text-[11px] text-parsel-muted">{formatRelativeDate(row.transaction_date)}</span>
                        <span className="text-right font-semibold tabular-nums text-parsel-outflow">
                          − {formatInrAmount(row.amount)}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}
          {limited.length > 0 ? (
            <div className="mt-auto flex shrink-0 flex-col gap-1">
              <p className="flex justify-between gap-2 text-xs text-parsel-muted">
                <span>All budgets</span>
                <span className="truncate tabular-nums">
                  {formatInrAmount(budgetSpent, 0)} of {formatInrAmount(budgetLimit, 0)}
                </span>
              </p>
              <div
                role="progressbar"
                aria-label="All budgets used"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.min(100, Math.round(budgetPct))}
                className="relative h-1 bg-parsel-soft"
              >
                <div
                  className={`h-full ${budgetPct > 100 ? "bg-parsel-outflow" : "bg-chart-1"}`}
                  style={{ width: `${Math.min(100, budgetPct)}%` }}
                />
                {pacePct !== null ? (
                  <span
                    aria-hidden="true"
                    title={`Even pace: ${daysElapsed} of ${monthDays} days gone`}
                    className="absolute -inset-y-[3px] w-0.5 bg-parsel-text"
                    style={{ left: `${pacePct}%` }}
                  />
                ) : null}
              </div>
            </div>
          ) : null}
        </article>

        <article className={`ov-insights ${TILE}`}>
          <div className="flex shrink-0 items-center justify-between gap-2">
            <p className={SECTION_LABEL}>Insights</p>
            <span className="text-[11px] text-parsel-muted">{formatMonthValueLabel(month)}</span>
          </div>
          <MonthlyInsightCard month={month} banks={selectedBanks} bank={linkBank} />
        </article>

        {data ? (
          <InvestmentsCard
            className="ov-invest"
            investments={data.investments}
            invested={invested}
            inflow={inflow}
            ledgerHrefFor={(bank) => ledgerHref({ ...monthLink, bank: bank ?? linkBank, category: INVESTMENTS_CATEGORY })}
          />
        ) : null}
      </div>

      {isFetching && data && (
        <span className="sr-only" aria-live="polite">
          Refreshing overview
        </span>
      )}
    </div>
  );
}
