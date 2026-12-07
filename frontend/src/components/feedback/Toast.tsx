import { useEffect, useRef } from "react";
import { Check } from "lucide-react";

const TOAST_MS = 2400;

export type ToastMessage = { text: string; id: number };

/** Ink toast at the bottom centre: confirms an action without pushing the page down. */
export function Toast({ toast, onDismiss }: { toast: ToastMessage | null; onDismiss: () => void }) {
  // Keeps the last text while the toast fades out.
  const lastTextRef = useRef("");
  if (toast) lastTextRef.current = toast.text;

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(onDismiss, TOAST_MS);
    return () => window.clearTimeout(timer);
  }, [toast, onDismiss]);

  return (
    <div
      role="status"
      aria-live="polite"
      className={`pointer-events-none fixed bottom-[72px] left-1/2 z-[90] flex -translate-x-1/2 items-center gap-2.5 bg-parsel-nav-active-bg px-3.5 py-2.5 text-[13px] text-parsel-nav-active-text transition-[opacity,transform] ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:translate-y-0 ${
        toast ? "translate-y-0 opacity-100 duration-300" : "translate-y-3 opacity-0 duration-200"
      }`}
    >
      {toast ? (
        <>
          <Check className="size-4 text-chart-1" strokeWidth={2} aria-hidden />
          {lastTextRef.current}
        </>
      ) : null}
    </div>
  );
}
