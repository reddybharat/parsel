import type { Category } from "@/lib/types";

/** Normalize tracker config category payloads (objects or legacy strings). */
export function normalizeCategories(raw: unknown): Category[] {
  if (!Array.isArray(raw)) return [];
  const out: Category[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    let name = "";
    let isSystem = false;
    let monthlyLimit: number | null = null;
    let budgetable = true;
    let defaultBudgetShare: number | null = null;
    let onDashboard = false;
    if (typeof item === "string") {
      name = item.trim();
    } else if (item && typeof item === "object" && "name" in item) {
      const record = item as {
        name?: unknown;
        is_system?: unknown;
        monthly_limit?: unknown;
        budgetable?: unknown;
        default_budget_share?: unknown;
        on_dashboard?: unknown;
      };
      name = typeof record.name === "string" ? record.name.trim() : "";
      isSystem = Boolean(record.is_system);
      monthlyLimit = typeof record.monthly_limit === "number" ? record.monthly_limit : null;
      budgetable = record.budgetable !== false;
      defaultBudgetShare =
        typeof record.default_budget_share === "number" ? record.default_budget_share : null;
      onDashboard = record.on_dashboard === true;
    }
    if (!name) continue;
    const key = name.toLocaleLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      name,
      is_system: isSystem,
      monthly_limit: monthlyLimit,
      budgetable,
      default_budget_share: defaultBudgetShare,
      on_dashboard: onDashboard,
    });
  }
  return out;
}
