import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";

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
        <NativeSelect
          id={id}
          value={bank}
          onChange={(e) => onChange({ bank: e.target.value })}
          disabled={disabled}
          aria-describedby={`${id}-hint`}
        >
          {available.map((name) => (
            <NativeSelectOption key={name} value={name}>
              {name}
            </NativeSelectOption>
          ))}
          <NativeSelectOption value={OTHER_BANK}>Other bank…</NativeSelectOption>
        </NativeSelect>
        <FieldDescription id={`${id}-hint`} className="text-xs">
          Statement import works for SBI, Kotak, Slice and HDFC. For other banks, add rows by hand or with
          the CSV template.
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
