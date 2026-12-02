---
name: Launch
description: A product page that shows the product. Pale lilac paper, near-black ink, one iris stage that the real screen sits on, a sun-yellow note for the one thing to notice. Landing pages, pricing pages, waitlists.
colors:
  paper: "#F4F3FA"
  sheet: "#FDFCFF"
  ink: "#1A1730"
  ink-muted: "#56526B"
  mist: "#CFCBE3"
  brand: "#4534CC"
  on-brand: "#F8F6FF"
  brand-soft: "#E4E0FA"
  signal: "#FFC94A"
  ok: "#16603C"
  rule: "#D9D6EA"
typography:
  display: { fontFamily: Hanken Grotesk, fontWeight: 800, fontSize: "clamp(2.5rem, 5.8vw, 4.75rem)", letterSpacing: "-0.045em", lineHeight: 1.08 }
  heading: { fontFamily: Hanken Grotesk, fontWeight: 800, fontSize: "clamp(1.875rem, 3.6vw, 2.75rem)", letterSpacing: "-0.035em", lineHeight: 1.1 }
  body: { fontFamily: Hanken Grotesk, fontSize: 1.0625rem, lineHeight: 1.55 }
  number: { fontFamily: Hanken Grotesk, fontWeight: 800, letterSpacing: "-0.04em", fontVariantNumeric: tabular-nums }
rounded: { sm: 8px, md: 14px, pill: 999px }
spacing: { 1: 4px, 2: 8px, 3: 16px, 4: 24px, 5: 40px, 6: 72px, 7: 112px }
components:
  button: { backgroundColor: "{colors.ink}", textColor: "{colors.paper}", rounded: "{rounded.sm}", minHeight: 48px }
  button-hover: { backgroundColor: "{colors.brand}" }
  button-on-colour: { backgroundColor: "{colors.signal}", textColor: "{colors.ink}", use: "on the brand band and on the ink plan" }
  button-quiet: { border: "inset 1.5px {colors.ink}", textColor: "{colors.ink}" }
  window: { backgroundColor: "{colors.sheet}", border: "1.5px solid {colors.ink}", rounded: "{rounded.md}", titleBar: "three dots, the name, the date" }
  note: { backgroundColor: "{colors.signal}", textColor: "{colors.ink}", border: "1.5px solid {colors.ink}", rotate: "-3deg", perPage: 1 }
  stage: { backgroundColor: "{colors.brand}", textColor: "{colors.on-brand}", width: full }
  vignette: { backgroundColor: "{colors.sheet}", border: "1.5px solid {colors.ink}", rounded: "{rounded.md}" }
  tag: { neutral: "ink on brand-soft", notice: "ink on signal", done: "ok text, ok outline" }
  plan-picked: { backgroundColor: "{colors.ink}", textColor: "{colors.paper}", secondaryText: "{colors.mist}" }
  proof: { divider: "1.5px solid {colors.ink} on the left of each number", cards: none }
  question: { divider: "1.5px solid {colors.ink}", minHeight: 60px }
motion:
  m-rise: 36px
  m-arrive: 720ms
  m-gap: 80ms
  m-surface: "{colors.brand-soft}"
---

## Overview

A page that sells a product by showing it. The headline makes one promise, and
straight under it the real screen sits in a window on a full-width band in the brand colour,
with one signal note pointing at the thing the headline promised. The rest
of the page is the same idea in smaller pieces: every claim has a piece of the
product beside it, a chart of a real number, or a diagram of how it works.

Use for: landing pages, pricing pages, waitlists and sign-up pages for an app,
a SaaS tool or a service.
Not for: screens people work in, shops with a catalogue, or long articles.

## Colors

- **paper** is the page, **sheet** every window, vignette and plan.
- **ink** is text, every outline (1.5px) and the primary button. The picked
  plan and the footer are ink with **paper** text and **mist** secondary text.
- **brand** is the stage under the product window and the closing band, the
  later shifts inside the mock, links and chart bars. Never a card background.
- **signal** is the note on the window, the tag that says "look here", and the
  button on brand or ink. At most three signal things in view at once.
- **brand-soft** fills quiet tags, chat bubbles and hovered items.
- **ok** only for a tick or a "done" tag.

## Typography

Hanken Grotesk for everything; weight carries the hierarchy. Display and
headings are 800 with tight tracking, body 400 at 17px, labels 600 to 700.
Numbers are 800 and tabular. No second family and no monospace.

## Layout

Wide, so the product fills the screen: every section's container is
`min(var(--wrap), 100% - 2 * var(--gutter))`, at most 1320px with a 48px
gutter on a laptop and 20px on a phone (`--wrap` and `--gutter` are in
tokens.css). At 1440px that leaves 60px a side, not 130px. The nav is not
inside that container: it runs edge to edge with `padding-inline: var(--gutter)`.
Bands (the stage, the sheet band, the closing band) run the full width of the
screen; only their content sits in the container.

Sections, each laid out differently from the last:

1. Nav: name, three links, one button, edge to edge.
2. Hero: headline in 7 columns, the sentence and the action in 4, bottom-aligned.
3. Stage: the product window, pulled up so it starts on paper and lands on brand.
4. Proof: three numbers divided by ink rules, no cards.
5. What it does: rows of text beside a vignette, alternating sides; one row
   holds a chart instead.
6. How it works: a sheet band with a diagram across the full width.
7. Pricing: three plans, the picked one in ink.
8. Questions: heading left, `<details>` list right.
9. Closing band on brand with the action again, then an ink footer.

A section heading with a short sentence beside it keeps the two together:
the sentence starts at the left edge of its own column, or sits right under
the heading. Never push it to the far edge with a narrow `max-width` and
`justify-self: end`, which leaves a hole in the middle of the row.

On a phone everything stacks, the mock keeps four of its seven columns, and the
note moves inside the window.

## Signature

The product on a stage. Build the real screen in HTML inside the window (a
title bar with three dots, then the product's own grid, list or editor, then a
footer line with one number). It starts on paper and lands on the brand band.
Pin one signal note to its top edge, tilted, saying the single thing the visitor
should notice. The window is never a screenshot image and never a generic
placeholder: its rows are this product's rows.

## Motion character

A confident launch: 36px over 720ms, 80ms apart. The headline's words rise,
the window arrives after it, numbers count, feature rows arrive as they scroll
in, the chart and the diagram draw themselves once. Under the pointer nothing
moves: a highlight travels between the nav links and between the questions, a
frame travels between the plans (`data-glide` on their row), and each button
fills from where the pointer came in.

## Do / Don't

- DO put a piece of the product, a chart or a diagram beside every claim.
- DO draw charts with `<figure data-chart>` and the flow with `<figure data-diagram>`.
- DO keep outlines at 1.5px ink; that line is what ties the windows together.
- DON'T use a gradient, a glow, a blurred shadow or a stock illustration.
- DON'T lay the features out as three identical cards in a row.
- DON'T put brand behind body text other than the stage and the closing band.
- DON'T narrow the container below the width under Layout: a 1120px page on a
  1440px screen reads as a column floating in grey.

## Audit pairs

```json
[
  { "fg": "#1A1730", "bg": "#F4F3FA", "label": "ink on paper", "size": 17 },
  { "fg": "#1A1730", "bg": "#FDFCFF", "label": "ink on sheet", "size": 15 },
  { "fg": "#56526B", "bg": "#F4F3FA", "label": "muted on paper", "size": 17, "role": "secondary" },
  { "fg": "#56526B", "bg": "#FDFCFF", "label": "muted on sheet", "size": 14, "role": "secondary" },
  { "fg": "#4534CC", "bg": "#F4F3FA", "label": "brand link on paper", "weight": 600, "size": 17 },
  { "fg": "#F8F6FF", "bg": "#4534CC", "label": "on brand", "weight": 600, "size": 16 },
  { "fg": "#1A1730", "bg": "#FFC94A", "label": "ink on signal", "weight": 700, "size": 15 },
  { "fg": "#1A1730", "bg": "#E4E0FA", "label": "ink on brand-soft", "weight": 600, "size": 14 },
  { "fg": "#F4F3FA", "bg": "#1A1730", "label": "paper on ink", "size": 16 },
  { "fg": "#CFCBE3", "bg": "#1A1730", "label": "mist on ink", "size": 15, "role": "secondary" },
  { "fg": "#16603C", "bg": "#FDFCFF", "label": "ok tag on sheet", "weight": 700, "size": 13 }
]
```

## Audit parts

`ux_audit` checks these on the rendered page at 1280px and wider: the content
width, the nav running edge to edge, and the parts the signature cannot do
without.

```json
{
  "content": { "max": 1320, "gutter": 48 },
  "nav": "edge",
  "parts": [
    { "name": "stage", "band": "--brand", "before": 1.6, "say": "a full-width band in var(--brand) that starts within the first screen and a half, with the product window built in HTML sitting on it (pulled up so it starts on paper)" },
    { "name": "note", "tilted": "--signal", "say": "one note in var(--signal), pinned to the top edge of the window and turned with transform: rotate(-3deg), saying the single thing to notice" },
    { "name": "diagram", "selector": "figure[data-diagram]", "say": "how it works as <figure data-diagram><pre> lines such as `Write -> Sync: saved`, across the full width of the sheet band" }
  ]
}
```

Original to this module.
