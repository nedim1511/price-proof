# PriceProofs Design System

This document defines the visual language, route architecture, and interaction rules for **PriceProofs** (`priceproofs.com`). The design direction is a **clean light-mode SaaS workspace** built around separation of concerns (dedicated landing page at `/` and focused workspace at `/app`) and a **one item per screen** workflow.

---

## 1. Route & Information Architecture

- **`/` (Landing Page):** Calm, airy product overview introducing historical Solana valuation integrity, a crisp product preview frame, the 3 deterministic rules, curated mainnet case studies, and clear CTAs into `/app`. Legacy `/?sig=...` links redirect automatically to `/app/evaluate?sig=...`.
- **`/app` (Workspace Shell):** Persistent 240px white left sidebar + 60px top bar with quick signature search and `+ New Valuation` action:
  - `/app/evaluate` — Single-task centered transaction evaluator when idle; switches cleanly to the tabbed workpaper view once evaluated (no form stacked above the workpaper).
  - `/app/cases` — Clean directory of the 3 curated mainnet benchmarks + 4 edge-case probes.
  - `/app/cases/:slug` — Dedicated workpaper screen for a curated case study with contextual breadcrumbs.
  - `/app/methodology` — Dedicated Methodology v1.0 reference and CoinGecko Onchain API attribution.
- **`/case/:slug`:** Redirects to `/app/cases/:slug` for backward compatibility.

---

## 2. Visual Tokens (Light-Mode SaaS)

Defined in `frontend/src/styles.css` under `:root`:

- **Canvas & Surfaces:** `--bg-canvas: #F7F9FC`, `--bg-surface: #FFFFFF`, `--bg-subtle: #F1F5F9`, `--bg-active: #EFF6FF`
- **Hairline Borders:** `--border: #E5E9F0`, `--border-strong: #D0D7E2`, `--border-subtle: #EEF2F6`
- **Typography Ink:** `--ink: #111827`, `--ink-secondary: #4B5563`, `--ink-muted: #6B7280`, `--ink-faint: #9CA3AF`
- **Primary Accent:** `--accent: #2563EB` (`--accent-hover: #1D4ED8`, `--accent-soft: #EFF6FF`, `--accent-border: #BFDBFE`)
- **Semantic Status Pills (single-line, dot + soft pastel fill):**
  - `Observed`: `#047857` on `#ECFDF5`
  - `Thin Market`: `#B45309` on `#FFFBEB`
  - `Unresolved`: `#475569` on `#F1F5F9`
  - `Trap / Excluded / Error`: `#DC2626` on `#FEF2F2`

---

## 3. Typography & Layout Principles

- **Typeface:** `Inter` (`400`, `500`, `600`, `700`) with `tabular-nums` (`.num`) for all prices, deltas, timestamps, and slots; subtle monospace (`.mono`) reserved strictly for cryptographic hashes and addresses.
- **One Item Per Screen:** Inside `/app`, workpapers use a segmented tab switcher (`Summary` | `Trap Analysis` | `Pools & Candles`) so each view stays calm, scannable, and uncrowded.
- **1-Page Printable PDF (`@media print`):** Printing hides navigation chrome and automatically includes Summary, Trap Analysis, Candlestick Chart, and CoinGecko attribution on a single crisp page regardless of the active screen tab.
