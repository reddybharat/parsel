/**
 * THESIS: Separate marketing landing that proves Parsel's INR ledger + chat, then sends visitors to dedicated auth.
 * OWN-WORLD: Mono Signal × Precision Cyan — canvas/surface, hairline borders, JetBrains Mono, cyan CTAs only.
 * STORY: Visitor understands Overview / chat / statement import, then creates an account or signs in.
 * FIRST VIEWPORT: split hero: brand, headline, CTAs and a live-looking Overview preview.
 */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Link, Navigate } from "react-router-dom";

import { ParselMark } from "@/components/brand/ParselMark";
import { BankLogo } from "@/components/settings/BankLogo";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { CountUp } from "@/components/ui/count-up";
import { useAuth } from "@/lib/auth";
import { formatInrAmount } from "@/lib/format";
import { cn } from "@/lib/utils";

const WRAP = "mx-auto w-full max-w-content px-6 lg:px-10";
const SECTION_LABEL = "text-[11px] font-semibold uppercase tracking-wide text-parsel-secondary dark:text-parsel-muted";
const TILE = "relative min-w-0 border border-parsel-border bg-parsel-surface";
const TINY = "text-[10.5px] text-parsel-muted";
const HEADLINE = "Your bank statements, in one ledger.";
const NET_BALANCE = 214680;
const HERO_COUNT_DELAY_MS = 300;
const HERO_COUNT_DURATION_MS = 700;
const WHOLE_RUPEES = 0;
const formatWhole = (amount: number): string => formatInrAmount(amount, WHOLE_RUPEES);

function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** React Bits DotGrid, glow only: the dots stay put and a cyan glow eases after the pointer. */
function DotGrid({ hostRef }: { hostRef: React.RefObject<HTMLElement> }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const host = hostRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !host || !ctx) return;

    const GAP = 26;
    const RADIUS = 1.4;
    const REACH = 150;
    const FOLLOW = 0.2;
    const FADE = 0.12;
    const HOT_ALPHA = 0.95;
    const MAX_DPR = 2;
    let dots: Array<{ x: number; y: number }> = [];
    let width = 0;
    let height = 0;
    let running = false;
    let base = [0, 0, 0, 0.16];
    let hot = [0, 163, 196, 1];
    const target = { x: 0, y: 0, on: 0 };
    const glow = { x: 0, y: 0, on: 0 };

    const toRgba = (value: string): number[] => {
      const v = value.trim();
      if (v.startsWith("#")) {
        const n = parseInt(v.slice(1), 16);
        return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1];
      }
      const parts = (v.match(/[\d.]+/g) ?? []).map(Number);
      return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0, parts[3] ?? 1];
    };

    function draw(): void {
      if (!ctx) return;
      ctx.clearRect(0, 0, width, height);
      for (const dot of dots) {
        const distance = Math.hypot(dot.x - glow.x, dot.y - glow.y);
        const near = distance < REACH ? 1 - distance / REACH : 0;
        const heat = near * near * glow.on;
        const [r, g, b] = [0, 1, 2].map((i) => Math.round(base[i] + (hot[i] - base[i]) * heat));
        ctx.fillStyle = `rgba(${r},${g},${b},${base[3] + (HOT_ALPHA - base[3]) * heat})`;
        const size = RADIUS + heat * 1.1;
        ctx.fillRect(dot.x - size, dot.y - size, size * 2, size * 2);
      }
    }

    function readColors(): void {
      const styles = getComputedStyle(document.documentElement);
      base = toRgba(styles.getPropertyValue("--parsel-dot"));
      hot = toRgba(styles.getPropertyValue("--parsel-dot-hot"));
      draw();
    }

    function resize(): void {
      if (!canvas || !ctx) return;
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
      width = rect.width;
      height = rect.height;
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const cols = Math.floor(width / GAP);
      const rows = Math.floor(height / GAP);
      const offsetX = (width - (cols - 1) * GAP) / 2;
      const offsetY = (height - (rows - 1) * GAP) / 2;
      dots = [];
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) dots.push({ x: offsetX + x * GAP, y: offsetY + y * GAP });
      }
      draw();
    }

    function loop(): void {
      const instant = prefersReducedMotion();
      glow.x += (target.x - glow.x) * (instant ? 1 : FOLLOW);
      glow.y += (target.y - glow.y) * (instant ? 1 : FOLLOW);
      glow.on += (target.on - glow.on) * (instant ? 1 : FADE);
      draw();
      const settled =
        Math.abs(target.x - glow.x) + Math.abs(target.y - glow.y) < 0.3 && Math.abs(target.on - glow.on) < 0.01;
      if (settled) {
        glow.on = target.on;
        running = false;
        draw();
      } else {
        requestAnimationFrame(loop);
      }
    }

    function kick(): void {
      if (running) return;
      running = true;
      requestAnimationFrame(loop);
    }

    function onMove(event: PointerEvent): void {
      if (!canvas || (event.pointerType !== "mouse" && event.pointerType !== "pen")) return;
      const rect = canvas.getBoundingClientRect();
      target.x = event.clientX - rect.left;
      target.y = event.clientY - rect.top;
      if (!target.on) {
        glow.x = target.x;
        glow.y = target.y;
      }
      target.on = 1;
      kick();
    }

    function onLeave(): void {
      target.on = 0;
      kick();
    }

    host.addEventListener("pointermove", onMove);
    host.addEventListener("pointerleave", onLeave);
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(canvas);
    // The theme flips the .dark class on <html>; re-read the dot colours when it does.
    const themeObserver = new MutationObserver(readColors);
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    readColors();

    return () => {
      host.removeEventListener("pointermove", onMove);
      host.removeEventListener("pointerleave", onLeave);
      resizeObserver.disconnect();
      themeObserver.disconnect();
    };
  }, [hostRef]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="absolute inset-0 block h-full w-full [mask-image:linear-gradient(to_bottom,#000_55%,transparent_100%)]"
    />
  );
}

function Lockup({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <span className={cn("inline-flex items-center gap-[0.32em] font-semibold uppercase tracking-[0.08em] text-parsel-primary", className)}>
      <ParselMark fit="fitted" className="h-[0.62em] w-[0.72em] overflow-visible" />
      {children}
    </span>
  );
}

const BANK_BALANCES = [
  { bank: "HDFC", balance: 102310 },
  { bank: "Kotak", balance: 84950 },
  { bank: "SBI", balance: 27420 },
];
const BUDGETS = [
  { category: "Groceries", spend: 8940, limit: 10000, status: "Near" },
  { category: "Travel", spend: 2100, limit: 5000, status: "42%" },
  { category: "Shopping", spend: 7400, limit: 6000, status: "Over" },
];
/** Where spend would sit today at an even pace: day 26 of 30. */
const PACE_PCT = 87;
const RECENT = [
  { name: "Swiggy order", date: "26 Nov", bank: "HDFC", category: "Food", amount: "−₹420", debit: true },
  { name: "Salary credit", date: "25 Nov", bank: "Kotak", category: "Income", amount: "+₹95,000", debit: false },
  { name: "Zerodha SIP", date: "24 Nov", bank: "HDFC", category: "Investments", amount: "−₹10,000", debit: true },
  { name: "DMRC metro", date: "23 Nov", bank: "SBI", category: "Travel", amount: "−₹500", debit: true },
  { name: "BigBasket", date: "22 Nov", bank: "Kotak", category: "Groceries", amount: "−₹1,284", debit: true },
  { name: "Amazon", date: "21 Nov", bank: "HDFC", category: "Shopping", amount: "−₹2,199", debit: true },
];
const FRONT_SHADOW = "shadow-[0_10px_28px_rgba(0,0,0,0.10)] dark:shadow-[0_10px_28px_rgba(0,0,0,0.6)]";
const LAYER_IN_VIEW = 0.3;

/**
 * Sample cards laid over each other (stacked in one column below 960px). They land one after another,
 * on load, or with `waitForView` the first time the stack is on screen. Illustration only: nothing links.
 */
function LayerStack({ waitForView = false, className, children }: { waitForView?: boolean; className?: string; children: ReactNode }) {
  const [on, setOn] = useState(!waitForView);
  const ref = useOnceVisible<HTMLDivElement>(LAYER_IN_VIEW, () => setOn(true));
  return (
    <div ref={ref} data-on={on} aria-hidden="true" className={cn("layer-stack relative grid gap-1.5 min-[960px]:block", className)}>
      {children}
    </div>
  );
}

function Layer({
  delay,
  from = "below",
  front = false,
  className,
  children,
}: {
  delay: number;
  from?: "below" | "right";
  front?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const offset: Record<string, string> = from === "right" ? { "--fx": "16px", "--fy": "0px" } : {};
  return (
    <div
      className={cn("layer relative min-[960px]:absolute", front && "layer-front", className)}
      style={{ "--dl": `${delay}ms`, ...offset } as CSSProperties}
    >
      {children}
    </div>
  );
}

function NetBalanceCard() {
  return (
    <div className={cn(TILE, "px-3.5 py-3")}>
      <div className="flex items-start justify-between gap-2">
        <span className={SECTION_LABEL}>Net balance</span>
        <span className="flex border border-parsel-border text-[11px] leading-[2]">
          <span className="px-2 text-parsel-muted">Daily</span>
          <span className="bg-parsel-soft px-2">Monthly</span>
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2.5">
        <span className="tabular-nums text-[28px] font-semibold leading-tight">
          <CountUp value={NET_BALANCE} format={formatWhole} delay={HERO_COUNT_DELAY_MS} duration={HERO_COUNT_DURATION_MS} />
        </span>
        <span className="bg-parsel-danger-bg px-1.5 py-px text-[10.5px] font-medium text-parsel-outflow">▲ 4.2% spend</span>
      </div>
      <div className="mt-1.5 flex flex-wrap gap-x-3.5 gap-y-1 text-[11px] text-parsel-secondary dark:text-parsel-muted">
        {BANK_BALANCES.map(({ bank, balance }) => (
          <span key={bank} className="inline-flex items-center gap-1.5">
            <BankLogo bank={bank} className="size-3.5" />
            {bank} <b className="font-semibold tabular-nums text-parsel-text">{formatWhole(balance)}</b>
          </span>
        ))}
      </div>
      <svg className="layer-chart mt-2.5 block h-[190px] w-full" viewBox="0 0 300 100" preserveAspectRatio="none">
        {[25, 50, 75].map((y) => (
          <line key={y} x1="0" y1={y} x2="300" y2={y} className="stroke-parsel-border" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
        ))}
        <path className="fill-chart-1 opacity-[0.16]" d="M0 70 L50 58 L100 64 L150 40 L200 46 L250 30 L300 36 L300 100 L0 100Z" />
        <path className="fill-none stroke-chart-1" strokeWidth="2" vectorEffect="non-scaling-stroke" d="M0 70 L50 58 L100 64 L150 40 L200 46 L250 30 L300 36" />
      </svg>
      <span className={cn(TINY, "mt-0.5 flex justify-between")}>
        {["Jun", "Jul", "Aug", "Sep", "Oct", "Nov"].map((month) => (
          <span key={month}>{month}</span>
        ))}
      </span>
    </div>
  );
}

function ThisMonthCard() {
  return (
    <div className={cn(TILE, FRONT_SHADOW, "px-3.5 py-3")}>
      <span className={SECTION_LABEL}>This month</span>
      <div className="mt-2 grid grid-cols-3 border-y border-parsel-border">
        {[
          { label: "Inflow", value: "₹1,12,400", sub: null, tone: "text-parsel-inflow" },
          { label: "Spent", value: "₹68,920", sub: "₹2,651/day", tone: "" },
          { label: "Invested", value: "₹42,000", sub: "37% of inflow", tone: "" },
        ].map((stat) => (
          <span key={stat.label} className="min-w-0 border-l border-parsel-border px-2 py-1.5 first:border-l-0 first:pl-0">
            <span className={cn(TINY, "block")}>{stat.label}</span>
            <b className={cn("block truncate text-sm font-semibold tabular-nums", stat.tone)}>{stat.value}</b>
            {stat.sub ? <span className={cn(TINY, "block truncate")}>{stat.sub}</span> : null}
          </span>
        ))}
      </div>
    </div>
  );
}

function BudgetCard({ budget }: { budget: (typeof BUDGETS)[number] }) {
  const over = budget.spend > budget.limit;
  const pct = Math.min(100, (budget.spend / budget.limit) * 100);
  return (
    <div className={cn(TILE, FRONT_SHADOW, "flex flex-col gap-1 p-2.5")}>
      <span className="flex items-center justify-between gap-2">
        <span className="truncate text-sm font-semibold">{budget.category}</span>
        <span
          className={cn(
            "border px-1 text-[10.5px] leading-[1.5]",
            budget.status === "Near" || over ? "border-parsel-outflow text-parsel-outflow" : "border-parsel-border text-parsel-muted",
          )}
        >
          {budget.status}
        </span>
      </span>
      <span className="truncate text-xs text-parsel-muted">
        <b className="text-base font-semibold tabular-nums text-parsel-text">{formatWhole(budget.spend)}</b> of {formatWhole(budget.limit)}
      </span>
      <span className="relative mt-1 block h-1.5 bg-parsel-soft">
        <span className={cn("layer-fill block h-full", over ? "bg-parsel-outflow" : "bg-chart-1")} style={{ width: `${pct}%` }} />
        <span className="layer-pace absolute -bottom-[3px] -top-[3px] w-0.5 bg-parsel-text" style={{ left: `${PACE_PCT}%` }} />
      </span>
    </div>
  );
}

function RecentCard() {
  return (
    <div className={cn(TILE, "p-3")}>
      <span className={SECTION_LABEL}>Recent activity</span>
      <ul className="mt-1.5">
        {RECENT.map((row, index) => (
          <li
            key={row.name}
            className="layer-row flex items-center gap-2.5 border-t border-parsel-border py-[7px]"
            style={{ "--i": index } as CSSProperties}
          >
            <span className="grid size-[26px] shrink-0 place-items-center border border-parsel-border bg-white">
              <BankLogo bank={row.bank} className="size-[18px]" />
            </span>
            <span className="min-w-0 flex-1">
              <b className="block truncate text-[13px] font-medium">{row.name}</b>
              <span className={TINY}>
                {row.date} · {row.bank}
              </span>
            </span>
            <span className="shrink-0 border border-parsel-border px-1.5 text-[11px] leading-[1.64] text-parsel-secondary max-sm:hidden dark:text-parsel-muted">
              {row.category}
            </span>
            <span className={cn("w-[76px] shrink-0 text-right text-[13px] font-semibold tabular-nums", row.debit ? "text-parsel-outflow" : "text-parsel-inflow")}>
              {row.amount}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function InsightCard() {
  return (
    <div className={cn(TILE, FRONT_SHADOW, "p-3")}>
      <span className="flex items-baseline justify-between">
        <span className={SECTION_LABEL}>Insights</span>
        <span className={TINY}>November</span>
      </span>
      <span className="mt-1.5 inline-block border border-parsel-primary px-1.5 text-[10.5px] uppercase leading-[1.5] tracking-wide text-parsel-primary">
        Trend
      </span>
      <p className="mt-1.5 text-[13px] leading-snug">Groceries is up 26% on October: ₹8,940 against ₹7,120.</p>
      <span className="mt-2.5 block border border-parsel-border px-2.5 py-1.5 text-xs">
        <span className="font-semibold text-parsel-primary">Ask Parsel ›</span> Why did groceries go up?
      </span>
      <span className="mt-2.5 flex items-center gap-[3px] border-t border-parsel-border pt-2">
        <span className="h-1 flex-1 bg-parsel-primary" />
        <span className="h-1 flex-1 bg-parsel-soft" />
        <span className="h-1 flex-1 bg-parsel-soft" />
        <span className={cn(TINY, "ml-2 tabular-nums")}>1 / 3</span>
      </span>
    </div>
  );
}

function HeroCtas() {
  return (
    <div className="flex flex-wrap gap-2.5 max-sm:[&>*]:flex-[1_1_100%]">
      <span className="star">
        <Button asChild className="h-[42px] px-5 text-sm max-sm:flex-1">
          <Link to="/register">
            Create account <span aria-hidden="true" className="arrow">→</span>
          </Link>
        </Button>
      </span>
      <Button asChild variant="outline" className="h-[42px] px-5 text-sm">
        <Link to="/login">Sign in</Link>
      </Button>
    </div>
  );
}

function Hero() {
  const heroRef = useRef<HTMLElement>(null);
  const [sweep, setSweep] = useState(0);
  const words = HEADLINE.split(" ");

  return (
    <header ref={heroRef} className="relative overflow-hidden border-b border-parsel-border">
      <DotGrid hostRef={heroRef} />
      <div
        className={cn(
          WRAP,
          "relative grid min-h-[calc(100svh-57px)] items-center gap-10 py-16 min-[960px]:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] min-[960px]:gap-14",
        )}
      >
        <div>
          <p className="m-0 text-[clamp(32px,4vw,44px)]" onPointerEnter={() => setSweep((n) => n + 1)}>
            <Lockup>
              <span key={sweep} className="shiny" data-again={sweep > 0}>
                Parsel
              </span>
            </Lockup>
          </p>
          <h1
            aria-label={HEADLINE}
            className="mt-5 text-balance text-[clamp(28px,3.4vw,44px)] font-semibold leading-[1.08] tracking-[-0.02em]"
          >
            {words.map((word, index) => (
              <span key={index} aria-hidden="true">
                <span className="blur-word" style={{ "--i": index } as CSSProperties}>
                  {word}
                </span>
                {index < words.length - 1 ? " " : null}
              </span>
            ))}
          </h1>
          <p className="landing-enter mt-[18px] max-w-[46ch] text-pretty text-[15px] text-parsel-muted" style={{ "--d": 0 } as CSSProperties}>
            Import statements from your banks, see where each month's money went, and ask questions about your
            transactions in plain English.
          </p>
          <div className="landing-enter mt-8" style={{ "--d": 1 } as CSSProperties}>
            <HeroCtas />
          </div>
          <ul
            className="landing-enter mt-10 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-parsel-muted max-sm:flex-col max-sm:items-start"
            style={{ "--d": 2 } as CSSProperties}
          >
            {["Local-first: your data stays on your computer", "AI is opt-in and runs locally"].map((fact) => (
              <li key={fact} className="flex items-center gap-2 before:size-1 before:shrink-0 before:bg-parsel-primary">
                {fact}
              </li>
            ))}
          </ul>
        </div>

        <LayerStack className="min-[960px]:h-[420px]">
          <Layer className="z-[1] min-[960px]:left-0 min-[960px]:top-0 min-[960px]:w-[86%]" delay={150}>
            <NetBalanceCard />
          </Layer>
          <Layer front from="right" className="z-[3] min-[960px]:right-0 min-[960px]:top-24 min-[960px]:w-[38%]" delay={250}>
            <BudgetCard budget={BUDGETS[0]} />
          </Layer>
          <Layer front className="z-[2] min-[960px]:bottom-0 min-[960px]:left-[10%] min-[960px]:w-[72%]" delay={350}>
            <ThisMonthCard />
          </Layer>
        </LayerStack>
      </div>
    </header>
  );
}

/** Runs `onVisible` once, the first time the element is at least `threshold` on screen. */
function useOnceVisible<T extends Element>(threshold: number, onVisible: () => void) {
  const ref = useRef<T>(null);
  const callbackRef = useRef(onVisible);
  callbackRef.current = onVisible;

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries[0]?.isIntersecting) return;
        callbackRef.current();
        observer.disconnect();
      },
      { threshold },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [threshold]);

  return ref;
}

function OverviewPreview() {
  return (
    <LayerStack waitForView className="min-[960px]:h-[400px]">
      <Layer className="z-[1] min-[960px]:left-0 min-[960px]:top-0 min-[960px]:w-[66%]" delay={0}>
        <RecentCard />
      </Layer>
      <Layer front from="right" className="z-[2] min-[960px]:right-0 min-[960px]:top-[34px] min-[960px]:w-[48%]" delay={200}>
        <InsightCard />
      </Layer>
      <Layer front className="z-[3] min-[960px]:bottom-0 min-[960px]:right-[6%] min-[960px]:w-[58%]" delay={340}>
        <div className="grid grid-cols-2 gap-1.5">
          {BUDGETS.slice(1).map((budget) => (
            <BudgetCard key={budget.category} budget={budget} />
          ))}
        </div>
      </Layer>
    </LayerStack>
  );
}

const CHAT_STEPS = [
  { from: "me", body: "How much on groceries in June?" },
  {
    from: "ai",
    body: (
      <>
        <span className="block font-semibold">
          Groceries in Jun 2026: <span className="tabular-nums text-parsel-outflow">₹8,940</span>
        </span>
        <span className={cn(TINY, "mt-1.5 block")}>14 transactions · top merchant: BigBasket (₹3,210)</span>
      </>
    ),
  },
  { from: "me", body: "And vs May?" },
  {
    from: "ai",
    body: (
      <>
        May was <span className="tabular-nums text-parsel-outflow">₹7,120</span>, so June is{" "}
        <span className="tabular-nums text-parsel-outflow">+25.6%</span>.
      </>
    ),
  },
] as const;
const ME_PAUSE_MS = 500;
const TYPING_MS = 900;
const AI_PAUSE_MS = 900;

/** The dealt moment: the conversation plays once, the first time it's on screen. */
function ChatPreview() {
  const [shown, setShown] = useState(0);
  const [typing, setTyping] = useState(false);
  const timers = useRef<number[]>([]);

  function play(): void {
    timers.current.forEach(window.clearTimeout);
    timers.current = [];
    setTyping(false);
    if (prefersReducedMotion()) {
      setShown(CHAT_STEPS.length);
      return;
    }
    setShown(0);
    let at = 0;
    CHAT_STEPS.forEach((step, index) => {
      if (step.from === "ai") {
        timers.current.push(window.setTimeout(() => setTyping(true), at));
        at += TYPING_MS;
      }
      timers.current.push(
        window.setTimeout(() => {
          setTyping(false);
          setShown(index + 1);
        }, at),
      );
      at += step.from === "me" ? ME_PAUSE_MS : AI_PAUSE_MS;
    });
  }

  const ref = useOnceVisible<HTMLDivElement>(0.5, play);
  useEffect(() => () => timers.current.forEach(window.clearTimeout), []);

  return (
    <div ref={ref} className={cn(TILE, "flex min-h-[330px] flex-col gap-2.5 p-[18px] text-[13px]")}>
      {CHAT_STEPS.map((step, index) => (
        <div key={index} className="contents">
          {typing && index === shown ? (
            <div className="flex gap-1 self-start border border-parsel-border p-3" aria-hidden="true">
              {[0, 150, 300].map((delay) => (
                <i key={delay} className="typing-dot size-[5px] bg-parsel-muted" style={{ animationDelay: `${delay}ms` }} />
              ))}
            </div>
          ) : null}
          <div
            data-on={index < shown}
            className={cn(
              "demo-msg max-w-[86%] border border-parsel-border px-3 py-[9px]",
              step.from === "me" ? "self-end bg-parsel-canvas" : "bg-parsel-surface",
            )}
          >
            {step.body}
          </div>
        </div>
      ))}
      <div className="mt-auto flex items-center gap-2 border-t border-parsel-border pt-3">
        <span className="flex h-[34px] flex-1 items-center border border-parsel-border px-2.5 text-xs text-parsel-muted">
          Ask about your spending…
        </span>
      </div>
    </div>
  );
}

const IMPORT_ROWS = [
  { description: "Swiggy order 8841", category: "Food", amount: "−₹420", tone: "text-parsel-outflow", picked: true },
  { description: "NEFT salary credit", category: "Income", amount: "+₹95,000", tone: "text-parsel-inflow", picked: true },
  { description: "Transfer to own account", category: "Transfer", amount: "₹20,000", tone: "", picked: false },
  { description: "DMRC metro recharge", category: "Travel", amount: "−₹500", tone: "text-parsel-outflow", picked: true },
];
const STATEMENT_ROWS = 42;

/** Illustration only: the checkboxes show a review in progress and can't be toggled. */
function ImportPreview() {
  const pickedCount = IMPORT_ROWS.filter((row) => row.picked).length;

  return (
    <div aria-hidden="true" className={cn(TILE, "pointer-events-none select-none p-4")}>
      <div className="flex items-center gap-2.5 border border-parsel-border bg-parsel-canvas px-3 py-2.5 text-[13px]">
        <img src="/banks/hdfc.svg" alt="HDFC" className="size-[22px]" />
        <span className="min-w-0 flex-1 truncate">hdfc_statement_jun2026.pdf</span>
        <span className={TINY}>{STATEMENT_ROWS} rows</span>
      </div>
      <table className="mt-3.5 w-full border-collapse text-[12.5px]">
        <tbody>
          {IMPORT_ROWS.map((row) => (
            <tr key={row.description}>
              <td className="border-t border-parsel-border px-1.5 py-2">
                <Checkbox checked={row.picked} tabIndex={-1} />
              </td>
              <td className="w-1/2 max-w-px truncate border-t border-parsel-border px-1.5 py-2">{row.description}</td>
              <td className="border-t border-parsel-border px-1.5 py-2">
                <span className="border border-parsel-border px-[7px] py-px text-[11px] text-parsel-muted">{row.category}</span>
              </td>
              <td className={cn("whitespace-nowrap border-t border-parsel-border px-1.5 py-2 text-right tabular-nums", row.tone)}>
                {row.amount}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-3.5 flex items-center justify-between gap-3">
        <span className={TINY}>
          {pickedCount} of {IMPORT_ROWS.length} shown rows selected
        </span>
        <Button asChild size="sm">
          <span>Save {STATEMENT_ROWS - (IMPORT_ROWS.length - pickedCount)} rows</span>
        </Button>
      </div>
    </div>
  );
}

const PROOF_BANDS: Array<{ id: string; title: string; body: string; aside?: ReactNode; visual: ReactNode }> = [
  {
    id: "band-overview",
    title: "Your month on one screen",
    body: "Net balance, inflow, spending, investments, budgets and recent activity side by side. Click any number to open the ledger filtered to it.",
    visual: <OverviewPreview />,
  },
  {
    id: "band-chat",
    title: "Ask questions about your spending",
    body: "Ask Parsel answers from your own transactions with read-only access. It's off until you turn it on and runs on your computer with Ollama.",
    visual: <ChatPreview />,
  },
  {
    id: "band-import",
    title: "Import a month of statements in one pass",
    body: "Drop in a bank statement or CSV, then check each row before you save.",
    aside: (
      <ul className="mt-[22px] grid gap-2 text-[13px]">
        {["Excel, CSV and PDF statements from any bank", "Every row checked against the running balance"].map((point) => (
          <li key={point} className="flex gap-2.5 before:mt-[7px] before:size-1.5 before:shrink-0 before:bg-parsel-primary">
            {point}
          </li>
        ))}
      </ul>
    ),
    visual: <ImportPreview />,
  },
];

export function LandingPage() {
  const { isAuthenticated } = useAuth();

  if (isAuthenticated) {
    return <Navigate to="/overview" replace />;
  }

  return (
    <div className="min-h-dvh bg-parsel-canvas text-parsel-text">
      <nav className="sticky top-0 z-20 border-b border-parsel-border bg-parsel-surface/90 backdrop-blur-md backdrop-saturate-[1.2]">
        <div className={cn(WRAP, "flex h-14 items-center justify-between")}>
          <Link to="/" aria-label="Parsel home" className="text-lg">
            <Lockup>Parsel</Lockup>
          </Link>
          <div className="flex items-center gap-2.5">
            <span className="mr-1.5">
              <ThemeToggle />
            </span>
            <Button asChild variant="outline" size="sm" className="max-sm:hidden">
              <Link to="/login">Sign in</Link>
            </Button>
            <Button asChild size="sm" className="max-sm:hidden">
              <Link to="/register">Create account</Link>
            </Button>
          </div>
        </div>
      </nav>

      <Hero />

      <main>
        {PROOF_BANDS.map((band, index) => (
          <section key={band.id} aria-labelledby={band.id} className="border-b border-parsel-border">
            <div
              className={cn(
                WRAP,
                "grid items-center gap-9 py-[72px] min-[960px]:gap-16 min-[960px]:py-28",
                index % 2 === 0
                  ? "min-[960px]:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]"
                  : "min-[960px]:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]",
              )}
            >
              <div className={index % 2 === 1 ? "min-[960px]:order-2" : undefined}>
                <h2 id={band.id} className="text-balance text-[clamp(24px,2.6vw,32px)] font-semibold leading-[1.15] tracking-[-0.015em]">
                  {band.title}
                </h2>
                <p className="mt-3.5 max-w-[42ch] text-parsel-muted">{band.body}</p>
                {band.aside}
              </div>
              {band.visual}
            </div>
          </section>
        ))}

        <section aria-labelledby="close" className="bg-parsel-surface">
          <div className={cn(WRAP, "flex flex-col items-center py-[120px] text-center")}>
            <h2 id="close" className="text-[clamp(26px,3vw,36px)] font-semibold leading-[1.2] tracking-[-0.015em]">
              Open your ledger
            </h2>
            <p className="mt-3 max-w-[44ch] text-parsel-muted">
              Create an account and import your first statement.
            </p>
            <div className="mt-8 flex flex-wrap justify-center gap-2.5">
              <Button asChild className="h-[42px] px-5 text-sm">
                <Link to="/register">
                  Create account <span aria-hidden="true" className="arrow">→</span>
                </Link>
              </Button>
              <Button asChild variant="outline" className="h-[42px] px-5 text-sm">
                <Link to="/login">Sign in</Link>
              </Button>
            </div>
          </div>
        </section>
      </main>
      <footer className={cn(WRAP, "flex flex-wrap justify-between gap-2 pb-[88px] pt-5 text-[11px] text-parsel-muted")}>
        <span>Parsel</span>
        <span>Your data stays in one file on your computer.</span>
      </footer>
    </div>
  );
}
