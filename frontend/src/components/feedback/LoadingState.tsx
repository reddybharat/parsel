import { LatticeLoader } from "@/components/ui/lattice-loader";
import { cn } from "@/lib/utils";

export function LoadingState({ label, className }: { label: string; className?: string }) {
  return (
    <div
      className={cn(
        "flex items-center gap-3 rounded-none border border-parsel-border bg-parsel-soft p-6 text-sm text-parsel-muted",
        className,
      )}
      role="status"
    >
      <LatticeLoader className="text-parsel-primary" />
      <span>{label}</span>
    </div>
  );
}
