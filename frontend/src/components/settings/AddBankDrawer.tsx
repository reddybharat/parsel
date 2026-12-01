import { useEffect, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";

import { createBank } from "@/api/tracker";
import { BankPicker, OTHER_BANK } from "@/components/settings/BankPicker";
import { Button } from "@/components/ui/button";
import {
  Drawer,
  DrawerContent,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { OPENING_BALANCE_REQUIRED, banksQueryOptions, setProfileBanks } from "@/lib/banksQuery";
import { currentMonthValue, invalidateDashboardOverview } from "@/lib/dashboardQuery";
import { trackerConfigQueryOptions } from "@/lib/trackerConfigQuery";
import type { ProfileBank } from "@/lib/types";

type AddForm = { bank: string; other_name: string; opening_balance: string; opening_month: string };

/** Add-bank drawer shared by Settings and the import screen; `onAdded` receives the saved bank. */
export function AddBankDrawer({
  open,
  onOpenChange,
  onAdded,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAdded?: (bank: ProfileBank) => void;
}): JSX.Element {
  const { data: banks = [] } = useQuery(banksQueryOptions());
  const { data: trackerConfig } = useQuery(trackerConfigQueryOptions());
  const addedNames = new Set(banks.map((b) => b.bank));
  const available = (trackerConfig?.bank_catalog ?? []).filter((name) => !addedNames.has(name));

  const [form, setForm] = useState<AddForm>({
    bank: "",
    other_name: "",
    opening_balance: "",
    opening_month: currentMonthValue(),
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setForm({
      bank: available[0] ?? OTHER_BANK,
      other_name: "",
      opening_balance: "",
      opening_month: currentMonthValue(),
    });
    setError(null);
    // Reset only when the drawer opens; `available` shifts after a save.
  }, [open]);

  function handleOpenChange(next: boolean) {
    if (busy) return;
    onOpenChange(next);
  }

  async function handleSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
    const balance = Number(form.opening_balance);
    const bankName =
      form.bank === OTHER_BANK ? form.other_name.trim().replace(/\s+/g, " ") : form.bank;
    if (!bankName) {
      setError(form.bank === OTHER_BANK ? "Enter the bank name." : "Please select a bank.");
      return;
    }
    if (!form.opening_balance.trim()) {
      setError(OPENING_BALANCE_REQUIRED);
      return;
    }
    if (!Number.isFinite(balance) || balance < 0) {
      setError("Opening balance must be zero or more.");
      return;
    }
    if (!form.opening_month) {
      setError("Please choose an opening month.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const created = await createBank({
        bank: bankName,
        opening_balance: balance,
        opening_month: form.opening_month,
      });
      setProfileBanks([...banks, created]);
      void invalidateDashboardOverview();
      onOpenChange(false);
      onAdded?.(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add bank.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Drawer open={open} onOpenChange={handleOpenChange}>
      <DrawerContent className="sm:max-w-md" showCloseButton={!busy}>
        <DrawerHeader>
          <DrawerTitle className="text-xl font-semibold tracking-tight text-parsel-neutral">
            Add bank
          </DrawerTitle>
        </DrawerHeader>
        <form onSubmit={(e) => void handleSubmit(e)} noValidate className="flex min-h-0 flex-1 flex-col gap-4">
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto">
            <BankPicker
              id="add-bank-name"
              available={available}
              bank={form.bank}
              otherName={form.other_name}
              onChange={(patch) => setForm((prev) => ({ ...prev, ...patch }))}
              disabled={busy}
            />
            <Field>
              <FieldLabel htmlFor="add-bank-balance">Opening balance (₹)</FieldLabel>
              <Input
                id="add-bank-balance"
                type="number"
                min={0}
                step="0.01"
                inputMode="decimal"
                value={form.opening_balance}
                onChange={(e) => setForm((prev) => ({ ...prev, opening_balance: e.target.value }))}
                disabled={busy}
                autoFocus
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="add-bank-month">Opening month</FieldLabel>
              <Input
                id="add-bank-month"
                type="month"
                value={form.opening_month}
                onChange={(e) => setForm((prev) => ({ ...prev, opening_month: e.target.value }))}
                disabled={busy}
              />
              <FieldDescription>The balance as of the 1st of this month.</FieldDescription>
            </Field>
            {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          </div>
          <DrawerFooter className="shrink-0">
            <Button type="button" variant="ghost" disabled={busy} onClick={() => handleOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? "Adding…" : "Add bank"}
            </Button>
          </DrawerFooter>
        </form>
      </DrawerContent>
    </Drawer>
  );
}
