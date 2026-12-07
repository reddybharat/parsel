import { useMemo, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { Pencil, Plus } from "lucide-react";

import { createBank, fetchBankSetup } from "@/api/tracker";
import { BankPicker, OTHER_BANK } from "@/components/settings/BankPicker";
import { EditBankDrawer } from "@/components/settings/BanksManager";
import { SetupLayout } from "@/components/setup/SetupLayout";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { OPENING_BALANCE_REQUIRED, banksQueryOptions, setProfileBanks } from "@/lib/banksQuery";
import { currentMonthValue, formatMonthValueLabel } from "@/lib/dashboardQuery";
import { formatInrAmount } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { ProfileBank } from "@/lib/types";

type BankFormError = { field: "balance" | null; message: string };

export function BankSetupPage() {
  const navigate = useNavigate();
  const { data: setup } = useQuery({
    queryKey: ["banks", "setup"],
    queryFn: fetchBankSetup,
    staleTime: 60_000,
  });
  const { data: banks = [] } = useQuery(banksQueryOptions());

  const catalog = setup?.catalog ?? [];
  const suggested = setup?.suggested_banks ?? [];
  const addedNames = useMemo(() => new Set(banks.map((b) => b.bank)), [banks]);
  const available = catalog.filter((name) => !addedNames.has(name));

  const [form, setForm] = useState({
    bank: "",
    other_name: "",
    opening_balance: "",
    opening_month: currentMonthValue(),
  });
  const [error, setError] = useState<BankFormError | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<ProfileBank | null>(null);
  const [justAdded, setJustAdded] = useState<string | null>(null);

  // Keep the bank select pointed at a still-available option.
  const selectedBank =
    form.bank === OTHER_BANK || available.includes(form.bank) ? form.bank : available[0] ?? OTHER_BANK;
  const bankName =
    selectedBank === OTHER_BANK ? form.other_name.trim().replace(/\s+/g, " ") : selectedBank;

  async function handleAdd(): Promise<boolean> {
    const balance = Number(form.opening_balance);
    if (!bankName) {
      setError({ field: null, message: "Enter the bank name." });
      return false;
    }
    if (!form.opening_balance.trim() || !Number.isFinite(balance) || balance < 0) {
      setError({
        field: "balance",
        message: form.opening_balance.trim() ? "Opening balance must be zero or more." : OPENING_BALANCE_REQUIRED,
      });
      document.getElementById("setup-balance")?.focus();
      return false;
    }
    if (!form.opening_month) {
      setError({ field: null, message: "Please choose an opening month." });
      return false;
    }
    setBusy(true);
    setError(null);
    try {
      const created: ProfileBank = await createBank({
        bank: bankName,
        opening_balance: balance,
        opening_month: form.opening_month,
      });
      setProfileBanks([...banks, created]);
      setJustAdded(created.bank);
      setForm({ bank: "", other_name: "", opening_balance: "", opening_month: currentMonthValue() });
      return true;
    } catch (err) {
      setError({ field: null, message: err instanceof Error ? err.message : "Could not add bank." });
      return false;
    } finally {
      setBusy(false);
    }
  }

  function handleSubmit(event: FormEvent): void {
    event.preventDefault();
    void handleAdd();
  }

  const hasBank = banks.some((b) => b.is_active);
  const typed = form.opening_balance.trim() !== "";
  const canContinue = hasBank || typed;

  async function handleContinue(): Promise<void> {
    if (typed && !(await handleAdd())) return;
    navigate("/setup/import");
  }

  const balanceError = error?.field === "balance" ? error.message : null;
  const typedBalance = Number(form.opening_balance);

  return (
    <SetupLayout
      title="Add your banks"
      description="Your total bank balance starts from each bank's opening balance, plus your transactions. Add at least one bank."
      columnClassName="max-w-xl"
      hint={
        typed && bankName && Number.isFinite(typedBalance) && typedBalance >= 0
          ? `Continue adds ${bankName} · ${formatInrAmount(typedBalance)} and moves on.`
          : hasBank
            ? `${banks.length} bank${banks.length === 1 ? "" : "s"} added.`
            : "Add a bank to continue."
      }
      actions={
        <Button type="button" disabled={!canContinue || busy} onClick={() => void handleContinue()}>
          Continue
        </Button>
      }
    >
      {suggested.some((name) => !addedNames.has(name)) && (
        <div className="mt-6">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-parsel-secondary">
            Found in your transactions
          </p>
          <div className="flex flex-wrap gap-2">
            {suggested
              .filter((name) => !addedNames.has(name))
              .map((name) => (
                <button
                  key={name}
                  type="button"
                  className="press border border-parsel-border px-3 py-1 text-xs text-parsel-neutral [--press:0.96] hover:border-parsel-primary hover:text-parsel-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-sm:min-h-11"
                  onClick={() =>
                    setForm((prev) =>
                      catalog.includes(name)
                        ? { ...prev, bank: name }
                        : { ...prev, bank: OTHER_BANK, other_name: name },
                    )
                  }
                >
                  {name}
                </button>
              ))}
          </div>
        </div>
      )}

      {banks.length > 0 && (
        <ul className="mt-6 divide-y divide-parsel-border border border-parsel-border bg-parsel-surface">
          {banks.map((bank) => (
            // A just-added bank opens in place and flashes once.
            <li key={bank.bank} className={cn(bank.bank === justAdded && "open-in")}>
              <div className={cn("flex items-center justify-between gap-3 px-3.5 py-3", bank.bank === justAdded && "flash")}>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-parsel-neutral">{bank.bank}</p>
                <p className="text-xs text-parsel-muted">
                  {formatInrAmount(bank.opening_balance)} as of{" "}
                  {formatMonthValueLabel(bank.opening_month)}
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="shrink-0 max-sm:h-11"
                aria-label={`Edit ${bank.bank}`}
                onClick={() => setEditing(bank)}
              >
                <Pencil className="size-3.5" aria-hidden />
                Edit
              </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <form
        onSubmit={handleSubmit}
        noValidate
        aria-labelledby="setup-form-title"
        className={cn(
          "mt-6 grid gap-4 border p-5",
          hasBank ? "mt-4 border-parsel-border bg-parsel-surface" : "border-primary bg-primary/5",
        )}
      >
        <h2 id="setup-form-title" className="text-[15px] font-semibold">
          {hasBank ? (
            <>
              Add another bank <span className="text-xs font-normal text-parsel-muted">(optional)</span>
            </>
          ) : (
            "Add your first bank"
          )}
        </h2>
        <BankPicker
          id="setup-bank"
          available={available}
          bank={selectedBank}
          otherName={form.other_name}
          onChange={(patch) => setForm((prev) => ({ ...prev, ...patch }))}
          disabled={busy}
        />
        <div className="grid items-start gap-3 sm:grid-cols-2">
          <Field data-invalid={balanceError ? true : undefined}>
            <FieldLabel htmlFor="setup-balance">Opening balance (₹)</FieldLabel>
            <Input
              id="setup-balance"
              type="number"
              min={0}
              step="0.01"
              inputMode="decimal"
              value={form.opening_balance}
              onChange={(e) => {
                setForm((prev) => ({ ...prev, opening_balance: e.target.value }));
                if (balanceError) setError(null);
              }}
              disabled={busy}
              aria-invalid={balanceError ? true : undefined}
              aria-describedby={balanceError ? "setup-balance-hint setup-balance-error" : "setup-balance-hint"}
              className={cn(balanceError && "border-destructive")}
            />
            {balanceError ? (
              <FieldError id="setup-balance-error" className="text-xs">
                {balanceError}
              </FieldError>
            ) : null}
          </Field>
          {/* Under the balance on phones; one line under both fields on wider screens. */}
          <FieldDescription id="setup-balance-hint" className="text-xs sm:order-last sm:col-span-2">
            Use the balance on the 1st of the earliest month you'll import — it's near the top of that
            month's statement.
          </FieldDescription>
          <Field>
            <FieldLabel htmlFor="setup-month">Opening month</FieldLabel>
            <Input
              id="setup-month"
              type="month"
              value={form.opening_month}
              onChange={(e) => setForm((prev) => ({ ...prev, opening_month: e.target.value }))}
              disabled={busy}
              aria-describedby="setup-balance-hint"
            />
          </Field>
        </div>
        {error && !error.field ? (
          <p role="alert" className="text-sm text-destructive">
            {error.message}
          </p>
        ) : null}
        <Button type="submit" variant={hasBank ? "outline" : "default"} className="w-full max-sm:h-11" busy={busy}>
          {busy ? null : <Plus className="size-4" aria-hidden />}
          {busy ? "Adding…" : "Add bank"}
        </Button>
      </form>

      <EditBankDrawer bank={editing} onClose={() => setEditing(null)} />
    </SetupLayout>
  );
}
