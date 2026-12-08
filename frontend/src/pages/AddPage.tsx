import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { Download, Plus, Upload } from "lucide-react";
import { Link } from "react-router-dom";

import { EmptyState } from "../components/feedback/EmptyState";
import { LoadingState } from "../components/feedback/LoadingState";
import { StatusAlert, type FeedbackMessage } from "../components/feedback/StatusAlert";
import { AddBankDrawer } from "@/components/settings/AddBankDrawer";
import { ImportReviewTable } from "../components/transactions/ImportReviewTable";
import { Button } from "@/components/ui/button";
import { CountUp } from "@/components/ui/count-up";
import { LatticeLoader } from "@/components/ui/lattice-loader";
import { bankInitials, bankLogoSrc } from "@/lib/bankLogos";
import { formatInrAmount } from "@/lib/format";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { invalidateDashboardOverview } from "@/lib/dashboardQuery";
import {
  collectApprovedNewCategories,
  createManualRow,
  isRowSelectable,
  recomputeRow,
  toEditableRow,
  toReviewedPayload,
  type EditableImportRow,
} from "@/lib/importReview";
import {
  invalidateTrackerConfig,
  trackerConfigQueryOptions,
} from "@/lib/trackerConfigQuery";
import {
  downloadImportTemplate,
  importReviewedTransactions,
  previewImportTransactions,
} from "../api/tracker";

const fieldLabelClass = "text-xs font-semibold uppercase tracking-wide text-parsel-secondary";

type BulkStep = "idle" | "reading" | "preview" | "importing" | "done";

type ImportSummary = {
  inserted: number;
  bank: string;
  note: string;
  /** Debit and credit totals of what was sent; left out when duplicates were skipped, since we can't tell which. */
  totals: { outflow: number; inflow: number } | null;
};

/** Banks whose statement also comes as Excel; the rest of the statement banks are PDF only. */
const EXCEL_STATEMENT_BANKS = new Set(["SBI"]);
const WHOLE_RUPEES = 0;
/** The done totals count up just after the check draws. */
const DONE_COUNT_DELAY_MS = 300;
const DONE_COUNT_STAGGER_MS = 80;

function statementHint(bank: string, statementBanks: string[]): string {
  if (!bank) return "Pick a bank first.";
  if (!statementBanks.includes(bank)) return "Use the CSV template for this bank.";
  return EXCEL_STATEMENT_BANKS.has(bank)
    ? `${bank} Excel or PDF statement, or the CSV template.`
    : `${bank} PDF statement, or the CSV template.`;
}

function BankLogo({ bank }: { bank: string }) {
  const src = bankLogoSrc(bank);
  return src ? (
    <img src={src} alt="" className="size-6 shrink-0" />
  ) : (
    <span className="grid size-6 shrink-0 place-items-center bg-parsel-avatar-bg text-[10px] font-semibold text-parsel-secondary">
      {bankInitials(bank)}
    </span>
  );
}

/** Once per import, so it can afford a small moment: the check draws in and the totals count up. */
function ImportDone({
  summary,
  showLedgerLink,
  onAgain,
}: {
  summary: ImportSummary;
  showLedgerLink: boolean;
  onAgain: () => void;
}) {
  const formatOut = (amount: number): string => `−${formatInrAmount(amount, WHOLE_RUPEES)}`;
  const formatIn = (amount: number): string => `+${formatInrAmount(amount, WHOLE_RUPEES)}`;
  return (
    <div role="status" className="grid shrink-0 place-items-center gap-3.5 px-6 py-10 text-center">
      <div className="flex items-center gap-2.5">
        <span className="done-ring grid place-items-center" aria-hidden="true">
          <svg viewBox="0 0 28 28" className="size-6 fill-none stroke-parsel-primary" strokeWidth={2.5}>
            <path className="done-check" d="M6 14.5l5 5L22 8.5" />
          </svg>
        </span>
        <h2 className="text-lg font-semibold">
          {summary.inserted} transaction{summary.inserted === 1 ? "" : "s"} imported
        </h2>
      </div>
      <p className="text-[13px] text-parsel-muted">
        Tagged {summary.bank}. They're in your ledger now.{summary.note}
      </p>
      {summary.totals ? (
        <div className="flex gap-5 text-sm font-semibold tabular-nums">
          {summary.totals.outflow > 0 ? (
            <span className="text-parsel-outflow">
              <CountUp value={summary.totals.outflow} format={formatOut} delay={DONE_COUNT_DELAY_MS} />
            </span>
          ) : null}
          {summary.totals.inflow > 0 ? (
            <span className="text-parsel-inflow">
              <CountUp
                value={summary.totals.inflow}
                format={formatIn}
                delay={DONE_COUNT_DELAY_MS + DONE_COUNT_STAGGER_MS}
              />
            </span>
          ) : null}
        </div>
      ) : null}
      <div className="mt-1.5 flex gap-2">
        {showLedgerLink ? (
          <Button asChild>
            <Link to="/ledger/search">
              View in Ledger <span aria-hidden="true" className="arrow">→</span>
            </Link>
          </Button>
        ) : null}
        <Button type="button" variant="outline" onClick={onAgain}>
          Import another
        </Button>
      </div>
    </div>
  );
}

// shortcut: matches the BankStatementPasswordError messages; switch to an error code if the preview API grows one.
const LOCKED_FILE_ERROR = /password/i;
/** File types that can be password-locked; the rest of `accept=".csv,.xlsx,.pdf"` never are. */
const LOCKABLE_FILE = /\.(pdf|xlsx)$/i;

/**
 * `onImported` fires after rows are saved and `onReviewRowsChange` reports the review rows, so a
 * host (the setup flow) can move on or warn about rows left behind. `variant="setup"` leads with
 * the file upload, drops this page's own heading and folds manual entry away.
 */
export function AddPage({
  onImported,
  onReviewRowsChange,
  variant = "page",
}: {
  onImported?: () => void;
  onReviewRowsChange?: (rows: EditableImportRow[]) => void;
  variant?: "page" | "setup";
} = {}) {
  const setup = variant === "setup";
  const {
    data: trackerConfig,
    isPending: loadingConfig,
    isError: configError,
    error: configErr,
  } = useQuery(trackerConfigQueryOptions());
  const categories = trackerConfig?.categories ?? [];
  const paymentMethods = trackerConfig?.payment_methods ?? [];
  const banks = trackerConfig?.banks ?? [];
  const [bulkFeedback, setBulkFeedback] = useState<FeedbackMessage | null>(null);
  const [bulkStep, setBulkStep] = useState<BulkStep>("idle");
  const [reviewRows, setReviewRows] = useState<EditableImportRow[]>([]);
  const [fileName, setFileName] = useState<string | null>(null);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [pickedBank, setImportBank] = useState("");
  const [addBankOpen, setAddBankOpen] = useState(false);
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const importBank = pickedBank || (banks.length === 1 ? banks[0] : "");
  const [filePassword, setFilePassword] = useState("");
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Lets the stable row callbacks below read the latest rows without re-creating themselves.
  const reviewRowsRef = useRef(reviewRows);
  reviewRowsRef.current = reviewRows;

  const resetBulkPreview = useCallback(() => {
    setBulkStep("idle");
    setSummary(null);
    setReviewRows([]);
    setFileName(null);
    setPendingFile(null);
    // Allow re-selecting the same file after a reset.
    if (fileInputRef.current) fileInputRef.current.value = "";
  }, []);

  function onFileSelected(next: File | null) {
    setBulkFeedback(null);
    if (!next) {
      setPendingFile(null);
      setFileName(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }
    if (!importBank) {
      setBulkFeedback({
        variant: "error",
        title: "Bank required",
        description: "Select a bank before uploading a file.",
      });
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }
    setPendingFile(next);
    setFileName(next.name);
    setFilePassword("");
  }

  function onStartFileImport() {
    if (!pendingFile) {
      setBulkFeedback({
        variant: "error",
        title: "No file selected",
        description: "Choose a CSV or Excel file first.",
      });
      return;
    }
    if (!importBank) {
      setBulkFeedback({
        variant: "error",
        title: "Bank required",
        description: "Select a bank before importing.",
      });
      return;
    }
    void onPreviewImport(pendingFile);
  }

  function onAddManualRow() {
    setBulkFeedback(null);
    if (!importBank) {
      setBulkFeedback({
        variant: "error",
        title: "Bank required",
        description: "Select a bank before adding transactions.",
      });
      return;
    }
    setReviewRows((current) => {
      // Continue the numbering already on screen so typed rows read 1, 2, 3… on their own,
      // and pick up after the last CSV line when mixed with an uploaded file.
      const nextRow = current.reduce((max, row) => Math.max(max, row.source_row), 0) + 1;
      return [
        ...current,
        recomputeRow(createManualRow(nextRow, { bank: importBank }), categories, banks),
      ];
    });
    setBulkStep((step) => (step === "importing" ? step : "preview"));
    setSummary(null);
  }

  const onRemoveRow = useCallback(
    (sourceRow: number) => {
      const next = reviewRowsRef.current.filter((row) => row.source_row !== sourceRow);
      setReviewRows(next);
      if (next.length === 0) resetBulkPreview();
    },
    [resetBulkPreview],
  );

  async function onDownloadTemplate() {
    try {
      const blob = await downloadImportTemplate();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "transactions_import_template.csv";
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setBulkFeedback({
        variant: "error",
        title: "Download failed",
        description: err instanceof Error ? err.message : "Template download failed.",
      });
    }
  }

  async function onPreviewImport(selectedFile: File) {
    setBulkFeedback(null);
    setBulkStep("reading");
    try {
      const result = await previewImportTransactions(selectedFile, {
        bank: importBank,
        password: filePassword,
      });
      if (result.file_errors.length) {
        setReviewRows([]);
        // Synchronous so the password box is enabled before it takes focus.
        flushSync(() => setBulkStep("idle"));
        if (result.file_errors.some((message) => LOCKED_FILE_ERROR.test(message))) {
          document.getElementById("file-password")?.focus();
        }
        setBulkFeedback({
          variant: "error",
          title: "Could not read file",
          description: result.file_errors.join("\n"),
        });
        // Keep the file name visible; clear the input so the same file can be re-chosen after password.
        if (fileInputRef.current) fileInputRef.current.value = "";
        return;
      }
      const editable = result.rows
        .map(toEditableRow)
        .map((row) => recomputeRow(row, categories, banks));
      setReviewRows(editable);
      setBulkStep("preview");
      if (editable.length === 0) {
        setBulkFeedback({
          variant: "error",
          title: "Nothing to import",
          description: "The file has no data rows.",
        });
      }
    } catch (err) {
      resetBulkPreview();
      setBulkFeedback({
        variant: "error",
        title: "Could not read file",
        description: err instanceof Error ? err.message : "File preview failed.",
      });
    }
  }

  async function onConfirmImport(selected: EditableImportRow[]) {
    setBulkFeedback(null);
    setBulkStep("importing");
    try {
      const payloads = selected
        .map((row) => toReviewedPayload(row, banks))
        .filter((row) => row !== null);
      if (payloads.length === 0) {
        throw new Error("No valid rows selected for import.");
      }
      const approved = collectApprovedNewCategories(selected);
      const result = await importReviewedTransactions({
        rows: payloads,
        approved_new_categories: approved,
      });
      if (result.errors.length) {
        setBulkStep("preview");
        setBulkFeedback({
          variant: "error",
          title: "Import failed",
          description: result.errors.join("\n"),
        });
        return;
      }
      void invalidateDashboardOverview();
      if (result.created_categories.length) {
        void invalidateTrackerConfig();
      }
      setBulkStep("done");
      onImported?.();
      const createdNote = result.created_categories.length
        ? ` Created ${result.created_categories.length} categor${result.created_categories.length === 1 ? "y" : "ies"}.`
        : "";
      const skippedNote = result.skipped_duplicates
        ? ` Skipped ${result.skipped_duplicates} duplicate${result.skipped_duplicates === 1 ? "" : "s"}.`
        : "";
      const importedRows = new Set(selected.map((row) => row.source_row));
      setReviewRows((current) =>
        current.map((row) =>
          importedRows.has(row.source_row) ? { ...row, imported: true } : row,
        ),
      );
      setSummary({
        inserted: result.inserted,
        bank: importBank,
        note: `${skippedNote}${createdNote}`,
        totals: result.skipped_duplicates
          ? null
          : payloads.reduce(
              (sum, row) =>
                row.is_debit
                  ? { ...sum, outflow: sum.outflow + row.amount }
                  : { ...sum, inflow: sum.inflow + row.amount },
              { outflow: 0, inflow: 0 },
            ),
      });
    } catch (err) {
      setBulkStep("preview");
      setBulkFeedback({
        variant: "error",
        title: "Import failed",
        description: err instanceof Error ? err.message : "CSV import failed.",
      });
    }
  }

  const busyBulk = bulkStep === "reading" || bulkStep === "importing";
  const readyCount = reviewRows.filter(isRowSelectable).length;
  const reviewActive = bulkStep !== "idle" && bulkStep !== "reading" && reviewRows.length > 0;
  // After an import the table stays only while rows are left to deal with.
  const rowsLeft = reviewRows.some((row) => !row.imported);
  const statementBanks = trackerConfig?.bank_catalog ?? [];

  useEffect(() => {
    if (reviewRows.length === 0) return;
    setReviewRows((current) => current.map((row) => recomputeRow(row, categories, banks)));
  }, [banks, categories]);

  useEffect(() => {
    onReviewRowsChange?.(reviewRows);
  }, [onReviewRowsChange, reviewRows]);

  const manualEntry = (
    <Field>
      <FieldLabel className={fieldLabelClass}>Type manually</FieldLabel>
      <FieldDescription>
        Opens a blank row in the review table. Add as many as you need.
      </FieldDescription>
      <div>
        <Button
          type="button"
          variant="outline"
          className="w-fit gap-1.5 max-sm:h-11"
          onClick={onAddManualRow}
          disabled={busyBulk || !importBank}
          tabIndex={importBank ? undefined : -1}
        >
          <Plus className="size-4" aria-hidden />
          Add blank row
        </Button>
      </div>
    </Field>
  );

  return (
    <div
      className={cn(
        "flex min-h-0 flex-col gap-1.5",
        // During review the table body owns the only scrollbar; otherwise the page scrolls.
        // In setup the setup page is the scroller, and on phones the table just grows with it.
        setup
          ? reviewActive && "sm:h-full sm:overflow-hidden"
          : cn("h-full", reviewActive ? "overflow-hidden" : "overflow-y-auto"),
      )}
    >
      {configError ? (
        <StatusAlert
          variant="error"
          title="Failed to load configuration"
          description={configErr instanceof Error ? configErr.message : "Failed to load tracker config."}
        />
      ) : null}

      {loadingConfig ? <LoadingState label="Loading categories & payment methods…" /> : null}

      {!loadingConfig && categories.length === 0 ? (
        <EmptyState title="No categories available" detail="Configure tracker categories before importing transactions." />
      ) : null}

      {!loadingConfig && categories.length > 0 ? (
        <div
          className={cn(
            "w-full rounded-none border border-parsel-border bg-parsel-surface shadow-none",
            reviewActive && "flex min-h-0 flex-1 flex-col",
          )}
        >
          {setup ? null : (
            <div className="border-b border-parsel-border px-6 py-4">
              <h1 className="text-sm font-semibold uppercase tracking-wide text-parsel-neutral">
                Add transactions
              </h1>
              <p className="mt-1 text-xs text-parsel-muted">
                {reviewActive
                  ? "Nothing is saved until you import. Fill categories, fix red fields, then import selected rows."
                  : "Choose a bank, then type rows or upload a file — you always review before saving."}
              </p>
            </div>
          )}
          <section className={cn("p-6 md:p-8", reviewActive && "flex min-h-0 flex-1 flex-col")}>
            <FieldGroup className={cn(reviewActive && "min-h-0 flex-1 gap-4")}>
              {reviewActive ? null : (
                <>
                  <Field>
                    <FieldLabel id="import-bank-label" className={fieldLabelClass}>
                      1 · Bank
                    </FieldLabel>
                    <FieldDescription>
                      Required. Tags every row you add or upload.
                    </FieldDescription>
                    {/* Native radios under the tiles keep arrow-key navigation and form semantics. */}
                    <div
                      role="radiogroup"
                      aria-labelledby="import-bank-label"
                      className="grid max-w-[760px] grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-1.5"
                    >
                      {banks.map((bank) => {
                        const checked = importBank === bank;
                        return (
                          <label
                            key={bank}
                            className={cn(
                              "press relative flex h-[52px] cursor-pointer items-center gap-2.5 border bg-parsel-surface px-3 text-[13px] font-medium",
                              "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
                              checked
                                ? "border-parsel-primary shadow-[inset_0_0_0_1px_var(--parsel-primary)]"
                                : "border-parsel-border hover:border-parsel-text",
                              busyBulk && "pointer-events-none opacity-60",
                            )}
                          >
                            <input
                              type="radio"
                              name="import-bank"
                              value={bank}
                              checked={checked}
                              disabled={busyBulk}
                              onChange={() => {
                                setImportBank(bank);
                                setBulkFeedback(null);
                              }}
                              className="sr-only"
                            />
                            <BankLogo bank={bank} />
                            <span className="min-w-0 truncate">{bank}</span>
                            <span
                              aria-hidden="true"
                              className={cn(
                                "absolute -right-px -top-px grid size-[18px] place-items-center bg-parsel-primary text-primary-foreground transition-[opacity,transform] duration-[150ms,220ms] ease-[var(--ease-spring)] motion-reduce:transition-opacity",
                                checked ? "scale-100 opacity-100" : "scale-[0.6] opacity-0",
                              )}
                            >
                              <svg viewBox="0 0 12 12" className="size-2.5" fill="none" stroke="currentColor" strokeWidth={3}>
                                <path d="M2 6.5l2.5 2.5L10 3.5" />
                              </svg>
                            </span>
                          </label>
                        );
                      })}
                      <button
                        type="button"
                        onClick={() => setAddBankOpen(true)}
                        disabled={busyBulk}
                        className="press flex h-[52px] items-center justify-center border border-dashed border-parsel-border text-[13px] font-medium text-parsel-muted hover:border-parsel-primary hover:text-parsel-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-60"
                      >
                        + Add bank
                      </button>
                    </div>
                    <AddBankDrawer
                      open={addBankOpen}
                      onOpenChange={setAddBankOpen}
                      onAdded={(created) => setImportBank(created.bank)}
                    />
                  </Field>

                  <div className="flex flex-col gap-5 border border-parsel-border p-4">
                    <div className="min-w-0">
                      <p className={fieldLabelClass}>2 · Add rows</p>
                      <p className="mt-1 text-xs text-parsel-muted">
                        {!importBank
                          ? "Select a bank above to continue."
                          : setup
                            ? "Upload a statement, then check each row before saving."
                            : "Pick one path — type manually, or upload a file."}
                      </p>
                    </div>

                    {setup ? null : (
                      // Both paths wake up once a bank is picked.
                      <div className={cn("flex flex-col gap-5 transition-opacity duration-150", !importBank && "opacity-45")}>
                        {manualEntry}
                        <div className="flex items-center gap-3 text-[11px] font-semibold uppercase tracking-wide text-parsel-muted">
                          <span className="h-px flex-1 bg-parsel-border" />
                          or upload a file
                          <span className="h-px flex-1 bg-parsel-border" />
                        </div>
                      </div>
                    )}

                    <Field>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <FieldLabel htmlFor="bulk-csv" className={fieldLabelClass}>
                          CSV, Excel, or PDF
                        </FieldLabel>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-7 gap-1.5 px-2 text-xs font-semibold uppercase tracking-wide text-parsel-primary hover:bg-parsel-soft"
                          onClick={() => void onDownloadTemplate()}
                          disabled={busyBulk}
                        >
                          <Download className="size-3.5" aria-hidden />
                          Download CSV Template
                        </Button>
                      </div>

                      {setup && !LOCKABLE_FILE.test(fileName ?? "") ? null : (
                      <div className="mb-3 max-w-xs">
                        <label
                          htmlFor="file-password"
                          className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-parsel-muted"
                        >
                          File password (if locked)
                        </label>
                        <Input
                          id="file-password"
                          type="password"
                          autoComplete="off"
                          value={filePassword}
                          onChange={(e) => setFilePassword(e.target.value)}
                          disabled={busyBulk || !importBank}
                          placeholder="Optional"
                        />
                      </div>
                      )}

                      <input
                        id="bulk-csv"
                        ref={fileInputRef}
                        className="peer sr-only"
                        type="file"
                        accept=".csv,.xlsx,.pdf"
                        disabled={busyBulk || !importBank}
                        onChange={(e) => onFileSelected(e.target.files?.[0] || null)}
                      />
                      <label
                        htmlFor="bulk-csv"
                        data-over={dragActive}
                        onDragOver={(e) => {
                          e.preventDefault();
                          if (!busyBulk && importBank) setDragActive(true);
                        }}
                        onDragLeave={() => setDragActive(false)}
                        onDrop={(e) => {
                          e.preventDefault();
                          setDragActive(false);
                          if (busyBulk || !importBank) return;
                          onFileSelected(e.dataTransfer.files?.[0] || null);
                        }}
                        className={cn(
                          // While a file is dragged over it, the border turns solid cyan and the icon lifts.
                          "group grid place-items-center gap-2.5 border border-dashed border-parsel-border px-6 py-9 text-center transition-[border-color,background-color,opacity] duration-150",
                          "peer-focus-visible:ring-2 peer-focus-visible:ring-parsel-primary peer-focus-visible:ring-offset-2",
                          busyBulk || !importBank
                            ? "cursor-not-allowed opacity-45"
                            : "cursor-pointer hover:border-parsel-primary",
                          dragActive && "border-solid border-parsel-primary bg-chart-1/[0.07]",
                        )}
                      >
                        <svg
                          viewBox="0 0 32 32"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth={1.6}
                          aria-hidden="true"
                          className="size-[34px] text-parsel-muted transition-[transform,color] duration-[220ms] ease-[var(--ease-out)] group-data-[over=true]:-translate-y-[3px] group-data-[over=true]:text-parsel-primary"
                        >
                          <path d="M8 3h11l6 6v20H8z" />
                          <path d="M19 3v6h6M16 24V14M12 18l4-4 4 4" />
                        </svg>
                        <b className="max-w-full truncate text-sm font-semibold">{fileName ?? "Drop a statement here"}</b>
                        <span className="text-xs text-parsel-muted">{statementHint(importBank, statementBanks)}</span>
                        <span className="inline-flex h-8 items-center gap-1.5 border border-parsel-border bg-parsel-surface px-3 text-xs font-medium">
                          <Upload className="size-3.5" aria-hidden />
                          {fileName ? "Choose another file" : "Choose file"}
                        </span>
                      </label>
                      <div className="mt-3 flex flex-wrap items-center gap-3">
                        <Button
                          type="button"
                          variant="outline"
                          className="w-fit gap-1.5"
                          onClick={onStartFileImport}
                          disabled={busyBulk || !importBank || !pendingFile}
                          aria-describedby={pendingFile ? undefined : "import-file-hint"}
                        >
                          <Upload className="size-4" aria-hidden />
                          Import
                        </Button>
                        {pendingFile ? null : (
                          <span id="import-file-hint" className="text-xs text-parsel-muted">
                            Choose a file first.
                          </span>
                        )}
                      </div>
                    </Field>

                    {setup ? (
                      <details className="border-t border-parsel-border pt-3">
                        <summary className="cursor-pointer py-2 text-xs font-semibold uppercase tracking-wide text-parsel-muted hover:text-parsel-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-sm:py-3">
                          Or type rows by hand
                        </summary>
                        <div className="pt-3">{manualEntry}</div>
                      </details>
                    ) : null}
                  </div>
                </>
              )}

              {bulkStep === "reading" ? (
                <div className="fade-up flex max-w-[760px] shrink-0 items-center gap-2.5 border border-parsel-border bg-parsel-canvas px-3 py-2.5 text-[13px]">
                  <BankLogo bank={importBank} />
                  <span className="min-w-0 flex-1 truncate">{fileName ?? "file"}</span>
                  <LatticeLoader className="text-parsel-primary" />
                  <span role="status" className="text-xs text-parsel-muted">
                    Reading…
                  </span>
                </div>
              ) : null}

              {reviewActive && summary && !rowsLeft ? (
                <ImportDone summary={summary} showLedgerLink={!setup} onAgain={resetBulkPreview} />
              ) : null}

              {reviewActive && (rowsLeft || !summary) ? (
                <div className="fade-up flex min-h-0 flex-1 flex-col gap-3 border border-parsel-border p-4">
                  {summary ? (
                    <ImportDone summary={summary} showLedgerLink={!setup} onAgain={resetBulkPreview} />
                  ) : null}
                  <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-parsel-neutral">
                        Review · {importBank || "Bank"}
                        {fileName ? (
                          <span className="ml-2 font-normal text-parsel-muted">{fileName}</span>
                        ) : null}
                      </p>
                      <p className="mt-1 text-xs text-parsel-muted">
                        {readyCount === 0
                          ? "Set a category on each row (required). Red fields need a fix before you can import."
                          : `${readyCount} row${readyCount === 1 ? "" : "s"} ready. Select what to keep, then import.`}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        className="gap-1.5"
                        onClick={onAddManualRow}
                        disabled={busyBulk}
                      >
                        <Plus className="size-4" aria-hidden />
                        Add row
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={resetBulkPreview}
                        disabled={busyBulk}
                      >
                        Start over
                      </Button>
                    </div>
                  </div>

                  <ImportReviewTable
                    rows={reviewRows}
                    categories={categories}
                    banks={banks}
                    paymentMethods={paymentMethods}
                    onRowsChange={setReviewRows}
                    onImport={(selected) => void onConfirmImport(selected)}
                    onRemoveRow={onRemoveRow}
                    importing={bulkStep === "importing"}
                  />
                </div>
              ) : null}

              {bulkFeedback ? <StatusAlert {...bulkFeedback} onDismiss={() => setBulkFeedback(null)} /> : null}
            </FieldGroup>
          </section>
        </div>
      ) : null}
    </div>
  );
}
