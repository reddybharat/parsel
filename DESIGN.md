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

**Overview grid.** At `lg` and at least 560px tall it is one fixed screen with no scroll: KPI row, data freshness strip, net-balance strip (chart + Daily/Monthly toggle), a 4×2 grid of up to 8 category budget cards (free slots are dashed outlines; the first one nudges to Settings › Categories & budgets), and a right column with the insight above Recent Activity. Content shrinks to fit (budget cards drop detail by container height; Recent Activity shows only whole rows). Below that it is a single scrolling column in the same order.

**The Click-Through Rule.** Every number, card, bar and row on the Overview opens the Ledger already filtered (`ledgerHref`). Clickable tiles are real links with a cyan hover border, a ↗ on hover-capable devices, a 2px focus ring and a small press scale that is off under reduced motion. Status (stale, near limit, over) is always text as well as color.

**Chart toggle.** The Daily|Monthly control sits first in the month/bank controls row, defaults to Monthly and is remembered in `localStorage` (`parsel.overview.spendChart`).

## Elevation & Depth

Flat by default. Structure from canvas → surface + 1px borders only.

## Shapes

**Zero radius** on cards, buttons, nav items, and avatars in the shell/overview system.

## Components

### Brand mark
The logo is a prompt caret reading into a squared, curveless **P** — the console and the name in one glyph. Built on a 24-unit grid: 2-unit strokes, square caps, miter joins, ink spanning 10 units of cap height. Lives in `frontend/src/components/brand/ParselMark.tsx` and inherits `currentColor`.

- **Lockup:** mark then wordmark, both cyan, mark set to roughly 0.72em so its ink matches the wordmark's cap height. Used on the landing nav and hero, and on auth. The in-app header stays wordmark-only — the shell already carries the mark in the rail.
- **Nav rail:** the mark *is* the Ask Parsel item's icon, at 1.25-unit strokes so it matches the weight of the sibling line icons.
- **Chip:** on the inverted ink surface (`--parsel-nav-active-bg` / `-text`) for the assistant avatar. Never cyan-on-chip — the chip flips to near-white in dark mode.
- **App icon:** cyan square, ink glyph, heavier 3-unit strokes so the P's counter survives at 16px.

**The One Mark Rule.** Geometry is fixed: the mark is only ever recolored through `currentColor` and re-weighted for optical size (1.25 in the rail, 2 default, 3 at icon scale). Never redraw it with curves, rounded caps, or a second color.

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
