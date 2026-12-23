---
name: GraphForge
description: Night line signage for dependency graphs; the critical path is the route you cannot miss.
colors:
  signage-black: '#0d0f10'
  graphite-ground: '#151819'
  panel: '#1b1e20'
  raised: '#24282b'
  seam: '#2c3134'
  seam-strong: '#41474b'
  sign-ink: '#f2f1ec'
  ink-muted: '#b6b8b2'
  ink-faint: '#8b8f8a'
  plate: '#f2f1ec'
  plate-strong: '#ffffff'
  plate-ink: '#0d0f10'
  route-yellow: '#f2c230'
  signal-green: '#3cbf7a'
  signal-orange: '#f0883e'
  signal-red: '#f0524a'
  signal-blue: '#4d9be6'
  strategy-sequential: '#338ced'
  strategy-fifo: '#e76624'
  strategy-critical-path-first: '#00a888'
  strategy-longest-task: '#d28e05'
typography:
  display:
    fontFamily: 'Public Sans, ui-sans-serif, system-ui, Segoe UI, Roboto, Arial, sans-serif'
    fontSize: '2.25rem'
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: '-0.02em'
  figure:
    fontFamily: 'Public Sans, ui-sans-serif, system-ui, sans-serif'
    fontSize: '1.75rem'
    fontWeight: 600
    lineHeight: '2.25rem'
    letterSpacing: '-0.025em'
    fontFeature: 'tnum'
  wordmark:
    fontFamily: 'Public Sans, ui-sans-serif, system-ui, sans-serif'
    fontSize: '1.25rem'
    fontWeight: 700
    letterSpacing: '-0.01em'
  title:
    fontFamily: 'Public Sans, ui-sans-serif, system-ui, sans-serif'
    fontSize: '1rem'
    fontWeight: 600
    lineHeight: '1.55rem'
  body:
    fontFamily: 'Public Sans, ui-sans-serif, system-ui, sans-serif'
    fontSize: '0.9375rem'
    fontWeight: 400
    lineHeight: '1.4rem'
  label:
    fontFamily: 'Public Sans, ui-sans-serif, system-ui, sans-serif'
    fontSize: '0.8125rem'
    fontWeight: 500
    lineHeight: '1.25rem'
  mono:
    fontFamily: 'ui-monospace, Cascadia Code, SF Mono, Menlo, Consolas, monospace'
    fontSize: '0.8125rem'
    lineHeight: '1.25rem'
rounded:
  sm: '4px'
  md: '6px'
  lg: '8px'
  full: '9999px'
spacing:
  gap-tight: '8px'
  gap: '16px'
  panel: '20px'
  gutter: '20px'
  gutter-wide: '40px'
  section: '32px'
components:
  button-primary:
    backgroundColor: '{colors.plate}'
    textColor: '{colors.plate-ink}'
    rounded: '{rounded.md}'
    padding: '0 16px'
    height: '40px'
  button-primary-hover:
    backgroundColor: '{colors.plate-strong}'
  button-secondary:
    backgroundColor: '{colors.raised}'
    textColor: '{colors.sign-ink}'
    rounded: '{rounded.md}'
    padding: '0 16px'
    height: '40px'
  button-ghost:
    textColor: '{colors.ink-muted}'
    rounded: '{rounded.md}'
    padding: '0 16px'
    height: '40px'
  button-danger:
    textColor: '{colors.signal-red}'
    rounded: '{rounded.md}'
    padding: '0 16px'
    height: '40px'
  button-sm:
    typography: '{typography.label}'
    padding: '0 14px'
    height: '36px'
  signage-band:
    backgroundColor: '{colors.signage-black}'
    textColor: '{colors.sign-ink}'
    typography: '{typography.display}'
    padding: '32px 40px 24px'
  card:
    backgroundColor: '{colors.panel}'
    rounded: '{rounded.lg}'
    padding: '{spacing.panel}'
  badge:
    backgroundColor: '{colors.signage-black}'
    textColor: '{colors.sign-ink}'
    typography: '{typography.label}'
    rounded: '{rounded.full}'
    padding: '0 12px'
    height: '28px'
  input:
    backgroundColor: '{colors.graphite-ground}'
    textColor: '{colors.sign-ink}'
    typography: '{typography.body}'
    rounded: '{rounded.md}'
    padding: '0 12px'
    height: '40px'
  nav-item-active:
    backgroundColor: '{colors.raised}'
    textColor: '{colors.sign-ink}'
    rounded: '{rounded.md}'
    padding: '10px 12px'
  route-bullet:
    rounded: '{rounded.full}'
    size: '24px'
---

# Design System: GraphForge

## Overview

**Creative North Star: "Night Line Signage"**

GraphForge reads like transit signage at night. Dependency chains are lines, tasks are stations, and the critical path is the route you cannot miss. A black rail and black signage bands carry large off-white type over a warm graphite ground. Colour is not decoration: every hue on screen names a line, a strategy or a state.

The system rejects the category default of grey cards with one glowing accent. There is no purple, no neon, no gradient, and no drop shadow. Depth comes from tonal steps (black band, graphite ground, panel, raised control) and from 1px seams.

Tokens live in `app/assets/css/main.css` (`@theme`). Canvas-drawn surfaces cannot read CSS variables, so `GraphCanvas.vue` (`COLOR`) and `utils/strategies.ts` (`CHART_INK`) mirror the hex values. Change all three together.

**Key Characteristics:**

- Black signage bands with large white titles open every page.
- One yellow line: the critical route, drawn the same way in the strip map, canvas and charts.
- Solid round route bullets carry colour; the words beside them stay ink.
- Tabular figures everywhere a number can be compared.
- Flat and seamed: tonal layers, no shadows.

## Colors

A near-black, warm-graphite palette with off-white ink. Hue is reserved for meaning.

### Primary

- **Plate** (#f2f1ec, hover #ffffff, letters #0d0f10): the primary action, set like a sign plate. Off-white, not a hue.
- **Route Yellow** (#f2c230): the critical route only. Strip-map line, canvas route nodes and edges, zero-slack bars in charts, the `accent` badge dot, and the selected station label.

### Signals

- **Signal Red** (#f0524a): errors, cycles, destructive actions.
- **Signal Orange** (#f0883e): warnings.
- **Signal Green** (#3cbf7a): success, and the Benchmarks route bullet.
- **Signal Blue** (#4d9be6): information, and the Projects route bullet.

### Strategy lines

Each scheduling strategy keeps one colour in every chart: **Sequential** (#338ced), **FIFO** (#e76624), **Critical path first** (#00a888), **Longest task first** (#d28e05). The four were checked as a set for colour-blind separation on the panel colour (#1b1e20).

### Neutral

- **Signage Black** (#0d0f10): the rail, page header bands, the strip map, and badges.
- **Graphite Ground** (#151819): the page and input wells.
- **Panel** (#1b1e20) and **Raised** (#24282b): cards, then controls and the active nav item.
- **Seam** (#2c3134) and **Strong Seam** (#41474b): panel borders and control borders.
- **Sign Ink** (#f2f1ec), **Muted** (#b6b8b2) and **Faint** (#8b8f8a): text, then secondary text, then hints and placeholders. All three meet AA on the ground.

### Named Rules

**The One Route Rule.** Yellow means the critical route and nothing else. It is never used for focus, selection, primary actions, highlights or decoration. The route is also named ("Critical path") and drawn thicker, so colour is never the only signal.

**The Red Is Trouble Rule.** Red means errors, cycles and destructive actions. A cycle result and the critical route can be on screen together, so they never share a colour.

**The Colour Means Something Rule.** If a hue does not name a line, a strategy or a state, it does not belong. Use ink steps instead.

## Typography

**Font:** Public Sans, self-hosted (`public/fonts`, variable 100–900, latin and latin-ext subsets, `font-display: swap`). Fallbacks are `ui-sans-serif, system-ui`. Monospace is the system stack and is used only for raw graph input.

The scale is one step larger than Tailwind's default (`xs` 0.8125rem, `sm` 0.9375rem) so labels stay readable on a projector.

### Hierarchy

- **Display** (700, 1.875rem → 2.25rem from `md`, line-height 1.25, -0.02em): the page title in the signage band. Balanced wrapping.
- **Figure** (600, 1.75rem / 2.25rem, tight tracking, tabular): headline numbers in `UiStat`.
- **Wordmark** (700, 1.25rem, -0.01em): the rail only.
- **Title** (600, 1rem): card and section headings.
- **Body** (400, 0.9375rem / 1.4rem): running text, buttons and notices. Descriptions are capped at 70ch.
- **Label** (500, 0.8125rem / 1.25rem): stat labels, table heads, badges, hints and station names.

### Named Rules

**The Tabular Figures Rule.** Any number that sits beside another number (figures row, tables, stats, strip-map times) uses the `.tabular` class (`tabular-nums`).

## Layout

- **Shell:** a 15rem black rail plus the work area (`md:grid-cols-[15rem_1fr]`). Below `md` the rail becomes a top bar with a horizontally scrolling nav that fades out at the right edge.
- **Gutters:** 20px, or 40px from `md`. The signage band and strip map bleed to the gutters with negative margins.
- **Rhythm:** 32px below the header band, 20px panel padding, 16px between panels, 8px between controls.
- **Work columns:** content plus a right tool column (`lg:grid-cols-[1fr_20rem]`, `xl:grid-cols-[1fr_24rem]`). Stats use `lg:grid-cols-4`, and paired panels use `lg:grid-cols-2`.
- **Breakpoints:** Tailwind defaults `md` 768px, `lg` 1024px and `xl` 1280px.
- On the graph workspace, the strip map sits directly under the band (`-mt-8`), then the canvas, with the analysis tools on the right.

## Elevation & Depth

Flat. There are no drop shadows; the only `box-shadow` is the 2px ink ring (`ring-2`) that marks the selected strip-map station. Depth is tonal: signage black, then graphite ground, then panel, then raised. Seams are 1px, and the signage band closes with a 4px ink rule (`border-b-4 border-ink`).

**The No Shadow Rule.** Separate layers with a tonal step or a seam, never a shadow or a glow.

## Shapes

- 6px (`rounded-md`) for buttons, inputs, nav items and notices.
- 8px (`rounded-lg`) for cards, stats and skeleton panels.
- Full pills for badges, route bullets, strip-map stations, the route line, and canvas task pills.
- 4px (`rounded`) for skeleton text bars only.
- Icons are line icons on a 24-unit grid with a 2px round stroke, inlined as SVG (`UiIcon`).

## Components

**Buttons (`UiButton`).** Firm sign plates. Every variant is 40px tall with 16px padding (`sm`: 36px with 14px padding), has a 6px radius, a 1px border and semibold text.

- _Primary:_ the off-white plate. Use one per view, placed last in the actions row.
- _Secondary:_ raised fill with a strong seam. On hover the border lightens to faint ink.
- _Ghost:_ transparent with muted text. Use it for Cancel, Try again and tertiary actions.
- _Danger:_ red text with a red border at 60% opacity and a 12% red wash on hover.
- _States:_ press scales to 0.97; disabled drops to 45% opacity with no pointer events; loading shows a spinner, sets `aria-busy` and blocks clicks. Passing `to` renders a link with the same look.

**Signage band (`PageHeader`).** The page's sign. Black, bleeding to the gutters, with a 4px ink rule at the bottom. Order: breadcrumb (muted, small) → display title and optional description → actions (right, wrapping) → the `#figures` slot, a tabular row of headline numbers.

**Rail and route bullets (`layouts/default.vue`).** The wordmark plus three nav items. Each has a 24px solid round bullet holding a letter: D is ink, P is blue, B is green. The active item gets a raised fill, semibold text and `aria-current="page"`. The graph workspace keeps Projects active. A skip link leads the page.

**Critical strip (`graph/CriticalStrip.vue`, signature).** The critical path drawn as a strip map, to scale. A 10px yellow line runs to an ink terminus. Each station is a button placed at its start time, so gaps are durations. Labels sit above or below the line; a label that cannot fit is dropped and counted in a note. Below 720px the strip scrolls sideways instead of squeezing. It has loading, cycle (red icon, points to "Find cycles"), empty, and error (with "Try again") states. A selected station gets a yellow fill and an ink ring.

**Graph canvas (`graph/GraphCanvas.vue`).** Cytoscape tasks are raised pills with strong seams and 15px semibold labels. When no result is highlighted, the `route` class draws the critical route: yellow 3px borders, yellow 3.5px edges and 17px labels.

**Cards (`UiCard`) and stats (`UiStat`).** Panel fill, 1px seam and an 8px radius. The optional header has a title, a description and actions, divided by a seam. `flush` lets tables touch the panel edges. A stat is a label, a figure and a hint. A missing value shows a faint dash. Only red and green tones are allowed on figures.

**Badges (`UiBadge`).** A 28px signage-black pill with a strong seam and ink words. A small coloured dot carries the meaning. Tone `accent` maps to route yellow, so use it only for the critical route.

**Notices (`UiNotice`).** A tinted panel: 55% tone border and an 8% wash, plus a tone icon, a title in ink and muted body text. `bad` gets `role="alert"`; other tones get `role="status"`.

**Inputs.** Graphite-ground well, strong seam and 6px radius. Text inputs are 40px tall with 12px padding. Placeholders use faint ink, and hover lightens the border. Border and background transition at 150ms.

**Loading (`PageLoading`).** A skeleton in the shape of the coming page (band, then two panels) with `role="status"` and a visible label.

### Motion

Animate specific properties only, never `all`, for 150–250ms on `--ease-out` (`cubic-bezier(0.23, 1, 0.32, 1)`). Buttons press at scale 0.97; strip-map stations scale to 1.25 on hover. `prefers-reduced-motion` collapses every animation and transition to 1ms.

### Focus

**The Neutral Focus Rule.** Every interactive element uses a 2px `--color-ink` outline offset by 2px (`:focus-visible`). The caret is also ink. Focus is never yellow.

## Do's and Don'ts

### Do:

- **Do** open every page with `PageHeader`, and give every graph sub-page the full breadcrumb (Projects › project › graph › page).
- **Do** give each view one primary plate (#f2f1ec), last in the actions row.
- **Do** use route yellow (#f2c230) only for the critical route, and name or thicken it as well.
- **Do** show status: a `role="status"` skeleton while loading, and a "Try again" action on every recoverable error.
- **Do** keep Delete apart from Edit (`mr-4` gap, danger variant) and confirm it inline with a `bad` notice and a Cancel ghost button.
- **Do** put titles on headline figures and use `.tabular` on every comparable number.
- **Do** update `GraphCanvas.vue` `COLOR` and `strategies.ts` `CHART_INK` whenever a token in `main.css` changes.
- **Do** run `apps/web/tests/e2e` before changing copy. The tests match exact text such as "acyclic", "Minimum completion time:" and "No graphs yet.", along with labels, roles and `data-test` hooks.

### Don't:

- **Don't** use purple, violet, neon, gradients or glows.
- **Don't** use yellow for focus, selection, primary actions or emphasis, and don't use red for anything but errors, cycles and destructive actions.
- **Don't** add drop shadows or glows. Use a tonal step or a seam.
- **Don't** write `transition: all` or exceed 250ms on interface motion, and don't ignore reduced motion.
- **Don't** introduce raw hex values in components. Add a token to `@theme` first.
- **Don't** colour badge text. The dot carries the tone.
