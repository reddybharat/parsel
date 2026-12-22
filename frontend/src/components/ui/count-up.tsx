import { useEffect, useRef, useState } from "react";

const DEFAULT_DURATION_MS = 1100;

function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * React Bits CountUp: eases (expo-out) from the value on screen to `target`.
 * With `once`, only the first value counts up from 0; later changes snap, so refetches and filter changes don't replay it.
 */
export function useCountUp(
  target: number,
  { delay = 0, once = false, duration = DEFAULT_DURATION_MS }: { delay?: number; once?: boolean; duration?: number } = {},
): number {
  const [shown, setShown] = useState<number>(() => (prefersReducedMotion() ? target : 0));
  const shownRef = useRef(shown);
  const playedRef = useRef(false);

  useEffect(() => {
    if (prefersReducedMotion() || (once && playedRef.current)) {
      shownRef.current = target;
      setShown(target);
      return;
    }
    const from = shownRef.current;
    let frame = 0;
    // Marked inside the timer, not the effect body, so StrictMode's mount-unmount-mount still plays it once.
    const timer = window.setTimeout(() => {
      playedRef.current = true;
      const start = performance.now();
      const step = (now: number): void => {
        const t = Math.min(1, (now - start) / duration);
        const value = t === 1 ? target : from + (target - from) * (1 - 2 ** (-10 * t));
        shownRef.current = value;
        setShown(value);
        if (t < 1) frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
    }, delay);
    return () => {
      window.clearTimeout(timer);
      cancelAnimationFrame(frame);
    };
  }, [target, delay, once, duration]);

  return shown;
}

/** Text that counts to `value`. See useCountUp for `once`. */
export function CountUp({
  value,
  format,
  delay,
  duration,
  once = true,
}: {
  value: number;
  format: (value: number) => string;
  delay?: number;
  duration?: number;
  once?: boolean;
}): JSX.Element {
  return <>{format(useCountUp(value, { delay, once, duration }))}</>;
}
