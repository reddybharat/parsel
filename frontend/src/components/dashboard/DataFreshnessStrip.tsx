import { Check, ChevronDown } from "lucide-react";
import { Link } from "react-router-dom";

import { BankLogo } from "@/components/settings/BankLogo";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { BankFreshness } from "@/lib/types";
import { cn } from "@/lib/utils";

const STALE_AFTER_DAYS = 7;
const IMPORT_PATH = "/ledger/add";
const MS_PER_DAY = 86_400_000;

function calendarDaysAgo(iso: string, now = new Date()): number {
  const then = new Date(iso);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const thenDay = new Date(then.getFullYear(), then.getMonth(), then.getDate());
  return Math.max(0, Math.round((today.getTime() - thenDay.getTime()) / MS_PER_DAY));
}

function importedLabel(days: number): string {
  if (days === 0) return "imported today";
  return `imported ${days} ${days === 1 ? "day" : "days"} ago`;
}

function shortDate(isoDate: string): string {
  return new Date(`${isoDate}T12:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

/** "HDFC Bank", "HDFC Bank and SBI", "HDFC Bank, ICICI Bank and SBI". */
function joinNames(names: string[]): string {
  return names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

function importHref(bank?: string): string {
  return bank ? `${IMPORT_PATH}?bank=${encodeURIComponent(bank)}` : IMPORT_PATH;
}

/** G1: one sentence on whether the data is current, one button that fixes it, per-bank details in a popover. */
export function DataFreshnessStrip({ freshness, className }: { freshness: BankFreshness[]; className?: string }) {
  if (freshness.length === 0) return null;

  const rows = freshness.map((item) => {
    const days = item.last_added_at ? calendarDaysAgo(item.last_added_at) : null;
    return { ...item, days, behind: days === null || days > STALE_AFTER_DAYS };
  });
  const behind = rows.filter((row) => row.behind);
  const lastTransaction = rows
    .map((row) => row.last_transaction_date)
    .filter((date): date is string => date !== null)
    .sort()
    .pop();

  const details = (
    <Popover>
      <PopoverTrigger className="tlink inline-flex shrink-0 items-center gap-0.5 text-xs font-semibold text-parsel-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        Details
        <ChevronDown aria-hidden="true" className="chev size-3.5" />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(32rem,calc(100vw-2rem))] p-0 text-xs">
        <ul aria-label="Data by bank">
          {rows.map((row) => (
            <li
              key={row.bank}
              className="grid grid-cols-[1.25rem_minmax(0,1fr)_auto_auto] items-center gap-2.5 border-b border-parsel-border px-3 py-2"
            >
              <BankLogo bank={row.bank} className="size-5" />
              <span className="min-w-0">
                <span className="block truncate font-semibold text-parsel-neutral">{row.bank}</span>
                <span className="block truncate text-parsel-muted">
                  {row.days === null
                    ? "No data yet"
                    : `Data to ${row.last_transaction_date ? shortDate(row.last_transaction_date) : "—"} · ${importedLabel(row.days)}`}
                </span>
              </span>
              <span
                className={cn(
                  "border px-1.5 text-[11px] font-semibold leading-[18px]",
                  row.behind ? "border-parsel-outflow text-parsel-outflow" : "border-parsel-inflow text-parsel-inflow",
                )}
              >
                {row.days === null ? "no data" : row.behind ? "behind" : "up to date"}
              </span>
              {row.behind ? (
                <Link to={importHref(row.bank)} className="tlink font-semibold text-parsel-primary">
                  Import <span aria-hidden="true">›</span>
                </Link>
              ) : (
                <span />
              )}
            </li>
          ))}
        </ul>
        <p className="px-3 py-2 text-[11px] leading-snug text-parsel-muted">
          Download the account statement from your bank's net banking (Excel, CSV or PDF), then drop it on Import.
          Parsel skips rows it already has.
        </p>
      </PopoverContent>
    </Popover>
  );

  if (behind.length === 0) {
    return (
      <p className={cn("flex min-w-0 items-center gap-2 text-xs text-parsel-muted", className)}>
        <Check aria-hidden="true" className="size-3.5 shrink-0 text-parsel-inflow" />
        <span className="min-w-0 truncate">
          All {rows.length === 1 ? "data" : `${rows.length} banks`} up to date
          {lastTransaction ? ` · data to ${shortDate(lastTransaction)}` : ""}
        </span>
        {details}
      </p>
    );
  }

  const who =
    behind.length === rows.length && rows.length > 1
      ? `All ${rows.length} banks need`
      : `${joinNames(behind.map((row) => row.bank))} ${behind.length === 1 ? "needs" : "need"}`;
  return (
    <div className={cn("flex min-w-0 items-center gap-2.5 text-xs text-parsel-muted", className)}>
      <span aria-hidden="true" className="size-2 shrink-0 bg-parsel-outflow" />
      <p className="min-w-0 truncate" title={`${who} a new statement, so totals may be missing transactions.`}>
        <span className="font-semibold text-parsel-neutral">{who} a new statement</span>, so totals may be missing
        transactions.
      </p>
      <Button asChild size="sm" className="h-7 shrink-0 px-2.5">
        <Link to={importHref(behind.length === 1 ? behind[0].bank : undefined)}>
          {behind.length === 1 ? "Import statement" : "Import statements"}
        </Link>
      </Button>
      {details}
    </div>
  );
}
