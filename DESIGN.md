---
version: alpha
name: Evalia (Vercel Geist Design System)
description: Evalia adopts Vercel's Geist design language (from getdesign.md/design-md/vercel/DESIGN.md) — a stark black-on-near-white developer-platform aesthetic where a single near-black ink tone (#171717) carries every heading, primary CTA, and structural hierarchy on a #fafafa canvas with crisp 1px #ebebeb hairline borders. Geist Sans drives tightly-tracked weight-600 display type, Geist Mono labels uppercase technical eyebrows and code, pill-shaped black buttons mark marketing CTAs while tight 6px square buttons handle app and navigation chrome, and multi-stop mesh gradients remain strictly confined to hero surfaces.

colors:
  primary: "#171717"
  on-primary: "#ffffff"
  ink: "#171717"
  body: "#4d4d4d"
  mute: "#8f8f8f"
  faint: "#a1a1a1"
  hairline: "#ebebeb"
  hairline-soft: "#f2f2f2"
  canvas: "#fafafa"
  canvas-elevated: "#ffffff"
  link: "#0070f3"
  link-deep: "#0761d1"
  link-soft: "#d3e5ff"
  error: "#ee0000"
  error-deep: "#c50000"
  error-soft: "#ffe5e5"
  warning: "#f5a623"
  warning-soft: "#ffefcf"
  warning-deep: "#ab570a"
  violet: "#7928ca"
  violet-soft: "#d8ccf1"
  cyan: "#50e3c2"
  cyan-deep: "#0b7a64"
  cyan-soft: "#aaffec"
  pink: "#ff0080"
  magenta: "#eb367f"
  gradient-develop-start: "#007cf0"
  gradient-develop-end: "#00dfd8"
  gradient-preview-start: "#7928ca"
  gradient-preview-end: "#ff0080"
  gradient-ship-start: "#ff4d4d"
  gradient-ship-end: "#f9cb28"

typography:
  display-xl:
    fontFamily: Geist, "Noto Sans SC", Arial, sans-serif
    fontSize: 48px
    fontWeight: 600
    lineHeight: 48px
    letterSpacing: -2.4px
  heading-lg:
    fontFamily: Geist, "Noto Sans SC", Arial, sans-serif
    fontSize: 32px
    fontWeight: 600
    lineHeight: 40px
    letterSpacing: -1.28px
  heading-md:
    fontFamily: Geist, "Noto Sans SC", Arial, sans-serif
    fontSize: 20px
    fontWeight: 600
    lineHeight: 28px
    letterSpacing: -0.4px
  label-sm:
    fontFamily: Geist, "Noto Sans SC", Arial, sans-serif
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: -0.28px
  mono-eyebrow:
    fontFamily: Geist Mono, ui-monospace, SFMono-Regular, Menlo, monospace
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0
  body-lg:
    fontFamily: Geist, "Noto Sans SC", Arial, sans-serif
    fontSize: 16px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0
  body-md:
    fontFamily: Geist, "Noto Sans SC", Arial, sans-serif
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0
  body-sm:
    fontFamily: Geist, "Noto Sans SC", Arial, sans-serif
    fontSize: 12px
    fontWeight: 400
    lineHeight: 16px
    letterSpacing: 0
  button-lg:
    fontFamily: Geist, "Noto Sans SC", Arial, sans-serif
    fontSize: 16px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: 0
  button-md:
    fontFamily: Geist, "Noto Sans SC", Arial, sans-serif
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: 0
  code:
    fontFamily: Geist Mono, ui-monospace, SFMono-Regular, Menlo, monospace
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0

rounded:
  none: 0px
  sm: 6px
  md: 12px
  lg: 16px
  pill-category: 64px
  pill: 100px
  full: 9999px

spacing:
  xxs: 4px
  xs: 8px
  sm: 12px
  md: 16px
  lg: 24px
  xl: 32px
  2xl: 40px
  3xl: 64px
  4xl: 96px
  section: 128px

components:
  nav-bar:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.body}"
    typography: "{typography.body-md}"
    borderColor: "{colors.hairline}"
    padding: "{spacing.sm} {spacing.lg}"
  nav-link:
    textColor: "{colors.body}"
    typography: "{typography.body-md}"
    rounded: "{rounded.full}"
    padding: "{spacing.xs} {spacing.sm}"
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    typography: "{typography.button-lg}"
    rounded: "{rounded.pill}"
    padding: "0px 14px"
  button-secondary:
    backgroundColor: "{colors.canvas-elevated}"
    textColor: "{colors.ink}"
    typography: "{typography.button-lg}"
    rounded: "{rounded.pill}"
    padding: "0px 14px"
  button-primary-sm:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    typography: "{typography.button-md}"
    rounded: "{rounded.sm}"
    padding: "0px 12px"
  button-ghost-sm:
    backgroundColor: "{colors.canvas-elevated}"
    textColor: "{colors.ink}"
    borderColor: "{colors.hairline}"
    typography: "{typography.button-md}"
    rounded: "{rounded.sm}"
    padding: "0px 12px"
  button-category-pill:
    backgroundColor: "{colors.canvas-elevated}"
    textColor: "{colors.ink}"
    typography: "{typography.button-md}"
    rounded: "{rounded.pill-category}"
    padding: "0px 16px"
  button-icon-circular:
    backgroundColor: "{colors.canvas-elevated}"
    textColor: "{colors.ink}"
    borderColor: "{colors.hairline}"
    typography: "{typography.body-lg}"
    rounded: "{rounded.full}"
    padding: "0px"
  text-input:
    backgroundColor: "{colors.canvas-elevated}"
    textColor: "{colors.ink}"
    borderColor: "{colors.hairline}"
    typography: "{typography.body-md}"
    rounded: "{rounded.sm}"
    padding: "{spacing.xs} {spacing.sm}"
  feature-card:
    backgroundColor: "{colors.canvas-elevated}"
    textColor: "{colors.ink}"
    borderColor: "{colors.hairline}"
    typography: "{typography.body-md}"
    rounded: "{rounded.md}"
    padding: "{spacing.lg}"
  feature-card-elevated:
    backgroundColor: "{colors.canvas-elevated}"
    textColor: "{colors.ink}"
    borderColor: "{colors.hairline}"
    typography: "{typography.body-md}"
    rounded: "{rounded.md}"
    padding: "{spacing.lg}"
  code-block:
    backgroundColor: "{colors.canvas-elevated}"
    textColor: "{colors.ink}"
    borderColor: "{colors.hairline}"
    typography: "{typography.code}"
    rounded: "{rounded.md}"
    padding: "{spacing.md}"
  concept-tree-row:
    textColor: "{colors.body}"
    typography: "{typography.body-md}"
    rounded: "{rounded.sm}"
    padding: "0px {spacing.xs}"
  practice-card:
    backgroundColor: "{colors.canvas-elevated}"
    textColor: "{colors.ink}"
    borderColor: "{colors.hairline}"
    typography: "{typography.body-lg}"
    rounded: "{rounded.md}"
    padding: "{spacing.xl}"
  exam-timer:
    backgroundColor: "{colors.canvas-elevated}"
    textColor: "{colors.ink}"
    borderColor: "{colors.hairline}"
    typography: "{typography.code}"
    rounded: "{rounded.sm}"
    padding: "0px {spacing.sm}"
---

## Overview

Evalia directly adopts Vercel's **Geist** design system (`https://getdesign.md/design-md/vercel/DESIGN.md`) — an exercise in subtraction and technical clarity. The workspace is a near-white sheet (`{colors.canvas}` — `#fafafa`) carrying near-black ink (`{colors.ink}` — `#171717`), and almost nothing else competes. Headings, body copy, primary buttons, and the thin `1px` borders (`{colors.hairline}` — `#ebebeb`) that define every card, concept tree panel, practice card, and exam room all draw from the same ink-and-grey ladder.

Typography does the heavy lifting. **Geist Sans** sets display and section headings in tightly-tracked weight `600` (`-2.4px` at display scale, `-1.28px` at `32px` section headings), and **Geist Mono** appears as small uppercase eyebrows (`{typography.mono-eyebrow}`) labeling technical sections, metadata, FSRS intervals, and exam timers. Buttons split strictly into two shapes by context: rounded black **pills** (`{rounded.pill}` — `100px`) for marketing/hero CTAs, and tight `6px` squares (`{rounded.sm}`) for all in-app navigation, forms, and study controls.

**Key Characteristics:**
- A single near-black ink (`{colors.ink}` `#171717`) carries headings, primary CTAs, and active signals on a near-white canvas (`{colors.canvas}` `#fafafa`) with near-zero chromatic chrome.
- Dark mode inverts cleanly to Vercel Geist Dark (`#0a0a0a` canvas, `#111111` elevated surface, `#262626` hairline, `#ededed` ink, `#ffffff` primary fill).
- Two button shapes by context: rounded black **pills** (`{rounded.pill}`) for landing/hero CTAs, tight `6px` squares (`{rounded.sm}`) for nav and in-app controls.
- Geist Sans for tightly-tracked display type (`-2.4px` / `-1.28px` / `-0.4px`), Geist Mono for uppercase technical eyebrows, code, and `tabular-nums` counters.
- Hairline-bordered white cards (`{colors.hairline}` on `{colors.canvas-elevated}`) in precise grids; depth via `1px` border + whisper shadow, never heavy elevation.
- Evalia's 5-state Mastery & FSRS semantics map strictly onto Vercel's named semantic accents (`link` blue, `violet`, `warning` amber, `cyan`, `error` red) without introducing foreign palettes.

---

## Colors

### Brand & Accent
- **Ink** (`{colors.primary}` / `{colors.ink}` — `#171717`): primary headings, solid primary CTA fill, wordmark, highest text tier. Paired with `{colors.on-primary}` (`#ffffff`).
- **Vercel Blue** (`{colors.link}` — `#0070f3`): inline links, active focus rings, practicing state, positive highlight. Deep `{colors.link-deep}` (`#0761d1`), soft wash `{colors.link-soft}` (`#d3e5ff`).
- **Violet** (`{colors.violet}` — `#7928ca`, soft `{colors.violet-soft}` `#d8ccf1`), **Cyan** (`{colors.cyan}` — `#50e3c2`, deep `#0b7a64`, soft `{colors.cyan-soft}` `#aaffec`), **Pink** (`{colors.pink}` — `#ff0080`): used sparingly for semantic badges, illustration accents, and hero mesh stops — never as full chrome fills.

### Surface & Text Ladder
- **Canvas** (`{colors.canvas}` — `#fafafa` / Dark `#0a0a0a`): default workspace sheet.
- **Elevated** (`{colors.canvas-elevated}` — `#ffffff` / Dark `#111111`): cards, inputs, drawers, practice & exam stages.
- **Hairline-Soft** (`{colors.hairline-soft}` — `#f2f2f2` / Dark `#1a1a1a`): subtle hover fills, segmented wells, inset code/rubric blocks.
- **Text Ladder**: `{colors.ink}` (`#171717`) → `{colors.body}` (`#4d4d4d`) → `{colors.mute}` (`#8f8f8f`) → `{colors.faint}` (`#a1a1a1`).
- **Hairline Border** (`{colors.hairline}` — `#ebebeb` / Dark `#262626`): structural `1px` workhorse on every card, input, and divider.

### Evalia Mastery & FSRS Semantic Mapping (Using Exact Vercel Tokens)

| Domain State | Light FG / Soft Wash | Dark FG / Soft Wash | Vercel Token Origin |
| :--- | :--- | :--- | :--- |
| `unstarted` | `#8f8f8f` / `#f2f2f2` | `#737373` / `#1f1f1f` | `mute` / `hairline-soft` |
| `learning` · FSRS `Hard` · Exam `< 5m` | `#ab570a` / `#ffefcf` | `#f5a623` / `#2e2009` | `warning-deep` / `warning-soft` |
| `practicing` · FSRS `Easy` | `#7928ca` / `#d8ccf1` | `#b87cff` / `#25153a` | `violet` / `violet-soft` |
| `mastered` · FSRS `Good` · Correct | `#0070f3` / `#d3e5ff` | `#3291ff` / `#0c2340` | `link` / `link-soft` |
| `at_risk` · FSRS `Again` · Error · Exam `< 1m` | `#c50000` / `#ffe5e5` | `#ff5555` / `#331010` | `error-deep` / `error-soft` |

---

## Typography

### Font Family
- **Primary Sans**: `Geist`, `"Noto Sans SC"`, `"PingFang SC"`, `Arial`, `sans-serif`
- **Monospace**: `Geist Mono`, `ui-monospace`, `SFMono-Regular`, `Menlo`, `monospace`
- **No Serif Face**: All headings, lessons, and UI stay crisp geometric-humanist sans (`Geist`), with `Geist Mono` reserved strictly for code blocks, `<kbd>` caps, `tabular-nums` timers/scores, and uppercase technical section eyebrows.

### Hierarchy

| Token | Size | Weight | Line Height | Letter Spacing | Use |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `{typography.display-xl}` | `48px` | `600` | `48px` | `-2.4px` | Hero / landing display headline |
| `{typography.heading-lg}` | `32px` | `600` | `40px` | `-1.28px` | Page headings (Today, Settings, Lesson H1) |
| `{typography.heading-md}` | `20px` | `600` | `28px` | `-0.4px` | Card / section headings, Lesson H2 |
| `{typography.label-sm}` | `14px` | `500` | `20px` | `-0.28px` | Strong labels, active nav emphasis |
| `{typography.mono-eyebrow}` | `12px` | `500` | `16px` | `0` | Uppercase Geist Mono section eyebrows |
| `{typography.body-lg}` | `16px` | `400` | `24px` | `0` | Lead copy, lesson prose, question stems |
| `{typography.body-md}` | `14px` | `400` | `20px` | `0` | Default UI body, nav links, tree rows, inputs |
| `{typography.body-sm}` | `12px` | `400` | `16px` | `0` | Captions, metadata, citation pills |
| `{typography.button-lg}` | `16px` | `500` | `20px` | `0` | Marketing pill CTA labels |
| `{typography.button-md}` | `14px` | `500` | `20px` | `0` | In-app `6px` square button labels |
| `{typography.code}` | `14px` | `400` | `20px` | `0` | Code blocks, inline code, timers (Geist Mono) |

### Principles
- Tight negative tracking scales with size (`-2.4px` → `-1.28px` → `-0.4px`). Body sits at neutral `0`.
- Weights are strictly `400` (body), `500` (buttons/labels/mono-eyebrow), and `600` (headings). No light/black weights.
- All scores, percentages, FSRS intervals, and exam timers enforce `font-variant-numeric: tabular-nums`.

---

## Layout

### Spacing System
- **Base unit**: `4px` (`4 / 8 / 12 / 16 / 24 / 32 / 40 / 64 / 96 / 128px`).
- **Standard App Container**: Centered `max-width: 1200px` with `24px–32px` gutters; card interiors sit at `24px` (`{spacing.lg}`).
- **Study Workspace (Tri-Pane)**: Left Concept Tree (`272px`, resizable `220px–360px`) + Center Lesson Canvas (`flex: 1`, prose constrained to `68ch`) + Right Context AI Tutor (`360px`, collapsible).
- **Focus Stage (Practice & Exam)**: Zero sidebar chrome, `48px` minimal hairline top bar, centered `720px` working stage.

### Responsive Breakpoints

| Name | Width | Key Changes |
| :--- | :--- | :--- |
| Mobile | `<= 640px` | Single-column stacks; sidebar moves to drawer; pill/primary buttons expand; FSRS 4-key bar pins to bottom safe area |
| Tablet | `<= 768px` | 2-up card grids; condensed top bar |
| Laptop | `<= 1279px` | Tri-pane collapses AI Tutor drawer into right-hand overlay (`z-index: 40`) |
| Desktop | `>= 1280px` | Full tri-pane Study Workspace and centered `1200px` container |

---

## Elevation & Depth

| Level | Treatment | Use |
| :--- | :--- | :--- |
| **0 — Flat** | `1px solid var(--border-hairline)`, no shadow | Default feature cards, inputs, dividers, sidebars |
| **1 — Whisper** | `1px solid var(--border-hairline)` + `0px 1px 1px rgba(0, 0, 0, 0.04)` | Lightly-raised cards, secondary buttons |
| **2 — Floating** | `1px solid var(--border-hairline)` + `0px 2px 2px rgba(0, 0, 0, 0.04), 0px 8px 16px -4px rgba(0, 0, 0, 0.06)` | Active practice stage, popovers, citation previews, job toasts, modals |

---

## Shapes

| Token | Value | Use |
| :--- | :--- | :--- |
| `{rounded.none}` | `0px` | Full-bleed bands, hairlines |
| `{rounded.sm}` | `6px` | **All in-app buttons**, inputs, tree rows, badges, exam timer, palette cells |
| `{rounded.md}` | `12px` | Feature cards, practice cards, code blocks, popovers |
| `{rounded.lg}` | `16px` | Dialogs, command palette (`Cmd+K`), large summary panels |
| `{rounded.pill-category}` | `64px` | Category-tab pills |
| `{rounded.pill}` | `100px` | Marketing / hero CTAs only |
| `{rounded.full}` | `9999px` | Circular icon buttons, avatars, mastery dots, nav ghost links |

---

## Components (Pinned CSS Specifications)

Every core component is pinned below with copy-ready CSS referencing Vercel Geist tokens. Implementation in `apps/web/src/app/globals.css` must preserve these exact rules.

### 1. Root Design Tokens (`globals.css`)

```css
:root {
  /* Vercel Geist Colors (Light) */
  --color-primary: #171717;
  --color-on-primary: #ffffff;
  --color-ink: #171717;
  --color-body: #4d4d4d;
  --color-mute: #8f8f8f;
  --color-faint: #a1a1a1;
  --color-hairline: #ebebeb;
  --color-hairline-strong: #d4d4d4;
  --color-hairline-soft: #f2f2f2;
  --color-canvas: #fafafa;
  --color-canvas-elevated: #ffffff;

  --color-link: #0070f3;
  --color-link-deep: #0761d1;
  --color-link-soft: #d3e5ff;
  --color-error: #ee0000;
  --color-error-deep: #c50000;
  --color-error-soft: #ffe5e5;
  --color-warning: #f5a623;
  --color-warning-soft: #ffefcf;
  --color-warning-deep: #ab570a;
  --color-violet: #7928ca;
  --color-violet-soft: #d8ccf1;
  --color-cyan: #50e3c2;
  --color-cyan-soft: #aaffec;

  /* Mastery & FSRS Semantics */
  --status-unstarted: #8f8f8f;
  --status-unstarted-bg: #f2f2f2;
  --status-learning: #ab570a;
  --status-learning-bg: #ffefcf;
  --status-practicing: #7928ca;
  --status-practicing-bg: #d8ccf1;
  --status-mastered: #0070f3;
  --status-mastered-bg: #d3e5ff;
  --status-at-risk: #c50000;
  --status-at-risk-bg: #ffe5e5;

  /* Typography */
  --font-sans: "Geist", "Inter", "Noto Sans SC", "PingFang SC", Arial, sans-serif;
  --font-mono: "Geist Mono", "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace;

  /* Radius */
  --rounded-none: 0px;
  --rounded-sm: 6px;
  --rounded-md: 12px;
  --rounded-lg: 16px;
  --rounded-pill-category: 64px;
  --rounded-pill: 100px;
  --rounded-full: 9999px;

  /* Elevation */
  --shadow-whisper: 0px 1px 1px rgba(0, 0, 0, 0.04);
  --shadow-floating: 0px 2px 2px rgba(0, 0, 0, 0.04), 0px 8px 16px -4px rgba(0, 0, 0, 0.06);

  /* Motion */
  --ease-geist: cubic-bezier(0.2, 0, 0, 1);
  --duration-fast: 140ms;
  --duration-panel: 200ms;
}

.dark {
  --color-primary: #ffffff;
  --color-on-primary: #0a0a0a;
  --color-ink: #ededed;
  --color-body: #a1a1a1;
  --color-mute: #737373;
  --color-faint: #525252;
  --color-hairline: #262626;
  --color-hairline-strong: #404040;
  --color-hairline-soft: #1a1a1a;
  --color-canvas: #0a0a0a;
  --color-canvas-elevated: #111111;

  --color-link: #3291ff;
  --color-link-deep: #0070f3;
  --color-link-soft: #0c2340;
  --color-error: #ff5555;
  --color-error-deep: #ee0000;
  --color-error-soft: #331010;
  --color-warning: #f5a623;
  --color-warning-soft: #2e2009;
  --color-warning-deep: #f7b955;
  --color-violet: #b87cff;
  --color-violet-soft: #25153a;

  --status-unstarted: #737373;
  --status-unstarted-bg: #1f1f1f;
  --status-learning: #f5a623;
  --status-learning-bg: #2e2009;
  --status-practicing: #b87cff;
  --status-practicing-bg: #25153a;
  --status-mastered: #3291ff;
  --status-mastered-bg: #0c2340;
  --status-at-risk: #ff5555;
  --status-at-risk-bg: #331010;

  --shadow-whisper: 0px 1px 1px rgba(0, 0, 0, 0.3);
  --shadow-floating: 0px 2px 4px rgba(0, 0, 0, 0.4), 0px 12px 24px -6px rgba(0, 0, 0, 0.6);
}
```

### 2. Typography Helpers & Mono Eyebrow

```css
.type-display-xl {
  font-family: var(--font-sans);
  font-size: 48px;
  font-weight: 600;
  line-height: 48px;
  letter-spacing: -2.4px;
  color: var(--color-ink);
}

.type-heading-lg {
  font-family: var(--font-sans);
  font-size: 32px;
  font-weight: 600;
  line-height: 40px;
  letter-spacing: -1.28px;
  color: var(--color-ink);
}

.type-heading-md {
  font-family: var(--font-sans);
  font-size: 20px;
  font-weight: 600;
  line-height: 28px;
  letter-spacing: -0.4px;
  color: var(--color-ink);
}

.type-mono-eyebrow {
  font-family: var(--font-mono);
  font-size: 12px;
  font-weight: 500;
  line-height: 16px;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--color-mute);
}

.tabular-nums {
  font-variant-numeric: tabular-nums;
  font-feature-settings: "tnum" 1;
}
```

### 3. Buttons (Bimodal: `100px` Pill for Marketing vs `6px` Square for App Chrome)

```css
.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  height: 36px;
  padding: 0 12px;
  border-radius: var(--rounded-sm); /* 6px in-app square */
  border: 1px solid transparent;
  font-family: var(--font-sans);
  font-size: 14px;
  font-weight: 500;
  line-height: 20px;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color var(--duration-fast) var(--ease-geist),
              border-color var(--duration-fast) var(--ease-geist),
              color var(--duration-fast) var(--ease-geist);
}

.btn:focus-visible {
  outline: 2px solid var(--color-link);
  outline-offset: 2px;
}

.btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
  pointer-events: none;
}

/* Marketing Pill CTAs */
.btn-pill {
  height: 44px;
  padding: 0 18px;
  border-radius: var(--rounded-pill);
  font-size: 16px;
}

.btn-sm {
  height: 32px;
  padding: 0 10px;
  font-size: 13px;
}

/* Primary solid near-black ink */
.btn-primary {
  background: var(--color-primary);
  color: var(--color-on-primary);
}
.btn-primary:hover {
  opacity: 0.88;
}

/* Secondary / Ghost 1px hairline */
.btn-secondary {
  background: var(--color-canvas-elevated);
  color: var(--color-ink);
  border-color: var(--color-hairline);
  box-shadow: var(--shadow-whisper);
}
.btn-secondary:hover {
  background: var(--color-hairline-soft);
  border-color: var(--color-hairline-strong);
}

.btn-ghost {
  background: transparent;
  color: var(--color-body);
}
.btn-ghost:hover {
  background: var(--color-hairline-soft);
  color: var(--color-ink);
}

.btn-icon-circular {
  width: 32px;
  height: 32px;
  padding: 0;
  border-radius: var(--rounded-full);
  background: var(--color-canvas-elevated);
  color: var(--color-ink);
  border: 1px solid var(--color-hairline);
}
.btn-icon-circular:hover {
  background: var(--color-hairline-soft);
  border-color: var(--color-hairline-strong);
}

.btn-danger {
  background: var(--color-canvas-elevated);
  color: var(--color-error-deep);
  border-color: var(--color-hairline);
}
.btn-danger:hover {
  background: var(--color-error-soft);
  border-color: var(--color-error);
}
```

### 4. Cards, Inputs & Segmented Controls

```css
.feature-card {
  background: var(--color-canvas-elevated);
  color: var(--color-ink);
  border: 1px solid var(--color-hairline);
  border-radius: var(--rounded-md); /* 12px */
  padding: 24px;
}

.feature-card-elevated {
  background: var(--color-canvas-elevated);
  color: var(--color-ink);
  border: 1px solid var(--color-hairline);
  border-radius: var(--rounded-md);
  padding: 24px;
  box-shadow: var(--shadow-floating);
}

.input,
.select,
.textarea {
  width: 100%;
  background: var(--color-canvas-elevated);
  color: var(--color-ink);
  border: 1px solid var(--color-hairline);
  border-radius: var(--rounded-sm); /* 6px */
  font-family: var(--font-sans);
  font-size: 14px;
  line-height: 20px;
  transition: border-color var(--duration-fast) var(--ease-geist),
              box-shadow var(--duration-fast) var(--ease-geist);
}

.input,
.select {
  height: 36px;
  padding: 0 12px;
}

.textarea {
  min-height: 112px;
  padding: 10px 12px;
  resize: vertical;
}

.input::placeholder,
.textarea::placeholder {
  color: var(--color-faint);
}

.input:focus,
.select:focus,
.textarea:focus {
  outline: none;
  border-color: var(--color-ink);
  box-shadow: 0 0 0 3px var(--color-hairline-soft);
}

.segmented-control {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 3px;
  background: var(--color-hairline-soft);
  border: 1px solid var(--color-hairline);
  border-radius: var(--rounded-sm);
}

.segmented-item {
  height: 28px;
  padding: 0 12px;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--color-body);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
}

.segmented-item[data-state="active"] {
  background: var(--color-canvas-elevated);
  color: var(--color-ink);
  box-shadow: var(--shadow-whisper);
}
```

### 5. Navigation Chrome & Layout Shells

```css
.shell-app {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  min-height: 100dvh;
  background: var(--color-canvas);
}

.shell-app-main {
  width: 100%;
  max-width: 1200px;
  margin: 0 auto;
  padding: 32px 24px 64px;
}

.top-header {
  height: 52px;
  padding: 0 24px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  background: var(--color-canvas);
  border-bottom: 1px solid var(--color-hairline);
  position: sticky;
  top: 0;
  z-index: 20;
}

.app-sidebar {
  width: 240px;
  height: 100dvh;
  position: sticky;
  top: 0;
  display: flex;
  flex-direction: column;
  padding: 12px 10px;
  background: var(--color-canvas);
  border-right: 1px solid var(--color-hairline);
  transition: width var(--duration-panel) var(--ease-geist);
}

.app-sidebar[data-collapsed="true"] {
  width: 56px;
  padding: 12px 8px;
}

.nav-item {
  height: 34px;
  padding: 0 10px;
  display: flex;
  align-items: center;
  gap: 10px;
  border-radius: var(--rounded-sm);
  color: var(--color-body);
  font-size: 14px;
  font-weight: 400;
  text-decoration: none;
  transition: background-color var(--duration-fast) var(--ease-geist),
              color var(--duration-fast) var(--ease-geist);
}
.nav-item:hover {
  background: var(--color-hairline-soft);
  color: var(--color-ink);
}
.nav-item[data-active="true"] {
  background: var(--color-canvas-elevated);
  color: var(--color-ink);
  font-weight: 500;
  border: 1px solid var(--color-hairline);
  box-shadow: var(--shadow-whisper);
}

/* Tri-Pane Study Workspace & Focus Stage */
.shell-study {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  height: calc(100dvh - 52px);
  overflow: hidden;
  background: var(--color-canvas);
}

.shell-study-canvas {
  height: 100%;
  overflow-y: auto;
  padding: 32px 40px 80px;
  display: flex;
  justify-content: center;
}

.shell-focus {
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
  background: var(--color-canvas);
}
```

### 6. Evalia Domain Components (Tree, Prose, Citations, AI Tutor, FSRS Runner, Exam Room)

```css
/* Mastery Dots & Badges */
.mastery-dot {
  width: 8px;
  height: 8px;
  border-radius: var(--rounded-full);
  flex-shrink: 0;
}
.mastery-dot[data-status="unstarted"]  { background: var(--status-unstarted); }
.mastery-dot[data-status="learning"]   { background: var(--status-learning); }
.mastery-dot[data-status="practicing"] { background: var(--status-practicing); }
.mastery-dot[data-status="mastered"]   { background: var(--status-mastered); }
.mastery-dot[data-status="at_risk"]    { background: var(--status-at-risk); }

.badge-mastery {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 22px;
  padding: 0 8px;
  border-radius: var(--rounded-full);
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}
.badge-mastery[data-status="unstarted"]  { color: var(--status-unstarted);  background: var(--status-unstarted-bg); }
.badge-mastery[data-status="learning"]   { color: var(--status-learning);   background: var(--status-learning-bg); }
.badge-mastery[data-status="practicing"] { color: var(--status-practicing); background: var(--status-practicing-bg); }
.badge-mastery[data-status="mastered"]   { color: var(--status-mastered);   background: var(--status-mastered-bg); }
.badge-mastery[data-status="at_risk"]    { color: var(--status-at-risk);    background: var(--status-at-risk-bg); }

/* Knowledge Concept Tree */
.concept-tree-pane {
  width: 272px;
  min-width: 220px;
  max-width: 360px;
  height: 100%;
  overflow-y: auto;
  padding: 12px 8px;
  background: var(--color-canvas);
  border-right: 1px solid var(--color-hairline);
}

.tree-row {
  height: 32px;
  padding: 0 8px;
  padding-left: calc(8px + var(--depth, 0) * 16px);
  display: flex;
  align-items: center;
  gap: 8px;
  border-radius: var(--rounded-sm);
  color: var(--color-body);
  font-size: 13px;
  cursor: pointer;
}
.tree-row:hover { background: var(--color-hairline-soft); color: var(--color-ink); }
.tree-row[data-active="true"] {
  background: var(--color-canvas-elevated);
  color: var(--color-ink);
  font-weight: 500;
  border: 1px solid var(--color-hairline);
}

/* Lesson Prose & Citation Pill */
.evalia-prose {
  max-width: 68ch;
  font-size: 15.5px;
  line-height: 1.72;
  color: var(--color-ink);
}
.evalia-prose pre {
  background: var(--color-canvas-elevated);
  border: 1px solid var(--color-hairline);
  border-radius: var(--rounded-md);
  padding: 16px;
  font-family: var(--font-mono);
  font-size: 13.5px;
  overflow-x: auto;
}
.citation-pill {
  display: inline-flex;
  align-items: center;
  height: 20px;
  padding: 0 6px;
  border-radius: 4px;
  background: var(--color-link-soft);
  color: var(--color-link-deep);
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
}

/* Context AI Tutor (Document-Stream, No Chat Bubbles) */
.tutor-drawer {
  width: 360px;
  height: 100%;
  display: flex;
  flex-direction: column;
  background: var(--color-canvas-elevated);
  border-left: 1px solid var(--color-hairline);
}
.tutor-msg-user {
  padding: 10px 12px;
  background: var(--color-hairline-soft);
  border: 1px solid var(--color-hairline);
  border-radius: var(--rounded-sm);
  font-size: 14px;
  color: var(--color-ink);
}
.tutor-msg-assistant {
  padding-left: 12px;
  border-left: 2px solid var(--color-hairline-strong);
  font-size: 14px;
  line-height: 1.65;
  color: var(--color-ink);
}

/* FSRS Practice Runner & 4-Key Rating Bar */
.practice-card {
  width: 100%;
  max-width: 720px;
  margin: 0 auto;
  background: var(--color-canvas-elevated);
  border: 1px solid var(--color-hairline);
  border-radius: var(--rounded-md);
  padding: 28px 32px;
  box-shadow: var(--shadow-floating);
}

.choice-option {
  width: 100%;
  min-height: 44px;
  padding: 10px 14px;
  display: flex;
  align-items: flex-start;
  gap: 12px;
  background: var(--color-canvas-elevated);
  border: 1px solid var(--color-hairline);
  border-radius: var(--rounded-sm);
  color: var(--color-ink);
  font-size: 14px;
  cursor: pointer;
}
.choice-option:hover { border-color: var(--color-hairline-strong); background: var(--color-canvas); }
.choice-option[data-state="selected"] { border-color: var(--color-ink); background: var(--color-hairline-soft); }
.choice-option[data-state="correct"]  { border-color: var(--color-link); background: var(--color-link-soft); }
.choice-option[data-state="wrong"]    { border-color: var(--color-error); background: var(--color-error-soft); }

.fsrs-rating-bar {
  position: sticky;
  bottom: 0;
  padding: 12px 16px calc(12px + env(safe-area-inset-bottom));
  background: var(--color-canvas);
  border-top: 1px solid var(--color-hairline);
}
.fsrs-rating-grid {
  max-width: 720px;
  margin: 0 auto;
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
}
.fsrs-btn {
  height: 52px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  background: var(--color-canvas-elevated);
  border: 1px solid var(--color-hairline);
  border-radius: var(--rounded-sm);
  font-variant-numeric: tabular-nums;
  cursor: pointer;
}
.fsrs-btn[data-rating="again"] { color: var(--status-at-risk); }
.fsrs-btn[data-rating="hard"]  { color: var(--status-learning); }
.fsrs-btn[data-rating="good"]  { color: var(--status-mastered); }
.fsrs-btn[data-rating="easy"]  { color: var(--status-practicing); }

/* Exam Room Timer & Question Palette */
.exam-timer {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 12px;
  border-radius: var(--rounded-sm);
  border: 1px solid var(--color-hairline);
  background: var(--color-canvas-elevated);
  font-family: var(--font-mono);
  font-size: 14px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  color: var(--color-ink);
}
.exam-timer[data-urgency="warn"]     { color: var(--status-learning); background: var(--status-learning-bg); border-color: var(--color-warning); }
.exam-timer[data-urgency="critical"] { color: var(--status-at-risk);  background: var(--status-at-risk-bg);  border-color: var(--color-error); }

.palette-cell {
  width: 36px;
  height: 36px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--rounded-sm);
  border: 1px solid var(--color-hairline);
  background: var(--color-canvas-elevated);
  font-family: var(--font-mono);
  font-size: 13px;
  color: var(--color-body);
  cursor: pointer;
}
.palette-cell[data-current="true"] {
  background: var(--color-primary);
  color: var(--color-on-primary);
  border-color: var(--color-primary);
}
```

---

## Do's and Don'ts

### Do
- Keep the canvas near-white (`#fafafa`) and let near-black ink (`#171717`) carry headings, primary CTAs, and structure — the system is a crisp black-and-white duet.
- Use `6px` square buttons (`{rounded.sm}`) for all in-app navigation, settings, practice, and exam chrome; reserve `100px` black pills (`{rounded.pill}`) strictly for marketing/hero CTAs.
- Define cards, inputs, and panels with a `1px` hairline (`#ebebeb` / Dark `#262626`) before reaching for any shadow.
- Set headings in **Geist Sans 600** with tight negative letter-spacing (`-1.28px` at `32px`, `-0.4px` at `20px`); label technical sections with uppercase **Geist Mono** eyebrows (`12px`).
- Step the grey text ladder deliberately: `#171717` (`ink`) → `#4d4d4d` (`body`) → `#8f8f8f` (`mute`) → `#a1a1a1` (`faint`).

### Don't
- Don't fill large chrome surfaces with accent colors — blue/violet/amber/red stay confined to links, focus rings, semantic badges, and hero mesh accents.
- Don't mix serif fonts or heavy warm-paper/editorial chrome into the Geist system.
- Don't pile on heavy drop shadows — default flat hairline, whisper micro-shadow at rest, soft layered shadow only when floating.
- Don't set body copy in pure `#000000` on light canvas — use `#171717` for ink and `#4d4d4d` for body.
- Don't loosen display tracking or add gamified clutter (confetti, XP popups, cartoonish chat bubbles).
