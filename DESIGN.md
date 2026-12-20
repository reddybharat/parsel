---
name: Parsel
description: Mono Signal layout with Precision cyan accents and JetBrains Mono
colors:
  primary: "#00728a"
  chart: "#00a3c4"
  primary-dark: "#35d0ef"
  canvas: "#f3f3f3"
  canvas-dark: "#0a0a0a"
  surface: "#ffffff"
  surface-dark: "#111111"
  soft: "#ebebeb"
  soft-dark: "#1a1a1a"
  text: "#0a0a0a"
  text-dark: "#f5f5f5"
  muted: "#666666"
  muted-dark: "#a3a3a3"
  border: "#d4d4d4"
  border-dark: "#2a2a2a"
  pos: "#15803d"
  neg: "#b91c1c"
  pos-dark: "#4ade80"
  neg-dark: "#f87171"
typography:
  body:
    fontFamily: "JetBrains Mono, ui-monospace, monospace"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.5
  title:
    fontFamily: "JetBrains Mono, ui-monospace, monospace"
    fontSize: "1.125rem"
    fontWeight: 600
    lineHeight: 1.35
  headline:
    fontFamily: "JetBrains Mono, ui-monospace, monospace"
    fontSize: "1.5rem"
    fontWeight: 600
    lineHeight: 1.2
  label:
    fontFamily: "JetBrains Mono, ui-monospace, monospace"
    fontSize: "0.75rem"
    fontWeight: 600
    letterSpacing: "0.06em"
rounded:
  none: "0px"
spacing:
  tight: "6px"
  sm: "8px"
  md: "12px"
  lg: "16px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "#ffffff"
    rounded: "{rounded.none}"
    padding: "8px 16px"
    height: "36px"
  card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.none}"
    padding: "12px"
---

# Design System: Parsel

## Overview

**Creative North Star: "Mono Signal × Precision Cyan"**

Parsel is a sharp personal INR console: black/white chrome, zero radius, JetBrains Mono throughout. Cyan (`#00728a` / `#35d0ef`; charts `#00a3c4`) is the only brand accent — used for primary buttons, charts, focus, and brand wordmark. Green and red encode money direction only. Dashboard packing is intentionally tight (≈6px gaps) to cut dead space between cards.

**Key Characteristics:**
- Monochrome surfaces and hairline borders
- Cyan for actions + charts only
- Green/red for inflow/outflow
- JetBrains Mono as the single typeface
- Sharp corners, no resting shadows, dense card rhythm

## Colors

### Primary
- **Precision Cyan** (#00728a / dark #35d0ef): Buttons, links, focus rings, wordmark. Light mode uses this darker shade so text and white-on-cyan pass WCAG AA (4.5:1) on every light ground.
- **Chart Cyan** (#00a3c4, `--chart-1` / dark #35d0ef): chart fills, progress bars and the app icon. Shapes, not text, so the brighter shade stays.

### Neutral
- Ink / paper / soft / hairline borders as listed in frontmatter.

### Semantic money
- **Inflow green** and **outflow red** — never used for decorative chrome.

### Named Rules
**The Cyan Lane Rule.** Cyan is for action and data visualization — not large decorative washes.

**The Money Meaning Rule.** Green/red appear only on signed amounts and money deltas.

## Typography

**Body / Display:** JetBrains Mono

**The One Voice Rule.** No second face. Hierarchy is size and weight only.

## Layout

Operate-mode density. Overview card gaps ≈ 6px (`gap-1.5`). Sharp tiles, no soft radius.

**Shell.** One 52px top bar: logo top left (mark + PARSEL, the only place it appears in the app), then plain-text underline tabs Home · Ledger · Import · Ask Parsel · Settings, then the theme toggle and the account avatar on the right. One underline slides to the active tab. Below 768px the tabs fold into a ☰ drawer with the same five items and their line icons.

**Overview grid.** At ≥1024px wide and at least 560px tall it is one fixed screen with no page scroll: a greeting row over two columns.
- Greeting: "Welcome back, …" with the page filters under it as one sentence, "Overview of **Dec 2026** for **all banks**", each bold part opening its picker. On the right, the data status: one sentence when a bank is over a week behind ("All 3 banks need a new statement, so totals may be missing transactions.") with an Import statements button and a Details popover (per bank: how far its data goes, when it was imported, an Import link that preselects that bank, and how to get a statement). A quiet ✓ line when nothing is behind.
- Left two thirds: the hero (Net balance, the spend chart with Daily|Monthly and the category filter on its title line, balances by bank under it), then Recent Activity | a 2×2 grid of up to 4 budget cards. Recent rows show the bank logo, "date · bank" and, when the card is wide enough, the category.
- Right third, top to bottom: This month (Spending, Inflow · Invested · Left over, Projected, Biggest spends, All budgets) at its natural height; Insights at the height of its tallest slide; Investments in the rest (the month's investments grouped by where they went, each one's share, and a muted "Not seen yet" row for any that went out in each of the last two months but not this one, though its bank's data already goes past the day it usually goes out).

Recent Activity and the Investments list scroll inside their boxes. Content shrinks to fit: budget cards drop detail by container height, and under 200px of width the status moves next to the % and the amount reads "spent / limit"; Biggest spends shows 5, 4 or 3 rows by the right column's height and hides below 700px; the insight's Ask Parsel box gives way on short columns; under 640px of window height Investments hides (This month still shows the Invested figure). Budget bars (and All budgets) carry a pace tick for the current month. Below that size it is a single scrolling column in DOM order, so Tab order matches the screen: greeting, hero, Recent Activity, budget cards, This month, Insights, Investments.

**The Click-Through Rule.** Every number, card, bar and row on the Overview opens the Ledger already filtered (`ledgerHref`). Clickable tiles are real links with a cyan hover border, a ↗ on hover-capable devices, a 2px focus ring and a small press scale that is off under reduced motion. Status (stale, near limit, over) is always text as well as color.

**Chart toggle.** The Daily|Monthly control sits on the chart's title line, before the category filter, defaults to Monthly and is remembered in `localStorage` (`parsel.overview.spendChart`).

## Elevation & Depth

Flat by default. Structure from canvas → surface + 1px borders only.

## Shapes

**Zero radius** on cards, buttons, nav items, and avatars in the shell/overview system.

## Components

### Brand mark
The logo is a prompt caret reading into a squared, curveless **P** — the console and the name in one glyph. Built on a 24-unit grid: 2-unit strokes, square caps, miter joins, ink spanning 10 units of cap height. Lives in `frontend/src/components/brand/ParselMark.tsx` and inherits `currentColor`.

- **Lockup:** mark then wordmark, both cyan, mark set to roughly 0.72em so its ink matches the wordmark's cap height. Used on the landing nav and hero, on auth, and once in the app's top bar, top left.
- **Drawer nav (phones):** the mark *is* the Ask Parsel item's icon, at 1.25-unit strokes so it matches the weight of the sibling line icons. The top-bar tabs are plain text, no icons.
- **Chip:** on the inverted ink surface (`--parsel-nav-active-bg` / `-text`) for the assistant avatar. Never cyan-on-chip — the chip flips to near-white in dark mode.
- **App icon:** cyan square, ink glyph, heavier 3-unit strokes so the P's counter survives at 16px.

**The One Mark Rule.** Geometry is fixed: the mark is only ever recolored through `currentColor` and re-weighted for optical size (1.25 in the drawer nav, 2 default, 3 at icon scale). Never redraw it with curves, rounded caps, or a second color.

### Buttons
Primary = cyan fill. Outline = hairline mono. Sharp corners, no shadow.

### Cards
Hairline border, flat surface, tight padding (12px), dense gaps between siblings.

### Charts
Single-series fills/strokes use Chart Cyan (`--chart-1`), never the darker text shade.

## Do's and Don'ts

### Do:
- **Do** keep dashboard gaps tight.
- **Do** use cyan for primary CTAs and charts.
- **Do** keep money amounts in green/red.
- **Do** pair the mark with the wordmark at cap height.

### Don't:
- **Don't** reintroduce soft card shadows or large radii on Overview.
- **Don't** paint inflow amounts in cyan — cyan is not money-positive.
- **Don't** add a second display font.
- **Don't** redraw the mark with rounded caps, curves, or a second color.
