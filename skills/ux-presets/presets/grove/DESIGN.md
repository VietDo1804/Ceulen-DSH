---
name: Grove
description: A product page for a developer tool, a plugin or an open-source project. Pale paper, near-black ink, one lime panel that holds the product's own diagram, an ink ticker under the hero, and an italic serif phrase in every headline.
colors:
  paper: "#F8F9F3"
  sheet: "#EFF2E6"
  sage: "#E7ECDD"
  ink: "#22261E"
  ink-muted: "#565D50"
  rule: "#D6DBCB"
  lime: "#C6E86A"
  lime-soft: "#DCEFA0"
  moss: "#4A6A1C"
  on-ink: "#E4EDCC"
  mist: "#B8C1AB"
  peach: "#F3CFB6"
  lilac: "#DBD4F0"
typography:
  display: { fontFamily: Space Grotesk, fontWeight: 500, fontSize: "clamp(3rem, 6.2vw, 5.75rem)", letterSpacing: "-0.055em", lineHeight: 1.1 }
  heading: { fontFamily: Space Grotesk, fontWeight: 500, fontSize: "clamp(2.5rem, 4.8vw, 4.5rem)", letterSpacing: "-0.055em", lineHeight: 1.1 }
  accent: { fontFamily: Newsreader, fontStyle: italic, fontWeight: 400, letterSpacing: "-0.03em", use: "one phrase per headline, in <em>" }
  body: { fontFamily: Be Vietnam Pro, fontSize: 1rem, lineHeight: 1.6 }
  label: { fontFamily: IBM Plex Mono, fontWeight: 500, fontSize: 0.75rem, letterSpacing: "0.1em", textTransform: uppercase }
  number: { fontFamily: Space Grotesk, fontWeight: 500, letterSpacing: "-0.05em", fontVariantNumeric: tabular-nums }
rounded: { sm: 2px }
spacing: { 1: 4px, 2: 8px, 3: 16px, 4: 24px, 5: 40px, 6: 72px, 7: 120px }
components:
  button: { backgroundColor: "{colors.ink}", textColor: "{colors.paper}", rounded: "{rounded.sm}", minHeight: 52px, trailingMark: "✱" }
  button-hover: { backgroundColor: "{colors.moss}" }
  text-link: { textColor: "{colors.ink}", borderBottom: "1px solid {colors.ink}", hover: "{colors.moss}" }
  panel: { backgroundColor: "{colors.lime-soft}", border: "1px solid {colors.lime}", rings: "two faint moss circles behind the diagram", labels: "mono, top and bottom corners" }
  ticker: { backgroundColor: "{colors.ink}", textColor: "{colors.on-ink}", mark: "{colors.lime}", width: full, ariaHidden: true }
  card: { backgroundColor: "{colors.sheet}", big: "{colors.lime-soft}, spans two rows", mark: "40px square in lime, peach or lilac" }
  steps: { divider: "1px solid {colors.rule}", number: "mono, ink-muted" }
  plan-picked: { backgroundColor: "{colors.lime-soft}" }
  terminal: { backgroundColor: "{colors.ink}", textColor: "{colors.on-ink}", prompt: "{colors.lime}", secondaryText: "{colors.mist}" }
motion:
  m-rise: 32px
  m-arrive: 680ms
  m-gap: 70ms
  m-surface: "{colors.lime-soft}"
---

## Overview

A page for something developers install: a tool, a plugin, a library, an
open-source project. The headline makes one promise in a plain grotesk and
finishes it in an italic serif. Beside it a lime panel holds the product's own
parts drawn as a diagram, and under the hero an ink ticker runs the product's
three promises edge to edge. The rest is calm: a bento of cards, one of them a
chart, numbered steps on a sage band, plans, questions, and a lime install band
with the real commands in a terminal.

Use for: developer tools, CLIs, plugins and extensions, SDKs, open-source
projects, agent toolkits, and their pricing pages.
Not for: screens people work in, shops, or long articles.

## Colors

- **paper** is the page, **sheet** every card, **sage** the how-it-works band.
- **ink** is text, the primary button, the ticker and the terminal.
- **lime-soft** is the hero panel, the big card, the picked plan and the install
  band. Four places, never a fifth.
- **lime** is the panel's outline, the square marks on cards, the accent box of
  the diagram, and the ✱ marks and prompts on ink.
- **moss** is links on hover, the ✱ marks on paper, the focus ring and the
  rings in the panel. It reads on paper and on lime-soft.
- **peach** and **lilac** fill the square marks of the second and third cards,
  nothing else.

## Typography

Space Grotesk 500 for headlines and numbers, with tight tracking. Every h1 and
h2 ends in one phrase inside `<em>`, set in Newsreader italic 400: "Your
coding agent, *all grown up.*" Be Vietnam Pro for body text. IBM Plex Mono,
uppercase and tracked, for kickers, tags, plan names, step numbers and the
terminal. All four have Vietnamese letters.

## Layout

Wide: every section's container is `min(var(--wrap), 100% - 2 * var(--gutter))`,
at most 1320px with a 48px gutter on a laptop and 20px on a phone. The nav is
not inside the container: it runs edge to edge with `padding-inline: var(--gutter)`
and a hairline under it. Sections, each laid out differently from the last:

1. Nav: name with a ✱ mark, three links, one text link, edge to edge.
2. Hero: two equal columns. Left: a mono kicker with a dot, the headline
   (`data-words`), one sentence, a button and a text link, a row of three facts.
   Right: the panel (see Signature).
3. Ticker: the ink band, full width, three promises separated by ✱.
4. Intro: heading left; the sentence, a text link and three counted numbers on
   ink rules right.
5. What it does: a 3-column bento. One tall lime-soft card spanning two rows,
   two sheet cards, and one wide card holding a `data-chart` of a real number.
6. How it works: a sage band, heading left, three numbered steps right.
7. Plans: heading left with its sentence in the right column, three plans, the
   picked one lime-soft.
8. Questions: heading left, `<details>` list right.
9. Install: a lime-soft band, heading and button left, the real commands in an
   ink terminal with a copy button right. Then a plain footer.

A heading with a short sentence beside it keeps the two together: the sentence
starts at the left edge of its own column, or sits under the heading.

On a phone everything stacks, the panel's diagram turns top to bottom by
itself, the bento becomes one column, and the ticker keeps running.

## Signature

The workbench panel. A lime-soft block beside the headline, at least half the
hero, with two faint moss rings behind and mono labels in its top and bottom
corners. Inside it, the product's own parts as `<figure data-diagram><pre>`:
five or six boxes from the subject (what goes in, the product, what comes
out), one `accent:` box for the product itself. Never a stock illustration,
never boxes placed by hand. Set `--k-surface: var(--paper)` on the panel so the
diagram's boxes read white on lime. Under the hero, the ink ticker: one
`<section aria-hidden="true">` whose inner row holds the three promises twice
and moves by half its width on a 40s loop.

## Motion character

Calm and steady: 32px over 680ms, 70ms apart. The headline's words rise, the
serif phrase with them; the panel arrives and its diagram draws box by box; the
ticker drifts. Below the fold the numbers count, cards and plans arrive, the
chart grows, the steps slide in from the left. Under the pointer nothing moves:
a highlight travels between the nav links and between the questions, a frame
travels between the plans (`data-glide` on their row), and each button fills
from where the pointer came in.

## Do / Don't

- DO end every headline with an `<em>` phrase in the serif, and only one.
- DO draw the panel diagram and the chart with the kit (`data-diagram`,
  `data-chart`), from the subject's real parts and real numbers. A count the
  brief gives (modules, versions, commands, themes) is a real number.
- DO keep the ticker `aria-hidden` and its words short and true.
- DON'T round the corners: cards, plans, the panel and buttons are square.
- DON'T use a gradient, a glow, a blurred shadow or an emoji as an icon; the
  marks are ✱ ⌘ ◇ ✦ in the display font.
- DON'T use lime-soft in a fifth place, or lime behind body text.

## Audit pairs

```json
[
  { "fg": "#22261E", "bg": "#F8F9F3", "label": "ink on paper", "size": 16 },
  { "fg": "#22261E", "bg": "#EFF2E6", "label": "ink on sheet", "size": 15 },
  { "fg": "#22261E", "bg": "#E7ECDD", "label": "ink on sage", "size": 15 },
  { "fg": "#22261E", "bg": "#DCEFA0", "label": "ink on lime-soft", "size": 15 },
  { "fg": "#22261E", "bg": "#C6E86A", "label": "ink on lime", "weight": 500, "size": 22 },
  { "fg": "#565D50", "bg": "#F8F9F3", "label": "muted on paper", "size": 16, "role": "secondary" },
  { "fg": "#565D50", "bg": "#EFF2E6", "label": "muted on sheet", "size": 15, "role": "secondary" },
  { "fg": "#565D50", "bg": "#E7ECDD", "label": "muted on sage", "size": 15, "role": "secondary" },
  { "fg": "#565D50", "bg": "#DCEFA0", "label": "muted on lime-soft", "size": 15, "role": "secondary" },
  { "fg": "#4A6A1C", "bg": "#F8F9F3", "label": "moss link on paper", "weight": 600, "size": 15 },
  { "fg": "#E4EDCC", "bg": "#22261E", "label": "on-ink on ink", "size": 13 },
  { "fg": "#B8C1AB", "bg": "#22261E", "label": "mist on ink", "size": 12, "role": "secondary" },
  { "fg": "#F8F9F3", "bg": "#22261E", "label": "paper on ink", "weight": 600, "size": 15 }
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
    { "name": "panel", "band": "--lime-soft", "width": 0.35, "height": 280, "before": 1.2, "say": "the hero's workbench panel: a block in var(--lime-soft), at least a third of the page wide and 280px tall, beside the headline in the first screen" },
    { "name": "diagram", "selector": "figure[data-diagram]", "before": 1.4, "say": "inside the hero panel, the product's own parts as <figure data-diagram><pre> lines such as `Pull request -> Kiln: push`, with `accent:` on the product" },
    { "name": "serif", "selector": "h1 em", "say": "the headline ends in one phrase inside <em>, set in the italic serif: font-family var(--serif) or the Newsreader family DESIGN.md names" },
    { "name": "ticker", "band": "--ink", "height": 36, "before": 1.8, "say": "under the hero, an ink ticker edge to edge: <section aria-hidden=\"true\"> on var(--ink) whose inner row holds the three promises twice and moves by half its width on a slow loop" },
    { "name": "chart", "selector": "figure[data-chart], [data-spark]", "say": "one card holds a chart of real numbers from the brief as <figure data-chart><pre> lines; a count the brief gives (modules, versions, commands, themes) is enough. Never invent a figure" },
    { "name": "numbers", "selector": "[data-count]", "min": 2, "say": "at least two numbers that count up (<span data-count>), taken from the brief" }
  ]
}
```

Original to this module.
