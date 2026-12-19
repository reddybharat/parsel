import { getJson } from "./client";
import type { DashboardOverview, MonthlyInsight } from "../lib/types";

export type DashboardOverviewParams = {
  months?: number;
  recentLimit?: number;
  /** Focus month as YYYY-MM. Omit for current month. */
  month?: string;
  /** Selected banks. Omit / empty = all banks. */
  banks?: string[] | null;
  /** Narrows only the monthly trend to one category. Omit / null = all spend. */
  chartCategory?: string | null;
};

/** Null when the month has no transactions for the selected banks. */
export function fetchMonthlyInsight(month: string, banks: string[] | null) {
  return getJson<MonthlyInsight | null>("/dashboard/insight", {
    month,
    banks: banks && banks.length > 0 ? banks.join(",") : undefined,
  });
}

export function fetchDashboardOverview({
  months = 12,
  recentLimit = 4,
  month,
  banks,
  chartCategory,
}: DashboardOverviewParams = {}) {
  return getJson<DashboardOverview>("/dashboard/overview", {
    months,
    recent_limit: recentLimit,
    month,
    banks: banks && banks.length > 0 ? banks.join(",") : undefined,
    chart_category: chartCategory ?? undefined,
  });
}
