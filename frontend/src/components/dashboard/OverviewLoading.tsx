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
const BOX = "border border-parsel-border bg-parsel-surface"

export function OverviewLoading() {
  const [stepIndex, setStepIndex] = useState(0)

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      setStepIndex((current) => Math.min(LOADING_STEPS.length - 1, current + 1))
    }, STEP_INTERVAL_MS)

    return () => window.clearInterval(intervalId)
  }, [])

  // Empty boxes in the Overview's grid shape, so nothing jumps when the data arrives; the steps sit in the chart box.
  return (
    <div className="ov-grid grid h-full min-h-0 auto-rows-max grid-cols-1 content-start gap-1.5 overflow-y-auto" aria-busy="true">
      <div className="ov-greet h-14" />
      <div className="ov-lcol">
        <div className={`ov-hero ${BOX} ov-chart flex items-center justify-center p-6`}>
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
        <div className={`ov-recent-card ${BOX} ov-chart`} />
        <div className={`ov-budgets ${BOX} ov-chart`} />
      </div>
      <div className="ov-rcol">
        <div className={`ov-month ${BOX} ov-chart h-44`} />
        <div className={`ov-insights ${BOX} ov-chart h-36`} />
        <div className={`ov-invest ${BOX} ov-chart`} />
      </div>
    </div>
  )
}
