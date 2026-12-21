import { Link } from "react-router-dom";

import { BankLogo } from "@/components/settings/BankLogo";
import { ledgerHref } from "@/components/transactions/LedgerDateRange";
import { formatInrAmount, formatRelativeDate } from "@/lib/format";
import type { Transaction } from "@/lib/types";

/** The latest rows (up to RECENT_ACTIVITY_LIMIT); the list scrolls when they don't all fit. */
export function RecentActivityList({ rows }: { rows: Transaction[] }) {
  return (
    <ul className="ov-recent relative" aria-label="Recent transactions">
      {rows.map((row) => {
        const label = row.description || row.category;
        return (
          <li key={row.id} className="border-b border-parsel-border">
            <Link
              to={ledgerHref({ q: label, start: row.transaction_date, end: row.transaction_date })}
              className="ov-link flex items-center gap-2.5 border border-transparent px-1 py-2"
            >
              {row.bank ? (
                <span title={row.bank} className="grid size-8 shrink-0 place-items-center border border-parsel-border bg-white">
                  <BankLogo bank={row.bank} className="size-5" />
                </span>
              ) : (
                <span aria-hidden="true" className="size-8 shrink-0 border border-dashed border-parsel-border" />
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium leading-tight">{label}</span>
                <span className="block truncate text-xs text-parsel-muted">
                  {formatRelativeDate(row.transaction_date)}
                  {row.bank ? ` · ${row.bank}` : null}
                </span>
              </span>
              <span className="ov-pill hidden shrink-0 border border-parsel-border px-1.5 text-[11px] leading-[1.64] text-parsel-secondary">
                {row.category}
              </span>
              <span
                className={`shrink-0 tabular-nums text-sm font-semibold ${row.is_debit ? "text-parsel-outflow" : "text-parsel-inflow"}`}
              >
                {row.is_debit ? "−" : "+"} {formatInrAmount(row.amount)}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
