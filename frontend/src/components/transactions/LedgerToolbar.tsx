import { useEffect, useState } from "react";
import type { Table } from "@tanstack/react-table";
import { Check, Download, Plus, RotateCcw, Search, X } from "lucide-react";

import { DataTableFilterSelect } from "@/components/data-table/data-table-filter-select";
import { DataTableViewOptions } from "@/components/data-table/data-table-view-options";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LedgerDateRange } from "@/components/transactions/LedgerDateRange";
import type { Category, Transaction } from "@/lib/types";

export type LedgerFilters = {
  startDate: string;
  endDate: string;
  query: string;
  category: string;
  paymentMethod: string;
  bank: string;
  /** "" = any, "debit" = money out, "credit" = money in. */
  direction: "" | "debit" | "credit";
};

/** How long Export shows "Exported" after a download. */
const EXPORTED_MS = 1500;

const DIRECTION_OPTIONS = [
  { value: "debit", label: "Money out" },
  { value: "credit", label: "Money in" },
];

export function LedgerToolbar({
  filters,
  onFiltersChange,
  onReset,
  isDirty,
  categories,
  paymentMethods,
  banks,
  table,
  onExport,
  canExport,
  onAdd,
}: {
  filters: LedgerFilters;
  onFiltersChange: (next: Partial<LedgerFilters>) => void;
  onReset: () => void;
  isDirty: boolean;
  categories: Category[];
  paymentMethods: string[];
  banks: string[];
  table: Table<Transaction>;
  /** Resolves true when the file was downloaded. */
  onExport: () => Promise<boolean>;
  canExport: boolean;
  onAdd: () => void;
}) {
  const [exported, setExported] = useState(false);

  useEffect(() => {
    if (!exported) return;
    const timer = window.setTimeout(() => setExported(false), EXPORTED_MS);
    return () => window.clearTimeout(timer);
  }, [exported]);

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <div className="relative min-w-[13rem] flex-1">
        <Search
          className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-parsel-muted"
          aria-hidden
        />
        <Input
          value={filters.query}
          onChange={(event) => onFiltersChange({ query: event.target.value })}
          onKeyDown={(event) => {
            if (event.key === "Escape" && filters.query) {
              event.preventDefault();
              onFiltersChange({ query: "" });
            }
          }}
          placeholder="Search descriptions, categories, methods, banks…"
          aria-label="Search transactions"
          // The default offset ring would crowd the date button, so focus recolours the border.
          className="h-8 border-parsel-border pl-8 pr-8 text-xs focus-visible:border-ring focus-visible:ring-0 focus-visible:ring-offset-0"
        />
        {/* The × fades in once there's text. */}
        <button
          type="button"
          onClick={() => onFiltersChange({ query: "" })}
          aria-label="Clear search"
          aria-hidden={!filters.query}
          tabIndex={filters.query ? undefined : -1}
          className={`absolute right-1.5 top-1/2 flex size-5 -translate-y-1/2 items-center justify-center text-parsel-muted transition-[color,opacity,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:text-parsel-text focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring ${
            filters.query ? "scale-100 opacity-100" : "pointer-events-none scale-75 opacity-0"
          }`}
        >
          <X className="size-3.5" />
        </button>
      </div>

      <LedgerDateRange
        startDate={filters.startDate}
        endDate={filters.endDate}
        onChange={(start, end) => onFiltersChange({ startDate: start, endDate: end })}
      />

      <DataTableFilterSelect
        label="Category"
        value={filters.category}
        onChange={(value) => onFiltersChange({ category: value })}
        allLabel="All categories"
        options={categories.map((item) => ({ value: item.name, label: item.name }))}
        disabled={categories.length === 0}
      />

      <DataTableFilterSelect
        label="Method"
        value={filters.paymentMethod}
        onChange={(value) => onFiltersChange({ paymentMethod: value })}
        allLabel="All methods"
        options={paymentMethods.map((item) => ({ value: item, label: item }))}
        disabled={paymentMethods.length === 0}
      />

      <DataTableFilterSelect
        label="Bank"
        value={filters.bank}
        onChange={(value) => onFiltersChange({ bank: value })}
        allLabel="All banks"
        options={banks.map((item) => ({ value: item, label: item }))}
        disabled={banks.length === 0}
      />

      <DataTableFilterSelect
        label="Type"
        value={filters.direction}
        onChange={(value) => onFiltersChange({ direction: value as LedgerFilters["direction"] })}
        allLabel="Both directions"
        options={DIRECTION_OPTIONS}
      />

      {isDirty ? (
        <Button
          variant="ghost"
          size="sm"
          onClick={onReset}
          className="h-8 gap-1.5 px-2 text-xs font-normal text-parsel-muted hover:text-parsel-text"
        >
          <RotateCcw className="size-3.5" />
          Reset
        </Button>
      ) : null}

      <div className="ml-auto flex items-center gap-1.5">
        <DataTableViewOptions table={table} />
        <Button
          variant="outline"
          size="sm"
          onClick={async () => {
            if (await onExport()) setExported(true);
          }}
          disabled={!canExport}
          className="h-8 gap-2 text-parsel-muted hover:text-parsel-text"
        >
          <span className="swap" data-on={exported} aria-hidden>
            <Download />
            <Check />
          </span>
          <span className="hidden sm:inline" aria-live="polite">
            {exported ? "Exported" : "Export"}
          </span>
        </Button>
        <Button type="button" size="sm" className="h-8 gap-1.5" onClick={onAdd}>
          <Plus />
          Add
        </Button>
      </div>
    </div>
  );
}
