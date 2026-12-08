import { useLayoutEffect, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { AlertCircle, Check, Plus, X } from "lucide-react";

import type { ImportFieldIssue } from "@/api/tracker";
import { CategorySelect } from "@/components/transactions/CategorySelect";
import { Checkbox } from "@/components/ui/checkbox";
import { DatePicker } from "@/components/ui/date-picker";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { isCategoryKnown, isRowSelectable, type EditableImportRow } from "@/lib/importReview";
import type { Category } from "@/lib/types";
import { cn } from "@/lib/utils";

const DESCRIPTION_MIN_PX = 28; // matches h-7
/** Widths of the pinned edge columns, also used as the offsets of the columns pinned beside them. */
const SELECT_WIDTH = "2rem";
const ACTIONS_WIDTH = "2.25rem";

function ImportDescriptionField({
  value,
  label,
  expanded,
  disabled,
  onChange,
}: {
  value: string;
  label: string;
  expanded: boolean;
  disabled: boolean;
  onChange: (next: string | null) => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    if (!expanded) return;
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      el.style.height = "0px";
      el.style.height = `${Math.max(el.scrollHeight, DESCRIPTION_MIN_PX)}px`;
    };
    fit();
    // The column's width follows the window, so refit when it changes (not on our own height changes).
    let width = el.offsetWidth;
    const observer = new ResizeObserver(() => {
      if (el.offsetWidth === width) return;
      width = el.offsetWidth;
      fit();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [expanded, value]);

  if (!expanded) {
    return (
      <Input
        value={value}
        title={value || undefined}
        disabled={disabled}
        placeholder="—"
        aria-label={label}
        onChange={(e) => onChange(e.target.value || null)}
        className="h-7 min-w-0 truncate rounded-none border-input px-2 text-xs shadow-none"
      />
    );
  }

  return (
    <Textarea
      ref={ref}
      value={value}
      title={value || undefined}
      disabled={disabled}
      placeholder="—"
      aria-label={label}
      rows={1}
      onChange={(e: ChangeEvent<HTMLTextAreaElement>) => onChange(e.target.value || null)}
      className="min-h-7 resize-none overflow-hidden rounded-none border-input px-2 py-1.5 text-xs leading-snug shadow-none"
    />
  );
}

/** Accessible name for a row control, e.g. "Amount, row 6": the column header isn't announced per cell. */
function rowLabel(field: string, row: EditableImportRow): string {
  return `${field}, row ${row.source_row}`;
}

function fieldIssue(row: EditableImportRow, field: string): ImportFieldIssue | undefined {
  if (row.imported) return undefined;
  return row.issues.find((issue) => issue.field === field);
}

function FieldShell({
  issue,
  children,
  className,
}: {
  issue?: ImportFieldIssue;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("space-y-0.5", className)}>
      {children}
      {issue ? (
        <p
          className="flex items-center gap-1 text-[10px] leading-none text-parsel-outflow"
          title={issue.message}
        >
          <AlertCircle className="size-2.5 shrink-0" aria-hidden />
          <span className="truncate">{issue.message}</span>
        </p>
      ) : null}
    </div>
  );
}

function fieldInputClass(issue?: ImportFieldIssue) {
  return cn(
    "h-7 rounded-none border-input px-2 text-xs shadow-none",
    issue && "border-parsel-outflow ring-1 ring-parsel-outflow/30",
  );
}

/** Static cell text sits on the same baseline as the h-7 inline editors beside it. */
const staticCellClass = "flex h-7 items-center";

type AmountSide = "debit" | "credit";

/** Which of the Debit/Credit columns holds the amount; null until the row says. */
function amountSide(row: EditableImportRow): AmountSide | null {
  const raw = row.is_debit.trim().toLowerCase();
  if (!raw) return null;
  return ["false", "f", "0", "no", "n"].includes(raw) ? "credit" : "debit";
}

const FIELD_LABELS: Record<string, string> = {
  transaction_date: "Date",
  is_debit: "Debit/Credit",
  category: "Category",
  amount: "Amount",
  payment_method: "Method",
  bank: "Bank",
  description: "Description",
  duplicate: "Duplicate",
  row: "Row",
};

/** Hover/focus summary of everything blocking a row, so "Fix" says what to fix. */
function RowIssuesHint({ issues, label }: { issues: ImportFieldIssue[]; label: string }) {
  const [open, setOpen] = useState(false);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        className={cn(
          staticCellClass,
          "gap-1 text-[10px] font-semibold uppercase tracking-wide text-parsel-outflow underline decoration-dotted underline-offset-2",
        )}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        aria-label={label}
      >
        <AlertCircle className="size-3 shrink-0" aria-hidden />
        Fix
      </PopoverTrigger>
      <PopoverContent
        align="end"
        side="left"
        className="pointer-events-none w-60 border-parsel-border bg-parsel-surface p-3"
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
      >
        <p className="text-[10px] font-semibold uppercase tracking-wide text-parsel-muted">
          {issues.length} issue{issues.length === 1 ? "" : "s"} on this row
        </p>
        <ul className="mt-2 space-y-1.5">
          {issues.map((issue, index) => (
            <li key={`${issue.field}-${index}`} className="text-xs leading-snug text-parsel-text">
              <span className="font-semibold">{FIELD_LABELS[issue.field] ?? issue.field}</span>
              {" — "}
              {issue.message}
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

export function createImportReviewColumns({
  categories,
  paymentMethods,
  onRowChange,
  onApproveNewCategory,
  onRemoveRow,
}: {
  categories: Category[];
  paymentMethods: string[];
  onRowChange: (sourceRow: number, patch: Partial<EditableImportRow>) => void;
  onApproveNewCategory: (sourceRow: number) => void;
  onRemoveRow?: (sourceRow: number) => void;
}): ColumnDef<EditableImportRow>[] {
  // Bank-statement layout: the amount sits under Debit or Credit, and typing in one moves it there.
  const amountColumn = (side: AmountSide, label: string): ColumnDef<EditableImportRow> => ({
    id: side,
    meta: { label, align: "right", width: "6rem", skeletonWidth: "60%" },
    header: () => (
      <span className="text-[10px] font-semibold uppercase tracking-[0.08em]">{label}</span>
    ),
    cell: ({ row }) => {
      const current = amountSide(row.original);
      // Until debit or credit is known, both columns show the amount and are flagged; the message shows once, under Debit.
      const shown = current === side || current === null;
      const issue =
        current === null
          ? fieldIssue(row.original, "is_debit")
          : (fieldIssue(row.original, "amount") ?? fieldIssue(row.original, "is_debit"));
      const showMessage = current === side || (current === null && side === "debit");
      return (
        <FieldShell
          issue={showMessage ? issue : undefined}
          className="text-right [&>p]:justify-end"
        >
          <Input
            value={shown ? row.original.amount : ""}
            onChange={(e) =>
              onRowChange(row.original.source_row, {
                amount: e.target.value,
                is_debit: side === "debit" ? "true" : "false",
              })
            }
            disabled={row.original.imported}
            className={cn(
              fieldInputClass(shown ? issue : undefined),
              "tabular-nums text-right",
              current === side &&
                (side === "debit" ? "text-parsel-outflow" : "text-parsel-inflow"),
            )}
            inputMode="decimal"
            aria-invalid={Boolean(shown && issue)}
            aria-label={rowLabel(label, row.original)}
          />
        </FieldShell>
      );
    },
  });

  return [
    {
      id: "select",
      enableSorting: false,
      enableHiding: false,
      meta: { width: SELECT_WIDTH, skeletonWidth: "1rem", sticky: { side: "left" } },
      header: ({ table }) => {
        const eligible = table.getRowModel().rows.filter((row) => isRowSelectable(row.original));
        const selectedEligible = eligible.filter((row) => row.getIsSelected());
        const allSelected = eligible.length > 0 && selectedEligible.length === eligible.length;
        const someSelected = selectedEligible.length > 0 && !allSelected;

        return (
          <Checkbox
            checked={allSelected || (someSelected && "indeterminate")}
            disabled={eligible.length === 0}
            onCheckedChange={(value: boolean | "indeterminate") => {
              for (const row of eligible) {
                row.toggleSelected(value === true);
              }
            }}
            aria-label="Select all ready rows"
            className="translate-y-[1px]"
          />
        );
      },
      cell: ({ row }) => (
        <span className={staticCellClass}>
          <Checkbox
            checked={row.getIsSelected()}
            disabled={!isRowSelectable(row.original)}
            onCheckedChange={(value: boolean | "indeterminate") =>
              row.toggleSelected(value === true)
            }
            aria-label={`Select row ${row.original.source_row}`}
          />
        </span>
      ),
    },
    {
      accessorKey: "transaction_date",
      // Fixed: the picker always shows an icon and dd/mm/yyyy.
      meta: { label: "Date", width: "7.75rem", skeletonWidth: "5rem", sticky: { side: "left", offset: SELECT_WIDTH } },
      header: () => <span className="text-[10px] font-semibold uppercase tracking-[0.08em]">Date</span>,
      cell: ({ row }) => {
        const issue = fieldIssue(row.original, "transaction_date");
        return (
          <FieldShell issue={issue}>
            <DatePicker
              value={row.original.transaction_date}
              onChange={(value) =>
                onRowChange(row.original.source_row, { transaction_date: value })
              }
              disabled={row.original.imported}
              placeholder="Date"
              aria-label={rowLabel("Date", row.original)}
              className={cn(
                "h-7 rounded-none px-2 text-xs shadow-none",
                "[&_svg]:size-3.5",
                issue && "border-parsel-outflow ring-1 ring-parsel-outflow/30",
              )}
            />
          </FieldShell>
        );
      },
    },
    {
      accessorKey: "category",
      meta: { label: "Category", width: "9.5rem", skeletonWidth: "70%" },
      header: () => (
        <span className="text-[10px] font-semibold uppercase tracking-[0.08em]">Category</span>
      ),
      cell: ({ row }) => {
        const issue = fieldIssue(row.original, "category");
        const unknown = issue?.code === "unknown_category";
        const name = row.original.category.trim();

        if (row.original.imported) {
          return (
            <span className={cn(staticCellClass, "text-parsel-muted")}>
              <span className="truncate">{row.original.category}</span>
            </span>
          );
        }

        return (
          // An unmapped category is a choice, not a mistake, so it reads as an action instead of an error.
          <FieldShell issue={unknown ? undefined : issue}>
            <CategorySelect
              value={row.original.category}
              categories={categories}
              onChange={(next) =>
                onRowChange(row.original.source_row, {
                  category: next,
                  category_from_history: false,
                  approved_new_category: !isCategoryKnown(next, categories),
                })
              }
              allowEmpty
              placeholder="Category"
              size="xs"
              invalid={Boolean(issue) && !unknown}
              aria-label={rowLabel("Category", row.original)}
            />
            {unknown ? (
              <button
                type="button"
                className="flex w-full items-center gap-1 text-[10px] leading-none text-parsel-primary hover:underline"
                title={issue?.message}
                onClick={() => onApproveNewCategory(row.original.source_row)}
              >
                <Plus className="size-2.5 shrink-0" aria-hidden />
                <span className="truncate">Create &quot;{name}&quot;</span>
              </button>
            ) : row.original.approved_new_category && !isCategoryKnown(name, categories) ? (
              <p className="text-[10px] leading-none text-parsel-muted">New category</p>
            ) : null}
          </FieldShell>
        );
      },
    },
    {
      accessorKey: "description",
      // No width: Description takes whatever the fixed columns leave.
      meta: { label: "Description", skeletonWidth: "85%" },
      header: () => (
        <span className="text-[10px] font-semibold uppercase tracking-[0.08em]">Description</span>
      ),
      cell: ({ row }) => (
        <ImportDescriptionField
          value={row.original.description ?? ""}
          label={rowLabel("Description", row.original)}
          expanded={!row.original.imported && !row.original.is_ready}
          disabled={row.original.imported}
          onChange={(next) =>
            onRowChange(row.original.source_row, { description: next })
          }
        />
      ),
    },
    amountColumn("debit", "Debit"),
    amountColumn("credit", "Credit"),
    {
      accessorKey: "payment_method",
      meta: { label: "Method", width: "7.5rem", skeletonWidth: "60%" },
      header: () => (
        <span className="text-[10px] font-semibold uppercase tracking-[0.08em]">Method</span>
      ),
      cell: ({ row }) => {
        const issue = fieldIssue(row.original, "payment_method");
        return (
          <FieldShell issue={issue}>
            <NativeSelect
              size="xs"
              value={row.original.payment_method ?? ""}
              onChange={(e) =>
                onRowChange(row.original.source_row, {
                  payment_method: e.target.value || null,
                })
              }
              disabled={row.original.imported}
              aria-invalid={Boolean(issue)}
              aria-label={rowLabel("Method", row.original)}
            >
              <NativeSelectOption value="">—</NativeSelectOption>
              {paymentMethods.map((item) => (
                <NativeSelectOption key={item} value={item}>
                  {item}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </FieldShell>
        );
      },
    },
    {
      id: "status",
      // Fits "✓ Imported"; pinned so it stays in view when a narrow window scrolls sideways.
      meta: {
        label: "Status",
        width: "5rem",
        skeletonWidth: "4rem",
        sticky: { side: "right", offset: onRemoveRow ? ACTIONS_WIDTH : undefined },
      },
      header: () => (
        <span className="text-[10px] font-semibold uppercase tracking-[0.08em]">Status</span>
      ),
      cell: ({ row }) => {
        if (row.original.imported) {
          return (
            <span
              className={cn(
                staticCellClass,
                "gap-1 text-[10px] font-semibold uppercase tracking-wide text-parsel-muted",
              )}
            >
              <Check className="size-3 shrink-0" aria-hidden />
              Imported
            </span>
          );
        }
        if (row.original.is_duplicate && !row.original.force_duplicate) {
          const message =
            row.original.issues.find((issue) => issue.code === "duplicate")?.message ??
            "Duplicate transaction";
          return (
            <div className="space-y-1">
              <span
                className={cn(
                  staticCellClass,
                  "gap-1 text-[10px] font-semibold uppercase tracking-wide text-amber-700",
                )}
                title={message}
              >
                <AlertCircle className="size-3 shrink-0" aria-hidden />
                Duplicate
              </span>
              <button
                type="button"
                className="text-[10px] font-semibold uppercase tracking-wide text-parsel-text underline decoration-dotted underline-offset-2"
                onClick={() =>
                  onRowChange(row.original.source_row, { force_duplicate: true })
                }
                aria-label={rowLabel("Import anyway", row.original)}
              >
                Import anyway
              </button>
            </div>
          );
        }
        if (row.original.is_ready) {
          return (
            <span
              className={cn(
                staticCellClass,
                "text-[10px] font-semibold uppercase tracking-wide text-parsel-inflow",
              )}
            >
              {row.original.is_duplicate && row.original.force_duplicate
                ? "Forced"
                : "Ready"}
            </span>
          );
        }
        return <RowIssuesHint issues={row.original.issues} label={rowLabel("Fix issues", row.original)} />;
      },
    },
    ...(onRemoveRow
      ? [
          {
            id: "actions",
            enableSorting: false,
            enableHiding: false,
            meta: { width: ACTIONS_WIDTH, sticky: { side: "right" } },
            header: () => <span className="sr-only">Remove</span>,
            cell: ({ row }) =>
              row.original.imported ? (
                <span className={staticCellClass} />
              ) : (
                <span className={staticCellClass}>
                  <button
                    type="button"
                    onClick={() => onRemoveRow(row.original.source_row)}
                    className="flex size-6 items-center justify-center rounded-none text-parsel-muted transition hover:bg-parsel-soft hover:text-parsel-outflow"
                    aria-label={`Remove row ${row.original.source_row}`}
                    title="Remove row"
                  >
                    <X className="size-3.5" aria-hidden />
                  </button>
                </span>
              ),
          } as ColumnDef<EditableImportRow>,
        ]
      : []),
  ];
}
