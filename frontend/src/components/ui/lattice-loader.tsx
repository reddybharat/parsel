import { cn } from "@/lib/utils"

// React Bits LatticeLoader, orbit pattern: ring order around a 3×3 grid, centre cell is a still hole.
const RING_ORDER = [0, 1, 2, 7, null, 3, 6, 5, 4] as const
const STEP_MS = 108

/** The one loader. Decorative: pair it with visible text or wrap it in a role="status" element. */
function LatticeLoader({ className }: { className?: string }) {
  return (
    <span className={cn("lattice", className)} aria-hidden="true">
      {RING_ORDER.map((step, index) =>
        step === null ? (
          <i key={index} className="hole" />
        ) : (
          <i key={index} style={{ animationDelay: `${step * STEP_MS}ms` }} />
        ),
      )}
    </span>
  )
}

export { LatticeLoader }
