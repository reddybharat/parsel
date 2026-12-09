import { bankInitials, bankLogoSrc } from "@/lib/bankLogos";
import { cn } from "@/lib/utils";

/** A bank's logo, or its initials in a tile when the catalog has none. */
export function BankLogo({ bank, className }: { bank: string; className?: string }): JSX.Element {
  const src = bankLogoSrc(bank);
  return src ? (
    <img src={src} alt="" className={cn("size-6 shrink-0", className)} />
  ) : (
    <span
      className={cn(
        "grid size-6 shrink-0 place-items-center bg-parsel-avatar-bg text-[10px] font-semibold text-parsel-secondary",
        className,
      )}
    >
      {bankInitials(bank)}
    </span>
  );
}
