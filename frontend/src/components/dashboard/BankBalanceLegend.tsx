import { Link } from "react-router-dom";

import { ledgerHref } from "@/components/transactions/LedgerDateRange";
import { formatInrSigned } from "@/lib/format";
import type { DailySpendSeries } from "@/lib/types";

// Distinct hues per bank line; cycles if a user ever exceeds five banks.
export const SERIES_COLORS = [
  "hsl(var(--chart-1))",
  "hsl(var(--chart-2))",
  "hsl(var(--chart-3))",
  "hsl(var(--chart-4))",
  "hsl(var(--chart-5))",
];

/** Room for Y-axis labels like "₹1.2L"; shared so the daily and monthly charts line up. */
export const Y_AXIS_WIDTH = 44;

/** Per-bank balances in one row under the chart; in Daily view each swatch matches that bank's chart line. */
export function BankBalanceLegend({
  balances,
  series,
  showSwatches,
  start,
  end,
  className = "",
}: {
  balances: Array<{ bank: string; balance: number }>;
  series: DailySpendSeries[];
  showSwatches: boolean;
  start: string;
  end: string;
  className?: string;
}) {
  if (balances.length === 0) return null;

  return (
    <ul aria-label="Balance by bank" className={`flex flex-wrap gap-x-4 gap-y-1 ${className}`}>
      {balances.map((row) => {
        const lineIndex = series.findIndex((item) => item.bank === row.bank);
        return (
          <li key={row.bank} className="min-w-0">
            <Link
              to={ledgerHref({ start, end, bank: row.bank })}
              className="flex items-center gap-1.5 text-xs text-parsel-secondary hover:text-parsel-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {showSwatches && lineIndex >= 0 ? (
                <span
                  aria-hidden="true"
                  className="h-0.5 w-3 shrink-0"
                  style={{ backgroundColor: SERIES_COLORS[lineIndex % SERIES_COLORS.length] }}
                />
              ) : null}
              <span className="truncate">{row.bank}</span>
              <span className="shrink-0 font-semibold tabular-nums text-parsel-neutral">{formatInrSigned(row.balance)}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
