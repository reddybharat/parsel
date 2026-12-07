import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";

import { LoadingState } from "@/components/feedback/LoadingState";
import { AddCategoryForm } from "@/components/settings/AddCategoryForm";
import { SetupLayout } from "@/components/setup/SetupLayout";
import { Button } from "@/components/ui/button";
import { trackerConfigQueryOptions } from "@/lib/trackerConfigQuery";

const sectionLabelClass = "text-xs font-semibold uppercase tracking-[0.06em]";

export function SetupCategoriesPage(): JSX.Element {
  const { data: trackerConfig, isPending, isError, error } = useQuery(trackerConfigQueryOptions());
  const categories = trackerConfig?.categories ?? [];
  const system = categories.filter((item) => item.is_system !== false);
  const custom = categories.filter((item) => item.is_system === false);

  return (
    <SetupLayout
      title="Your categories"
      description="Every transaction gets one category. These are included. Add your own for anything they don't cover."
      columnClassName="max-w-3xl"
      hint="You can add or rename categories later in Settings."
      actions={
        <Button asChild>
          <Link to="/setup/budgets">Continue</Link>
        </Button>
      }
    >
      {isError ? (
        <p role="alert" className="mt-6 text-sm text-destructive">
          {error instanceof Error ? error.message : "Could not load categories."}
        </p>
      ) : null}
      {isPending ? <LoadingState label="Loading categories…" className="mt-6" /> : null}

      {system.length > 0 ? (
        <section aria-labelledby="included-title" className="mt-6 grid gap-3 border border-parsel-border bg-parsel-surface p-5">
          <h2 id="included-title" className={sectionLabelClass}>
            Included for you · {system.length}
          </h2>
          <ul className="flex flex-wrap gap-1.5">
            {system.map((item) => (
              <li key={item.name} className="bg-parsel-soft px-2.5 py-1 text-[13px] text-parsel-neutral">
                {item.name}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {!isPending && !isError ? (
        <section aria-labelledby="custom-title" className="mt-4 grid gap-3.5 border border-parsel-border bg-parsel-surface p-5">
          <h2 id="custom-title" className={sectionLabelClass}>
            Your categories
          </h2>
          {custom.length > 0 ? (
            <ul className="flex flex-wrap gap-1.5">
              {custom.map((item) => (
                <li
                  key={item.name}
                  className="border border-parsel-neutral bg-parsel-surface px-2.5 py-1 text-[13px] font-semibold"
                >
                  {item.name}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-parsel-muted">None yet.</p>
          )}
          <AddCategoryForm categories={categories} />
        </section>
      ) : null}
    </SetupLayout>
  );
}
