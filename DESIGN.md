# PriceProofs Design System

This document defines the visual language, design tokens, and interaction rules for the PriceProofs web application. The visual direction is **restrained dark neumorphism**: calm, tactile, and quantitative—built to foreground historical valuation evidence rather than UI chrome.

---

## 1. Audit Summary (Before Redesign)

- **Framework & Styling:** Standalone Angular 20 with custom CSS (`frontend/src/styles.css` + component stylesheets) and a dedicated `@media print` 1-page workpaper layout. No third-party UI component library.
- **Routes:** `/` (defaults live to Case 1, accepts `?sig=&wallet=`) and `/case/:slug` (`pool-creation-trap`, `long-tail-dex`, `unresolved-receipt`).
- **Primary Purpose:** Inspect a documented, reproducible historical Solana token receipt valuation workpaper and immediately verify how strictly pre-transfer candles differ from naïve lookups.
- **What Competed With It:**
  - Deeply nested boxed containers (cards inside cards inside cards: page cards → workpaper card → KPI boxes / ledger cards / trap card → timeline boxes / chart box / tinted comparison boxes / flag boxes).
  - Visual noise from coloured pills and status badges on almost every section.
  - ~600px of stacked hero + 3 identical case cards + generator card + 4 probe chips above the workpaper focal point.
  - Two competing solid-black primary buttons (`Generate Workpaper` and `Print / Save 1-Page PDF`).
  - Mobile layout break at 390px on Case 2 where long `<dt>` labels pushed `<dd>` values outside the comparison container.
  - Missing workpaper-matching loading skeleton and `:focus-visible` rings across interactive controls.

---

## 2. Colour Tokens (Dark Theme Only)

All screen tokens live in `frontend/src/styles.css` under `:root`. Screen mode is dark-only; `@media print` explicitly remaps tokens to high-contrast black-on-white for 1-page PDF workpapers.

| Token | Value | Purpose & Contrast vs `#1F2229` |
|---|---|---|
| `--surface` | `#1F2229` | Base canvas and raised element surface (mid-dark neutral, never pure black so dark shadows and top-left highlights remain visible). |
| `--surface-sunk` | `#1A1D23` | Subtle well fill for recessed chart / inset surfaces when extra depth legibility helps. |
| `--ink` | `#ECEFF4` | Primary text and flat high-contrast numbers (**13.7:1**). |
| `--ink-secondary` | `#B2BAC8` | Secondary copy, table cells, descriptions (**7.8:1**). |
| `--ink-muted` | `#8E97A8` | Captions, table headers, subtle metadata (**5.3:1**, exceeds 4.5:1). |
| `--hairline` | `rgba(236, 239, 244, 0.08)` | Quiet structural separators for flat ledgers and tables only. |
| `--accent` | `#64A8FF` | Single brand accent: primary action, active indicator, focal receipt figure, focus ring (**6.4:1** on `#1F2229`). |
| `--accent-ink` | `#11141A` | High-contrast label text inside solid accent primary action (**7.5:1** on `#64A8FF`). |
| `--accent-glow` | `0 0 24px rgba(100, 168, 255, 0.18)` | Faint glow permitted **only** on the single primary action per view. |
| `--semantic-success` | `#4ADE9F` | `OBSERVED` status, selected pre-tx candle (**9.2:1**). |
| `--semantic-warning` | `#F2B94B` | `THIN_MARKET` status, warning flags, multi-recipient notice (**8.9:1**). |
| `--semantic-danger` | `#F97B83` | Look-ahead distortion, rejected post-tx trap, error diagnostics (**6.2:1**). |

**Restraint rules:**
- No gradients, glassmorphism, or multiple accent colours.
- Green and red are strictly reserved for gain/loss, observed/excluded evidence, and status indicators.

---

## 3. Typography

- **Single Typeface:** `IBM Plex Sans` (loaded via Google Fonts, weights `400`, `500`, `600`, `700`; system sans fallback). Chosen for quantitative legibility, unambiguous numerals, and restrained editorial tone.
- **Tabular Figures:** All prices, token amounts, timestamps, slots, percentages, and addresses use `font-variant-numeric: tabular-nums` via `.num` / `.mono` (same single typeface—no mixed monospace font clutter—with slightly open tracking for hashes/addresses).
- **5-Step Scale (Strictly Enforced):**
  - `--text-xs: 0.75rem` (12px) — captions, table column headers, subtle metadata
  - `--text-sm: 0.875rem` (14px) — controls, inputs, ledger rows, table cells, secondary text
  - `--text-base: 1rem` (16px) — primary prose, body statements
  - `--text-lg: 1.25rem` (20px) — section headings, secondary KPI figures
  - `--text-xl: 1.875rem` (30px) — page headline, token title, focal receipt USD value
- **Hierarchy:** Driven by size and weight (`400` / `500` / `600` / `700`), not colour or badge borders.

---

## 4. Spacing & Layout

- **4px Grid:** `--space-1` (4px), `--space-2` (8px), `--space-3` (12px), `--space-4` (16px), `--space-5` (20px), `--space-6` (24px), `--space-8` (32px), `--space-10` (40px), `--space-12` (48px), `--space-16` (64px).
- **Max Content Width:** `--max-width: 1080px`, centered with generous horizontal gutters (`24px` desktop, `16px` mobile).
- **Grouping:** Group related items using whitespace first, quiet hairlines second. Never place cards inside cards.
- **Responsive Floor:** Every layout works cleanly from `360px` wide upwards with zero horizontal page scroll. Wide data tables scroll inside their own contained wrapper.

---

## 5. Depth System (Dark Neumorphism)

One universal light source from the **top-left**. Raised elements share the exact base colour (`#1F2229`). Exactly **three depth tokens**, applied strictly through shared utility classes in `styles.css`:

- `--depth-raised`: `-6px -6px 14px rgba(46, 51, 64, 0.72), 8px 8px 18px rgba(12, 14, 18, 0.85)`
  - Used for: primary workpaper hero card, live evaluator container, interactive buttons, inactive toggles/tabs.
- `--depth-flat`: `none`
  - Used for: prose, hero headline, flat evidence ledgers, comparison tables, data tables, flags, footers.
- `--depth-inset`: `inset 5px 5px 11px rgba(12, 14, 18, 0.88), inset -4px -4px 10px rgba(46, 51, 64, 0.65)`
  - Used for: text input wells, active/selected tabs and case switchers, pressed button states, recessed chart well, skeleton placeholders, progress tracks.

**Consistent Large Radii:**
- `--radius-md: 16px` (buttons, inputs, tabs)
- `--radius-lg: 20px` (chart well, state containers)
- `--radius-xl: 24px` (primary raised panels)
- `--radius-pill: 9999px` (pill toggles / progress bars)

**Depth Restraint:**
- Depth never carries meaning alone: every control has a 4.5:1+ label or icon, and active states pair inset depth with accent text/indicator.
- Numbers are always flat, high-contrast text.

---

## 6. Motion & Interactive States

- **Duration & Easing Tokens:**
  - `--dur-press: 120ms` (`--ease-press: cubic-bezier(0.3, 0, 0.2, 1)`) — signature press interaction: raised animates smoothly to inset on `:active`, easing back on release.
  - `--dur-fast: 160ms` (`--ease-standard: cubic-bezier(0.2, 0, 0, 1)`) — hover, focus ring, toggle state changes.
  - `--dur-base: 240ms` (`--ease-standard`) — content reveal (loading → workpaper), disclosure open/close, state swap.
- **Purposeful Only:** Transform and opacity only for content transitions; box-shadow transitions strictly for the signature raised↔inset press/toggle mechanics. No looping decorative animations or scroll-triggered effects.
- **Reduced Motion:** `@media (prefers-reduced-motion: reduce)` collapses all transition and animation durations to `0.01ms`.
- **Every State Covered:**
  - **Loading:** Recessed skeleton layout mirroring the final workpaper structure + subtle progress bar (no spinning icon).
  - **Empty:** Calm guidance state when the form is cleared and no workpaper is active.
  - **Error:** High-contrast diagnostic card with semantic danger indicator and clear error code/message.
  - **Disabled:** Flattened (`--depth-flat`), `0.45` opacity, `not-allowed` cursor, no press feedback.
  - **Focus Visible:** `2px solid var(--accent)` outline with `3px` offset on every interactive element.

---

## 7. Ambiguity Decisions Log

1. **Single typeface for hashes/addresses:** Kept `IBM Plex Sans` globally with `font-variant-numeric: tabular-nums` and `letter-spacing: 0.01em` for `.mono` instead of pairing a separate monospace font, keeping typography strictly single-typeface while preserving numeric column alignment.
2. **Primary action per view:** Designated `Generate Workpaper` as the single accent-filled primary action with faint accent glow on the view; `Print / Save 1-Page PDF` and `Copy Link` are styled as crisp raised neutral controls so only one primary action competes for attention.
3. **Progressive disclosure:** Placed the 4 additional edge-case probes and the full methodology note behind lightweight `<details>` disclosures so the initial viewport stays calm and focused on the valuation workpaper while keeping every probe and specification one click away.
4. **Clear button behavior:** Clearing the form also clears the active workpaper so the empty state is reachable and "Clear" matches user expectation without altering API or routing logic.
5. **Print fidelity:** `@media print` explicitly resets surfaces to white, ink to near-black, shadows to `none`, and SVG chart strokes to print-legible hues so 1-page PDF workpaper export stays publication-grade.
