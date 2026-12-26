import { useCallback, useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  getCoreRowModel,
  useReactTable,
  type PaginationState,
  type SortingState,
  type VisibilityState,
} from "@tanstack/react-table";
import { useSearchParams } from "react-router-dom";

import { DataTable } from "@/components/data-table/data-table";
import { DataTablePagination } from "@/components/data-table/data-table-pagination";
import { StatusAlert } from "@/components/feedback/StatusAlert";
import { Toast, type ToastMessage } from "@/components/feedback/Toast";
import { AddTransactionDrawer } from "@/components/transactions/AddTransactionDrawer";
import { ConfirmDeleteDialog } from "@/components/transactions/ConfirmDeleteDialog";
import { EditTransactionDialog } from "@/components/transactions/EditTransactionDialog";
import { createLedgerColumns } from "@/components/transactions/ledgerColumns";
import { localDateIso, monthStartLocal } from "@/components/transactions/LedgerDateRange";
import { LedgerToolbar, type LedgerFilters } from "@/components/transactions/LedgerToolbar";
import { Button } from "@/components/ui/button";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { banksQueryOptions } from "@/lib/banksQuery";
import { invalidateDashboardOverview } from "@/lib/dashboardQuery";
import { formatInrSigned, signedAmount } from "@/lib/format";
import { trackerConfigQueryOptions } from "@/lib/trackerConfigQuery";
import {
  invalidateTransactionSearch,
  transactionSearchQueryOptions,
} from "@/lib/transactionSearchQuery";
import {
  deleteTransaction,
  exportTransactions,
  updateTransaction,
  type SearchParams,
  type SortColumn,
} from "@/api/tracker";
import type { Transaction } from "@/lib/types";
import { cn } from "@/lib/utils";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
/** A deleted row slides out this long before the table closes the gap. */
const ROW_EXIT_MS = 190;
/** Matches the .flash animation, after which the new-row marker is dropped. */
const ROW_FLASH_MS = 1400;
/** Table min width with 0, 1 or 2 of the 11.5rem timestamp columns shown (static strings for Tailwind). */
const LEDGER_MIN_WIDTH_BY_TIMESTAMP_COLUMNS = [
  "[&_table]:min-w-[56rem]",
  "[&_table]:min-w-[68rem]",
  "[&_table]:min-w-[80rem]",
] as const;

function defaultFilters(): LedgerFilters {
  return {
    startDate: monthStartLocal(),
    endDate: localDateIso(),
    query: "",
    category: "",
    paymentMethod: "",
    bank: "",
    direction: "",
  };
}

/** Filters carried by deep links (Overview click-through, Settings); only params that are present. */
function filtersFromUrl(params: URLSearchParams): Partial<LedgerFilters> {
  const start = params.get("start")?.trim() ?? "";
  const end = params.get("end")?.trim() ?? "";
  const direction = params.get("direction");
  const fromUrl: Partial<LedgerFilters> = {};
  if (ISO_DATE.test(start)) fromUrl.startDate = start;
  if (ISO_DATE.test(end)) fromUrl.endDate = end;
  const category = params.get("category")?.trim();
  if (category) fromUrl.category = category;
  const bank = params.get("bank")?.trim();
  if (bank) fromUrl.bank = bank;
  const query = params.get("q")?.trim();
  if (query) fromUrl.query = query;
  if (direction === "debit" || direction === "credit") fromUrl.direction = direction;
  return fromUrl;
}

/** Swap a reversed range (e.g. a deep link's single bound past the default other end). */
function withOrderedRange(filters: LedgerFilters): LedgerFilters {
  if (filters.startDate <= filters.endDate) return filters;
  return { ...filters, startDate: filters.endDate, endDate: filters.startDate };
}

export function SearchPage() {
  const [urlParams] = useSearchParams();
  const { data: trackerConfig } = useQuery(trackerConfigQueryOptions());
  const categories = trackerConfig?.categories ?? [];
  const paymentMethods = trackerConfig?.payment_methods ?? [];
  // Entry uses active banks; filtering + editing history use all profile banks.
  const activeBanks = trackerConfig?.banks ?? [];
  const { data: profileBanks } = useQuery(banksQueryOptions());
  const allBanks = (profileBanks ?? []).map((b) => b.bank);

  const [filters, setFilters] = useState<LedgerFilters>(() =>
    withOrderedRange({ ...defaultFilters(), ...filtersFromUrl(urlParams) }),
  );

  useEffect(() => {
    const fromUrl = filtersFromUrl(urlParams);
    if (Object.keys(fromUrl).length === 0) return;
    setFilters((current) => withOrderedRange({ ...current, ...fromUrl }));
  }, [urlParams]);

  const [sorting, setSorting] = useState<SortingState>([{ id: "transaction_date", desc: true }]);
  const [pagination, setPagination] = useState<PaginationState>({ pageIndex: 0, pageSize: 15 });
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({
    created_at: false,
    updated_at: false,
  });

  const [addOpen, setAddOpen] = useState(false);
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [deleting, setDeleting] = useState<Transaction | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [flashId, setFlashId] = useState<string | null>(null);
  const [leavingId, setLeavingId] = useState<string | null>(null);
  const dismissToast = useCallback(() => setToast(null), []);

  function showToast(text: string): void {
    setToast({ text, id: Date.now() });
  }
  const [actionError, setActionError] = useState<string | null>(null);

  const debouncedQuery = useDebouncedValue(filters.query, 300);

  const searchParams: SearchParams = useMemo(
    () => ({
      start_date: filters.startDate,
      end_date: filters.endDate,
      q: debouncedQuery.trim() || undefined,
      category: filters.category || undefined,
      payment_method: filters.paymentMethod || undefined,
      bank: filters.bank || undefined,
      is_debit: filters.direction === "" ? undefined : filters.direction === "debit",
      sort_column: (sorting[0]?.id ?? "transaction_date") as SortColumn,
      sort_desc: sorting[0]?.desc ?? true,
      page: pagination.pageIndex + 1,
      page_size: pagination.pageSize,
    }),
    [
      filters.startDate,
      filters.endDate,
      filters.category,
      filters.paymentMethod,
      filters.bank,
      filters.direction,
      debouncedQuery,
      sorting,
      pagination.pageIndex,
      pagination.pageSize,
    ],
  );

  const { data, isPending, isFetching, isError, error, refetch } = useQuery(
    transactionSearchQueryOptions(searchParams, true),
  );

  const rows = data?.items ?? [];
  const total = data?.total ?? 0;

  const isDirty = useMemo(() => {
    const base = defaultFilters();
    return (
      filters.startDate !== base.startDate ||
      filters.endDate !== base.endDate ||
      filters.query !== "" ||
      filters.category !== "" ||
      filters.paymentMethod !== "" ||
      filters.bank !== "" ||
      filters.direction !== ""
    );
  }, [filters]);

  const hasNarrowingFilters =
    filters.query !== "" ||
    filters.category !== "" ||
    filters.paymentMethod !== "" ||
    filters.bank !== "" ||
    filters.direction !== "";

  const resetPage = useCallback(() => {
    setPagination((current) => (current.pageIndex === 0 ? current : { ...current, pageIndex: 0 }));
  }, []);

  const onFiltersChange = useCallback(
    (next: Partial<LedgerFilters>) => {
      setFilters((current) => ({ ...current, ...next }));
      resetPage();
    },
    [resetPage],
  );

  const onReset = useCallback(() => {
    setFilters(defaultFilters());
    resetPage();
  }, [resetPage]);

  const columns = useMemo(
    () => createLedgerColumns({ onEdit: setEditing, onDelete: setDeleting }),
    [],
  );

  const table = useReactTable({
    data: rows,
    columns,
    getRowId: (row) => row.id,
    getCoreRowModel: getCoreRowModel(),
    manualPagination: true,
    manualSorting: true,
    pageCount: total > 0 ? Math.ceil(total / pagination.pageSize) : 0,
    rowCount: total,
    enableSortingRemoval: false,
    state: { sorting, pagination, columnVisibility },
    onSortingChange: (updater) => {
      setSorting(updater);
      resetPage();
    },
    onPaginationChange: setPagination,
    onColumnVisibilityChange: setColumnVisibility,
  });

  async function withMutation(action: () => Promise<void>, failureTitle: string) {
    setSubmitting(true);
    setActionError(null);
    try {
      await action();
      await invalidateTransactionSearch();
      void invalidateDashboardOverview();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : `${failureTitle}.`);
    } finally {
      setSubmitting(false);
    }
  }

  async function onEditSave() {
    if (!editing) return;
    const target = editing;
    await withMutation(async () => {
      await updateTransaction(target.id, target);
      setEditing(null);
      showToast("Transaction updated");
    }, "Update failed");
  }

  async function onDeleteConfirm() {
    if (!deleting) return;
    const target = deleting;
    await withMutation(async () => {
      await deleteTransaction(target.id);
      setDeleting(null);
      // The row slides out before the refetch closes the gap.
      setLeavingId(target.id);
      await new Promise((resolve) => window.setTimeout(resolve, ROW_EXIT_MS));
      showToast("Transaction deleted");
    }, "Delete failed");
  }

  // A row the user just created flashes once; scroll it into view if it's on this page.
  useEffect(() => {
    if (!flashId || !rows.some((row) => row.id === flashId)) return;
    document.querySelector(`[data-row-id="${CSS.escape(flashId)}"]`)?.scrollIntoView({ block: "nearest" });
    const timer = window.setTimeout(() => setFlashId(null), ROW_FLASH_MS);
    return () => window.clearTimeout(timer);
  }, [flashId, rows]);

  async function onExport(): Promise<boolean> {
    try {
      const blob = await exportTransactions({
        start_date: searchParams.start_date,
        end_date: searchParams.end_date,
        q: searchParams.q,
        category: searchParams.category,
        payment_method: searchParams.payment_method,
        bank: searchParams.bank,
        is_debit: searchParams.is_debit,
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `transactions_${searchParams.start_date}_${searchParams.end_date}.csv`;
      link.click();
      URL.revokeObjectURL(url);
      return true;
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Export failed.");
      return false;
    }
  }

  const firstLoad = isPending;

  return (
    <div className="flex h-full w-full min-h-0 flex-col gap-1.5">
      <h1 className="sr-only">Ledger</h1>
      {actionError ? (
        <StatusAlert
          variant="error"
          title="Something went wrong"
          description={actionError}
          onDismiss={() => setActionError(null)}
        />
      ) : null}
      {isError ? (
        <StatusAlert
          variant="error"
          title="Search failed"
          description={error instanceof Error ? error.message : "Could not load transactions."}
          action={
            <Button size="sm" variant="outline" type="button" onClick={() => void refetch()}>
              Retry
            </Button>
          }
        />
      ) : null}

      <LedgerToolbar
        filters={filters}
        onFiltersChange={onFiltersChange}
        onReset={onReset}
        isDirty={isDirty}
        categories={categories}
        paymentMethods={paymentMethods}
        banks={allBanks}
        table={table}
        onExport={onExport}
        canExport={total > 0}
        onAdd={() => setAddOpen(true)}
      />

      <AddTransactionDrawer
        open={addOpen}
        onOpenChange={setAddOpen}
        categories={categories}
        paymentMethods={paymentMethods}
        banks={activeBanks}
        onSaved={(created) => {
          setAddOpen(false);
          setFlashId(created.id);
          void invalidateTransactionSearch();
          showToast("Transaction saved");
        }}
      />

      <div className="flex min-h-0 flex-1 flex-col">
        <DataTable
          table={table}
          isLoading={firstLoad}
          isRefreshing={isFetching && !firstLoad}
          skeletonRows={Math.min(pagination.pageSize, 10)}
          rowClassName={(row) =>
            row.id === leavingId
              ? "-translate-x-2 opacity-0 duration-[180ms]"
              : row.id === flashId
                ? "flash"
                : undefined
          }
          // Fixed layout: Description (the only unsized column) fills the leftover width and
          // truncates. The min width (sized columns + ~16rem for Description) grows by one 11.5rem
          // timestamp column each time Created at / Updated at is shown, so Description never collapses.
          className={cn(
            "[&_table]:table-fixed",
            LEDGER_MIN_WIDTH_BY_TIMESTAMP_COLUMNS[
              Number(columnVisibility.created_at !== false) + Number(columnVisibility.updated_at !== false)
            ],
          )}
          empty={
            <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
              <p className="text-sm text-parsel-text">
                {hasNarrowingFilters ? "No transactions match these filters" : "Nothing recorded in this range"}
              </p>
              <p className="max-w-sm text-xs text-parsel-muted">
                {hasNarrowingFilters
                  ? "Widen the date range or clear a filter to see more."
                  : "Pick a wider date range, or add your first entry for these dates."}
              </p>
              <div className="mt-1 flex gap-1.5">
                {isDirty ? (
                  <Button variant="outline" size="sm" onClick={onReset}>
                    Reset filters
                  </Button>
                ) : null}
                <Button
                  size="sm"
                  variant={isDirty ? "ghost" : "default"}
                  onClick={() => setAddOpen(true)}
                >
                  Add transaction
                </Button>
              </div>
            </div>
          }
        />
        <DataTablePagination table={table} />
      </div>

      <EditTransactionDialog
        open={Boolean(editing)}
        transaction={editing}
        categories={categories}
        paymentMethods={paymentMethods}
        banks={allBanks}
        loading={submitting}
        onChange={setEditing}
        onSave={() => void onEditSave()}
        onCancel={() => setEditing(null)}
      />
      <ConfirmDeleteDialog
        open={Boolean(deleting)}
        loading={submitting}
        itemLabel={
          deleting
            ? `${deleting.transaction_date} — ${formatInrSigned(signedAmount(deleting.amount, deleting.is_debit))}`
            : ""
        }
        onConfirm={() => void onDeleteConfirm()}
        onCancel={() => setDeleting(null)}
      />
      <Toast toast={toast} onDismiss={dismissToast} />
    </div>
  );
}
