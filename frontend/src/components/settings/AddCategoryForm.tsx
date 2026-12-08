import { useState, type FormEvent } from "react";
import { Plus } from "lucide-react";

import { createCategory } from "@/api/tracker";
import { Button } from "@/components/ui/button";
import { FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { setTrackerConfigCategories } from "@/lib/trackerConfigQuery";
import type { Category } from "@/lib/types";

/** Mirror the server limits in tracker/constants.py. */
const MAX_CUSTOM_CATEGORIES = 10;
const CATEGORY_NAME_MAX_LENGTH = 40;

export function AddCategoryForm({
  categories,
  onAdded,
}: {
  categories: Category[];
  onAdded?: (created: Category) => void;
}): JSX.Element {
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const customCount = categories.filter((item) => item.is_system === false).length;
  const full = customCount >= MAX_CUSTOM_CATEGORIES;

  async function handleSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
    const name = draft.trim().replace(/\s+/g, " ");
    if (!name) {
      setError("Enter a category name.");
      return;
    }
    // Client-only: POST /categories is idempotent by design (CategorySelect relies on that).
    const existing = categories.find((item) => item.name.toLocaleLowerCase() === name.toLocaleLowerCase());
    if (existing) {
      setError(`"${existing.name}" already exists.`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const created = await createCategory(name);
      const key = created.name.toLocaleLowerCase();
      setTrackerConfigCategories([
        ...categories.filter((item) => item.name.toLocaleLowerCase() !== key),
        created,
      ]);
      setDraft("");
      onAdded?.(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add category.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void handleSubmit(e)} noValidate className="grid gap-2">
      <div className="flex items-center justify-between gap-3">
        <FieldLabel htmlFor="new-category">New category</FieldLabel>
        <span className="text-xs tabular-nums text-parsel-muted">
          {customCount} / {MAX_CUSTOM_CATEGORIES} custom
        </span>
      </div>
      <div className="flex gap-2">
        <Input
          id="new-category"
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            setError(null);
          }}
          maxLength={CATEGORY_NAME_MAX_LENGTH}
          placeholder={full ? "Custom category limit reached" : "e.g. Pets"}
          autoComplete="off"
          disabled={busy || full}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "new-category-error" : undefined}
          className="min-w-0 flex-1 max-sm:h-11"
        />
        <Button type="submit" variant="outline" className="h-10 shrink-0 max-sm:h-11" disabled={full} busy={busy}>
          {busy ? null : <Plus aria-hidden />}
          {busy ? "Adding…" : "Add"}
        </Button>
      </div>
      {error ? (
        <FieldError id="new-category-error" className="text-xs">
          {error}
        </FieldError>
      ) : null}
    </form>
  );
}
