import { useEffect, useState } from "react"
import { CheckCircle2 } from "lucide-react"

import { LatticeLoader } from "@/components/ui/lattice-loader"
import { Marker, MarkerContent, MarkerIcon } from "@/components/ui/marker"

const LOADING_STEPS = [
  "Fetching overview…",
  "Loading spend trends…",
  "Loading category breakdown…",
  "Loading cash flow & activity…",
] as const

const STEP_INTERVAL_MS = 800

export function OverviewLoading() {
  const [stepIndex, setStepIndex] = useState(0)

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      setStepIndex((current) => Math.min(LOADING_STEPS.length - 1, current + 1))
    }, STEP_INTERVAL_MS)

    return () => window.clearInterval(intervalId)
  }, [])

  return (
    <div className="flex h-full min-h-0 flex-col items-center justify-center border border-parsel-border bg-parsel-surface p-6">
      <div className="flex w-full max-w-md flex-col gap-2 border border-parsel-border bg-parsel-soft/40 p-4">
        {LOADING_STEPS.map((label, index) => {
          if (index > stepIndex) return null

          const isActive = index === stepIndex

          return (
            <Marker
              key={label}
              className="fade-up"
              role={isActive ? "status" : undefined}
              aria-live={isActive ? "polite" : undefined}
            >
              <MarkerIcon className="w-4 justify-center">
                {isActive ? (
                  <LatticeLoader className="text-parsel-primary" />
                ) : (
                  <CheckCircle2 className="size-4 text-parsel-inflow" />
                )}
              </MarkerIcon>
              <MarkerContent className={isActive ? "text-parsel-text" : undefined}>{label}</MarkerContent>
            </Marker>
          )
        })}
      </div>
    </div>
  )
}
