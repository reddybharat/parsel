import { useMemo } from "react";
import { ChevronDown } from "lucide-react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { bankInitials, bankLogoSrc } from "@/lib/bankLogos";
import {
  currentMonthValue,
  formatMonthValueLabel,
} from "@/lib/dashboardQuery";
import { cn } from "@/lib/utils";

// A little taller below lg for touch. Fixed widths so the controls don't shift as values change.
const CONTROL_HEIGHT = "h-8 lg:h-7";
const CONTROL = `${CONTROL_HEIGHT} w-full min-w-0`;
const SELECT_TRIGGER = `${CONTROL} rounded-none border-parsel-border bg-parsel-surface px-2 py-0 text-xs shadow-none`;
// The page filters read as one sentence; each bold part opens its picker.
const INLINE_TRIGGER =
  "press inline-flex h-auto w-auto items-center gap-1 rounded-none border-0 border-b border-dashed border-parsel-muted bg-transparent p-0 pb-px text-[15px] font-semibold leading-tight text-parsel-neutral shadow-none hover:border-parsel-primary hover:text-parsel-primary focus:ring-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
// Radix Select can't use "" as an item value.
const ALL_CATEGORIES = "__all__";

export type SpendChartKind = "daily" | "monthly";

const CHART_OPTIONS: Array<{ value: SpendChartKind; label: string }> = [
  { value: "daily", label: "Daily" },
  { value: "monthly", label: "Monthly" },
];

type OverviewFiltersProps = {
  className?: string;
  month: string;
  onMonthChange: (month: string) => void;
  activeBanks: string[];
  selectedBanks: string[];
  onSelectedBanksChange: (banks: string[]) => void;
};

type OverviewChartControlsProps = {
  className?: string;
  chart: SpendChartKind;
  onChartChange: (chart: SpendChartKind) => void;
  categories: string[];
  selectedCategory: string | null;
  onSelectedCategoryChange: (category: string | null) => void;
};

/** Months of the current calendar year, from latest down to January. */
function monthOptions(latest: string): Array<{ value: string; label: string }> {
  const [yearRaw, monthRaw] = latest.split("-");
  const year = Number(yearRaw);
  const latestMonth = Number(monthRaw);
  const options: Array<{ value: string; label: string }> = [];
  for (let month = latestMonth; month >= 1; month -= 1) {
    const value = `${year}-${String(month).padStart(2, "0")}`;
    options.push({ value, label: formatMonthValueLabel(value) });
  }
  return options;
}

/** "Overview of [month] for [banks]": they filter the whole page, so they sit under the greeting. */
export function OverviewFilters({
  className,
  month,
  onMonthChange,
  activeBanks,
  selectedBanks,
  onSelectedBanksChange,
}: OverviewFiltersProps): JSX.Element {
  const latestMonth = currentMonthValue();
  const options = useMemo(() => monthOptions(latestMonth), [latestMonth]);
  const selectedSet = useMemo(() => new Set(selectedBanks), [selectedBanks]);
  const allSelected =
    activeBanks.length > 0 && activeBanks.every((bank) => selectedSet.has(bank));
  const bankLabel = allSelected
    ? "all banks"
    : selectedBanks.length === 1
      ? selectedBanks[0]
      : `${selectedBanks.length} banks`;

  function toggleBank(bank: string) {
    if (selectedSet.has(bank)) {
      if (selectedBanks.length <= 1) return;
      onSelectedBanksChange(selectedBanks.filter((item) => item !== bank));
      return;
    }
    const next = activeBanks.filter((item) => item === bank || selectedSet.has(item));
    onSelectedBanksChange(next);
  }

  return (
    <div className={cn("flex flex-wrap items-baseline gap-x-2 text-[15px] leading-tight text-parsel-muted", className)}>
      <span>Overview of</span>
      <Select value={month} onValueChange={onMonthChange}>
        <SelectTrigger aria-label="Focus month" className={INLINE_TRIGGER}>
          <SelectValue placeholder="Month" />
        </SelectTrigger>
        <SelectContent className="rounded-none" align="start">
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value} className="rounded-none text-xs">
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      {activeBanks.length > 0 ? (
        <>
          <span>for</span>
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label={`Banks: ${allSelected ? "all" : selectedBanks.join(", ")}`}
              className={INLINE_TRIGGER}
            >
              <span className="max-w-[14rem] truncate">{bankLabel}</span>
              <ChevronDown className="chev size-4 shrink-0 opacity-50" aria-hidden="true" />
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              className="min-w-[var(--radix-dropdown-menu-trigger-width)] rounded-none"
            >
              {activeBanks.map((bank) => (
                <DropdownMenuCheckboxItem
                  key={bank}
                  checked={selectedSet.has(bank)}
                  disabled={selectedSet.has(bank) && selectedBanks.length <= 1}
                  onCheckedChange={() => toggleBank(bank)}
                  onSelect={(event) => event.preventDefault()}
                  title={bank}
                  className="gap-2 rounded-none pl-2 pr-7 text-xs [&>span:first-child]:left-auto [&>span:first-child]:right-2"
                >
                  <BankAvatar bank={bank} className="size-5 shrink-0" />
                  <span className="min-w-0 truncate">{bank}</span>
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      ) : null}
    </div>
  );
}

/** Daily | Monthly and the category filter only change the chart, so they sit on its title line. */
export function OverviewChartControls({
  className,
  chart,
  onChartChange,
  categories,
  selectedCategory,
  onSelectedCategoryChange,
}: OverviewChartControlsProps): JSX.Element {
  return (
    <div className={cn("flex shrink-0 gap-1.5", className)}>
      <div role="group" aria-label="Spend chart" className={cn("relative flex w-[8.5rem] shrink-0 border border-parsel-border", CONTROL_HEIGHT)}>
        {/* BoardUI segmented control: one thumb slides under the chosen option. Both options are equal width. */}
        <span
          aria-hidden="true"
          className={cn(
            "absolute inset-y-0 left-0 w-1/2 bg-parsel-soft transition-transform duration-[220ms] ease-[cubic-bezier(0.77,0,0.175,1)] motion-reduce:transition-none",
            chart === "monthly" && "translate-x-full",
          )}
        />
        {CHART_OPTIONS.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={chart === option.value}
            onClick={() => onChartChange(option.value)}
            className={cn(
              "relative flex-1 text-xs font-medium transition-colors duration-[180ms] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              chart === option.value ? "text-parsel-neutral" : "text-parsel-muted hover:text-parsel-neutral",
            )}
          >
            {option.label}
          </button>
        ))}
      </div>

      {categories.length > 0 ? (
        <Select
          value={selectedCategory ?? ALL_CATEGORIES}
          onValueChange={(value) => onSelectedCategoryChange(value === ALL_CATEGORIES ? null : value)}
        >
          <SelectTrigger
            aria-label="Chart category"
            title={selectedCategory ?? "All categories"}
            className={cn(SELECT_TRIGGER, "w-40 min-w-0")}
          >
            <SelectValue placeholder="All categories" />
          </SelectTrigger>
          <SelectContent className="rounded-none" align="end">
            <SelectItem value={ALL_CATEGORIES} className="rounded-none text-xs">
              All categories
            </SelectItem>
            {categories.map((category) => (
              <SelectItem key={category} value={category} className="rounded-none text-xs">
                {category}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}
    </div>
  );
}

function BankAvatar({ bank, className }: { bank: string; className?: string }) {
  const src = bankLogoSrc(bank);
  return (
    <Avatar className={cn("rounded-full bg-parsel-surface ring-2 ring-parsel-surface", className)}>
      {src ? (
        <AvatarImage src={src} alt={bank} className="object-cover" />
      ) : null}
      <AvatarFallback className="rounded-full bg-parsel-avatar-bg text-[10px] font-semibold text-parsel-secondary">
        {bankInitials(bank)}
      </AvatarFallback>
    </Avatar>
  );
}
