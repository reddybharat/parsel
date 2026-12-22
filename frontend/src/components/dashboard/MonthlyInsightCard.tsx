import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";

import { ErrorState } from "@/components/feedback/ErrorState";
import { ledgerHref, monthRange } from "@/components/transactions/LedgerDateRange";
import { Badge } from "@/components/ui/badge";
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
  type CarouselApi,
} from "@/components/ui/carousel";
import { monthlyInsightQueryOptions } from "@/lib/dashboardQuery";
import type { InsightCard } from "@/lib/types";

const IMPORT_PATH = "/ledger/add";
// Embla's scroll duration: near-instant when the user asks for reduced motion.
const REDUCED_MOTION_DURATION = 1;
const NAV_BUTTON = "static h-6 w-6 translate-x-0 translate-y-0 rotate-0 [&_svg]:h-3.5 [&_svg]:w-3.5";

function monthName(month: string): string {
  const [year, monthIndex] = month.split("-").map(Number);
  return new Date(year, monthIndex - 1, 1).toLocaleString("en-IN", { month: "long" });
}

function cardHref(card: InsightCard): string {
  if (card.action === "import" || !card.link) return IMPORT_PATH;
  const { start, end, category, bank, q, direction } = card.link;
  return ledgerHref({
    start: start ?? undefined,
    end: end ?? undefined,
    category: category ?? undefined,
    bank: bank ?? undefined,
    q: q ?? undefined,
    direction: direction ?? undefined,
  });
}

export function MonthlyInsightCard({
  month,
  banks,
  bank,
}: {
  month: string;
  /** Overview bank filter (null = all banks). */
  banks: string[] | null;
  /** The one selected bank, for the empty-state ledger link. */
  bank?: string;
}) {
  const { data, isPending, isError, error, refetch } = useQuery(monthlyInsightQueryOptions(month, banks));
  const [api, setApi] = useState<CarouselApi>();
  const [current, setCurrent] = useState(0);
  const [reduceMotion] = useState(
    () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false,
  );

  useEffect(() => {
    if (!api) return;
    const onSelect = () => setCurrent(api.selectedScrollSnap());
    onSelect();
    api.on("select", onSelect);
    api.on("reInit", onSelect);
    return () => {
      api.off("select", onSelect);
      api.off("reInit", onSelect);
    };
  }, [api]);

  // A new month or bank filter starts again at the first insight.
  useEffect(() => {
    api?.scrollTo(0, true);
  }, [api, data]);

  if (isError) {
    return (
      <div className="mt-2">
        <ErrorState
          message={error instanceof Error ? error.message : "Could not load insights."}
          onRetry={() => void refetch()}
        />
      </div>
    );
  }

  if (isPending) {
    return (
      <div className="mt-2 space-y-2" aria-busy="true" aria-label="Loading insights">
        <div className="h-3 w-full animate-pulse bg-parsel-soft" />
        <div className="h-3 w-4/5 animate-pulse bg-parsel-soft" />
        <div className="h-3 w-3/5 animate-pulse bg-parsel-soft" />
      </div>
    );
  }

  if (!data) {
    return <p className="mt-1 text-sm text-parsel-muted">No transactions this month yet.</p>;
  }

  const name = monthName(month);
  if (data.insights.length === 0) {
    return (
      <div className="mt-1 flex flex-col gap-1.5">
        <p className="text-sm leading-snug text-parsel-secondary">Nothing stood out in {name}.</p>
        <Link
          to={ledgerHref({ ...monthRange(month), bank })}
          className="tlink text-[11px] font-semibold text-parsel-primary"
        >
          See {name} in the ledger ↗
        </Link>
      </div>
    );
  }

  const cards = data.insights;
  const count = cards.length;
  const shown = cards[Math.min(current, count - 1)];
  return (
    <Carousel
      setApi={setApi}
      opts={{ loop: true, watchDrag: false, ...(reduceMotion ? { duration: REDUCED_MOTION_DURATION } : {}) }}
      aria-label={`Insights for ${name}`}
      // The first child is Embla's viewport: let it take the card's free height so the Ask box sits at the bottom.
      className="mt-1.5 flex min-h-0 flex-1 flex-col [&>div:first-child]:min-h-0 [&>div:first-child]:flex-1"
    >
      <CarouselContent className="h-full">
        {cards.map((card, index) => (
          <CarouselItem
            key={`${card.kind}-${index}`}
            aria-label={`${index + 1} of ${count}: ${card.kind}`}
            className="ov-slide flex min-h-0 flex-col gap-1.5 overflow-hidden"
          >
            <Badge
              variant="outline"
              className={`shrink-0 self-start px-1.5 py-0 text-[11px] uppercase leading-[1.45] tracking-wide ${
                card.warn ? "border-parsel-outflow text-parsel-outflow" : "text-parsel-secondary"
              } ${card.action === "import" ? "border-dashed" : ""}`}
            >
              {card.kind}
            </Badge>
            <p className="line-clamp-3 shrink-0 text-sm leading-[1.4] text-parsel-neutral" title={card.sentence}>
              {card.sentence}
            </p>
            <p className="shrink-0 truncate text-[11px] text-parsel-muted" title={card.basis}>
              {card.basis}
            </p>
            {card.question ? (
              <Link
                to={`/chat?q=${encodeURIComponent(card.question)}`}
                title={card.question}
                className="ov-ask mt-auto block shrink-0 truncate border border-parsel-border px-2.5 py-1.5 text-left text-xs text-parsel-text press hover:border-parsel-primary hover:text-parsel-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="font-semibold text-parsel-primary">Ask Parsel ›</span> {card.question}
              </Link>
            ) : null}
          </CarouselItem>
        ))}
      </CarouselContent>
      <div className="mt-2 flex shrink-0 items-center gap-2.5 border-t border-parsel-border pt-2">
        <Link to={cardHref(shown)} className="tlink shrink-0 text-[11px] font-semibold text-parsel-primary">
          {shown.action === "import" ? "Import statement" : "See them"} ↗
        </Link>
        {count > 1 ? (
          <>
            <div className="flex flex-1 gap-[3px]">
              {cards.map((card, index) => (
                <button
                  key={`${card.kind}-${index}`}
                  type="button"
                  aria-label={`Insight ${index + 1}: ${card.kind}`}
                  aria-current={index === current}
                  onClick={() => api?.scrollTo(index)}
                  className={`h-1 flex-1 ${index === current ? "bg-parsel-primary" : "bg-parsel-soft hover:bg-parsel-border"} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1`}
                />
              ))}
            </div>
            <div className="flex items-center gap-0.5">
              <CarouselPrevious className={NAV_BUTTON} />
              <span className="min-w-[2.75rem] text-center text-[11px] tabular-nums text-parsel-muted" aria-live="polite">
                {current + 1} / {count}
              </span>
              <CarouselNext className={NAV_BUTTON} />
            </div>
          </>
        ) : null}
      </div>
    </Carousel>
  );
}
