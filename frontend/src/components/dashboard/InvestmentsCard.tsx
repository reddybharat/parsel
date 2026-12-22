import { Link } from "react-router-dom";

import { BankLogo } from "@/components/settings/BankLogo";
import { formatInrAmount } from "@/lib/format";
import type { DashboardInvestments } from "@/lib/types";
import { cn } from "@/lib/utils";

const SECTION_LABEL = "text-[11px] font-semibold uppercase tracking-wide text-parsel-secondary";

function shortDate(isoDate: string): string {
  return new Date(`${isoDate}T12:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

function LogoTile({ bank, missing = false }: { bank: string | null; missing?: boolean }): JSX.Element {
  return (
    <span
      title={bank ?? undefined}
      className={cn(
        "grid size-7 shrink-0 place-items-center border border-parsel-border",
        missing ? "border-dashed opacity-60" : "bg-white",
      )}
    >
      {bank ? <BankLogo bank={bank} className="size-4" /> : null}
    </span>
  );
}

/** C6a: where the month's invested money went, grouped by merchant, with regular ones that haven't gone out yet. */
export function InvestmentsCard({
  investments,
  invested,
  inflow,
  ledgerHrefFor,
  className,
}: {
  investments: DashboardInvestments;
  invested: number;
  inflow: number;
  /** The month's Investments rows in the ledger, narrowed to one bank when given. */
  ledgerHrefFor: (bank?: string) => string;
  className?: string;
}): JSX.Element {
  const { items, missing, previous_total: previous } = investments;
  const delta = previous > 0 && invested > 0 ? ((invested - previous) / previous) * 100 : null;

  return (
    <article className={cn("flex min-h-0 min-w-0 flex-col overflow-hidden border border-parsel-border bg-parsel-surface p-3", className)}>
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-parsel-border pb-2">
        <p className={SECTION_LABEL}>Investments</p>
        <Link to={ledgerHrefFor()} className="tlink text-xs font-semibold text-parsel-primary">
          In ledger <span aria-hidden="true">↗</span>
        </Link>
      </div>
      {items.length === 0 && missing.length === 0 ? (
        <p className="py-3 text-xs text-parsel-muted">Nothing invested this month.</p>
      ) : (
        <>
          <p className="flex shrink-0 flex-wrap items-baseline gap-x-2.5 border-b border-parsel-border py-1.5 text-[11px] text-parsel-muted">
            <span className="text-[15px] font-semibold tabular-nums text-parsel-neutral">{formatInrAmount(invested)}</span>
            {inflow > 0 ? <span>{((invested / inflow) * 100).toFixed(0)}% of inflow</span> : null}
            {delta !== null ? (
              <span>
                <span className={delta >= 0 ? "text-parsel-inflow" : "text-parsel-outflow"}>
                  {delta >= 0 ? "▲" : "▼"} {Math.abs(delta).toFixed(0)}%
                </span>{" "}
                vs last month
              </span>
            ) : null}
          </p>
          <ul className="ov-inv-list min-h-0" aria-label="Investments by where the money went">
            {items.map((group) => (
              <li key={`${group.label}-${group.last_date}`} className="border-b border-parsel-border">
                <Link
                  to={ledgerHrefFor(group.bank ?? undefined)}
                  className="ov-link flex items-center gap-2.5 border border-transparent py-1.5 text-xs"
                >
                  <LogoTile bank={group.bank} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-parsel-neutral" title={group.label}>
                      {group.label}
                    </span>
                    <span className="block truncate text-[11px] text-parsel-muted">
                      {group.count > 1 ? `${group.count} payments, last ${shortDate(group.last_date)}` : shortDate(group.last_date)}
                      {group.bank ? ` · ${group.bank}` : null}
                    </span>
                  </span>
                  {invested > 0 ? (
                    <span className="w-9 shrink-0 text-right text-[11px] tabular-nums text-parsel-muted">
                      {Math.round((group.amount / invested) * 100)}%
                    </span>
                  ) : null}
                  <span className="shrink-0 font-semibold tabular-nums text-parsel-neutral">{formatInrAmount(group.amount)}</span>
                </Link>
              </li>
            ))}
            {missing.map((group) => (
              <li
                key={`missing-${group.label}`}
                title="Paid in each of the last two months; your bank's data already goes past the day it usually goes out"
                className="flex items-center gap-2.5 border-b border-parsel-border py-1.5 text-xs text-parsel-muted"
              >
                <LogoTile bank={group.bank} missing />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{group.label}</span>
                  <span className="block truncate text-[11px]">
                    Not seen yet · {formatInrAmount(group.amount)} last month
                  </span>
                </span>
                <span aria-hidden="true" className="shrink-0">
                  —
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </article>
  );
}
