import { BankLogo } from "@/components/settings/BankLogo";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

/** Select value for a bank outside the catalog; the typed name is sent instead. */
export const OTHER_BANK = "__other__";
/** Matches BANK_NAME_MAX_LENGTH on the server. */
const BANK_NAME_MAX_LENGTH = 40;

/** Catalog bank select ending in "Other bank…", which reveals a free-text name field. */
export function BankPicker({
  id,
  available,
  bank,
  otherName,
  onChange,
  disabled,
  nameError,
}: {
  id: string;
  available: string[];
  bank: string;
  otherName: string;
  onChange: (patch: { bank?: string; other_name?: string }) => void;
  disabled: boolean;
  nameError?: string;
}): JSX.Element {
  return (
    <>
      <Field>
        <FieldLabel htmlFor={id}>Bank</FieldLabel>
        <Select value={bank} onValueChange={(value) => onChange({ bank: value })} disabled={disabled}>
          <SelectTrigger id={id} aria-describedby={`${id}-hint`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="rounded-none">
            {available.map((name) => (
              <SelectItem key={name} value={name} className="rounded-none">
                <span className="flex items-center gap-2">
                  <BankLogo bank={name} className="size-5" />
                  {name}
                </span>
              </SelectItem>
            ))}
            <SelectItem value={OTHER_BANK} className="rounded-none">
              Other bank…
            </SelectItem>
          </SelectContent>
        </Select>
        <FieldDescription id={`${id}-hint`} className="text-xs">
          Excel, CSV and PDF statements import from any bank.
        </FieldDescription>
      </Field>
      {bank === OTHER_BANK ? (
        <Field data-invalid={nameError ? true : undefined}>
          <FieldLabel htmlFor={`${id}-other`}>Bank name</FieldLabel>
          <Input
            id={`${id}-other`}
            value={otherName}
            onChange={(e) => onChange({ other_name: e.target.value })}
            maxLength={BANK_NAME_MAX_LENGTH}
            autoComplete="off"
            disabled={disabled}
            autoFocus
            aria-invalid={nameError ? true : undefined}
            aria-describedby={nameError ? `${id}-other-error` : undefined}
          />
          {nameError ? (
            <FieldError id={`${id}-other-error`} className="text-xs">
              {nameError}
            </FieldError>
          ) : null}
        </Field>
      ) : null}
    </>
  );
}
