---
name: Pipeline Desk
description: A light, dense work app (CRM, inventory, admin). A dark ink shell, a cool desk with white panels, one cobalt, one cobalt tile for what needs attention, trends beside every number.
colors:
  desk: "#F1F3F6"
  panel: "#FBFCFD"
  raise: "#E7EBF1"
  text: "#161B26"
  text-muted: "#525B6B"
  ink: "#141A2B"
  ink-raise: "#252E47"
  on-ink: "#EEF1F8"
  ink-muted: "#C9D0DE"
  brand: "#2440B0"
  on-brand: "#F7F9FF"
  brand-soft: "#E3E8F8"
  won: "#135A37"
  won-soft: "#E3F1E8"
  lost: "#8A1E12"
  lost-soft: "#F8E4E1"
  risk: "#6B4600"
  risk-soft: "#F6ECD6"
  rule: "#DCE1E8"
typography:
  display: { fontFamily: Manrope, fontWeight: 800, fontSize: 1.875rem, letterSpacing: "-0.025em" }
  body: { fontFamily: Inter, fontSize: 0.9375rem, lineHeight: 1.45 }
  number: { fontFamily: Manrope, fontWeight: 700, fontSize: 2rem, letterSpacing: "-0.03em", fontVariantNumeric: tabular-nums }
  time: { fontFamily: Roboto Mono, fontWeight: 500, fontSize: 0.8125rem }
rounded: { sm: 6px, md: 10px, pill: 999px }
spacing: { 1: 4px, 2: 8px, 3: 12px, 4: 16px, 5: 24px, 6: 32px }
components:
  button: { backgroundColor: "{colors.brand}", textColor: "{colors.on-brand}", rounded: "{rounded.sm}", minHeight: "40px, 44px on phones" }
  button-hover: { backgroundColor: "{colors.text}" }
  shell: { backgroundColor: "{colors.ink}", textColor: "{colors.ink-muted}", width: 232px }
  nav-current: { backgroundColor: "{colors.ink-raise}", textColor: "{colors.on-ink}", marker: "inset 3px 0 0 {colors.on-ink}" }
  panel: { backgroundColor: "{colors.panel}", rounded: "{rounded.md}", border: none }
  kpi-strip: { backgroundColor: "{colors.panel}", cellDivider: "inset 1px 0 0 {colors.rule}", cells: 4, each: "number, delta chip, data-spark trend" }
  focus-tile: { backgroundColor: "{colors.brand}", textColor: "{colors.on-brand}", button: "on-brand with brand text", perScreen: 1 }
  monogram: { backgroundColor: "{colors.raise}", size: 32px, rounded: "{rounded.sm}" }
  segmented: { backgroundColor: "{colors.desk}", pill: "{colors.brand-soft}", pressedText: "{colors.brand}" }
  table-row: { divider: "inset 0 -1px 0 {colors.rule}", padding: 12px }
  chip: { neutral: "{colors.raise}", won: "won on won-soft", lost: "lost on lost-soft", risk: "risk on risk-soft" }
motion:
  m-rise: 32px
  m-arrive: 680ms
  m-gap: 60ms
  m-surface: "{colors.brand-soft}"
---

## Overview

The desk of someone who works in the app all day. A dark ink shell holds the
navigation; the work sits on a pale desk in near-white panels. One brand colour for
actions, selection and charts, and one brand tile for the single thing that
needs attention today. Dense but calm: colour is spent in those two places and
nowhere else.

Use for: CRM, inventory, orders, admin consoles, back-office tools, any React or
Next app people use for hours. The closest preset to a real product.
Not for: marketing pages, or screens that must look like a brand.

## Colors

- **desk** is the app background, **panel** every surface, **raise** neutral
  chips and monograms.
- **ink** is the shell (sidebar, or the top bar on a phone) and nothing else;
  **ink-raise** the current and hovered nav item, **on-ink** and **ink-muted**
  its text.
- **brand** for the primary action, selection, bars and chart lines, and as
  the background of the one focus tile. One primary button per view.
- **won / lost / risk** are status, always dark text on their soft tint.
  Never use them as decoration.
- **rule** draws row dividers and KPI splits, as inset box-shadows, never as a
  border around a panel.

## Typography

Manrope 800 for the page title, panel titles and every big number: its wide
numerals are the face of this app. Inter for everything read in rows. Every
number that lines up (money, counts, percents) takes `tabular-nums`. Roboto
Mono only for timestamps. Body 15px; table headers 13px muted.

## Layout

Ink sidebar 232px, then content. One KPI strip as a single panel with 4 cells,
not 4 floating cards; each cell is a number, a delta chip that says what
changed, and a `data-spark` trend. A main column (the chart that answers the
screen's question, the signature, the table) and a 300px side column (the
focus tile, then the activity feed). Tables right-align values, open each row
with a monogram, and keep metadata on one line; hide the low-value columns on
phones instead of wrapping them. On a phone the sidebar becomes an ink top bar
that is only as tall as its links.

## Signature

Two things. The stage funnel: bars at real proportions with count and value
columns that add up to the KPI strip. And the focus tile: one brand tile per
screen, a large number, a sentence that finishes it ("3 deals have had no
reply for 10 days"), the rows behind the number, and the action.

## Motion character

Level-2 distance with a tight rhythm, for an app opened many times a day:
32px over 680ms, only 60ms apart, so a screen settles fast. KPIs count once, funnel bars fill, rows arrive, the activity rail draws,
the filter pill slides, the chart line draws once and each trend line follows it. In React, give every row a stable `key`.

Under the pointer nothing moves: one highlight travels between the nav items and between the table rows, and a button fills from where the pointer came in. The kit does both from your own `:hover` colours. The KPI strip and the funnel carry `data-glide`, so the highlight travels there too.

## Do / Don't

- DO make KPIs and the funnel agree: the stage counts and values sum to the strip.
- DO draw every chart with the kit (`<figure data-chart>`, `data-spark`).
- DO keep one brand action per view, and one focus tile per screen.
- DON'T use ink for a panel or a card: it belongs to the shell.
- DON'T outline panels with a 1px grey border; the desk colour separates them.
- DON'T put a pointer cursor or a lift on table rows that are not links.

## Audit pairs

```json
[
  { "fg": "#161B26", "bg": "#F1F3F6", "label": "text on desk", "size": 16 },
  { "fg": "#161B26", "bg": "#FBFCFD", "label": "text on panel", "size": 15 },
  { "fg": "#525B6B", "bg": "#FBFCFD", "label": "muted on panel", "size": 13, "role": "secondary" },
  { "fg": "#2440B0", "bg": "#FBFCFD", "label": "brand link on panel", "size": 15 },
  { "fg": "#2440B0", "bg": "#E3E8F8", "label": "brand on brand-soft", "weight": 600, "size": 15 },
  { "fg": "#F7F9FF", "bg": "#2440B0", "label": "on brand", "weight": 600, "size": 15 },
  { "fg": "#EEF1F8", "bg": "#141A2B", "label": "on-ink on ink", "size": 15 },
  { "fg": "#C9D0DE", "bg": "#141A2B", "label": "ink-muted on ink", "weight": 500, "size": 15 },
  { "fg": "#EEF1F8", "bg": "#252E47", "label": "current nav item", "weight": 600, "size": 15 },
  { "fg": "#161B26", "bg": "#E7EBF1", "label": "neutral chip", "weight": 700, "size": 12 },
  { "fg": "#135A37", "bg": "#E3F1E8", "label": "won chip", "weight": 700, "size": 12 },
  { "fg": "#8A1E12", "bg": "#F8E4E1", "label": "lost chip", "weight": 700, "size": 12 },
  { "fg": "#6B4600", "bg": "#F6ECD6", "label": "risk chip", "weight": 700, "size": 12 }
]
```

Derived from the Data-Dense Dashboard and Sales Intelligence Dashboard rows of ui-ux-pro-max-skill (MIT, see `../NOTICE`); palette, type and motion rebuilt for this module's gates.
