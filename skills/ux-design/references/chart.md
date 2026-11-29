# Charts — written as lines, drawn by the kit

A chart is never an `<svg>` you draw by hand: points drift, labels collide, and
it breaks on a phone. Write the numbers as lines and let `kit/chart.js` scale,
label, theme and animate them. `ux_kit` copies the file; otherwise:

```bash
cp <base directory>/kit/chart.js .
```

```html
<figure data-chart="area">
  <pre>
Mon: 12
Tue: 18
Wed: 15
Thu: 22
target: 16 | Daily goal
  </pre>
  <figcaption>Orders per day</figcaption>
</figure>

<p class="kpi">$2.84M <span data-spark="2.1, 2.3, 2.2, 2.5, 2.84"></span></p>
…
<script src="chart.js"></script>   <!-- end of body, after motion.js -->
```

## Pick the type by the question

| `data-chart=` | Use it for | Lines |
|---|---|---|
| `area` | One number over time, where the amount matters | `Mon: 12` |
| `line` | A trend, or two or three series compared over time | `series: p50, p95` then `16:00: 120, 180` |
| `columns` | A few periods or categories side by side, 12 at most | `Q1: 48` |
| `bars` | A ranking, or long category names | `Wire and cable: 74` |
| `donut` | Parts of one whole, five at most, with the total in the middle | `In stock: 5` |
| `stack` | The same, as one thin bar: fits in a table header or a tile | `Prospect: 42` |

`<span data-spark="…">` is a trend with no axes, for beside a KPI. It takes the
text colour of its element, so a class can turn one red. To say what the trend
means, add `role="img" aria-label="Win rate, 8 weeks, falling"`.

## The lines

| Line | Meaning |
|---|---|
| `Label: 12` | One point, bar or slice. The number may carry its unit: `$1,240`, `41%`, `2.8M`, `182 ms` |
| `Label: 12, 30` | One value per series. Separate with a comma and a space |
| `series: Orders, Returns` | Names for the series, shown as a legend |
| `target: 16 \| Daily goal` | A dashed reference line (a mark on `bars`) |
| `mark: 19:10 \| fra-1 drained` | A dashed line at that label, named above the plot: the moment something happened. On line, area and columns. A third part colours it with a token: `\| warn` |
| `accent: Thu` | That bar stays strong and the others go quiet: the one this chart is about |
| `Label: 2 \| lost` | Colour this bar or slice with the token `--lost`. Use it only for status |
| `# note` | A comment |

## Rules

- Keep the `<pre>` directly inside the `<figure data-chart>`, and give every
  figure a `<figcaption>` that says what it shows and in what unit.
- The chart fills its container's width. Put it in a panel or a grid cell; do
  not set a width on it. `data-height="200"` changes the height of a line,
  area or columns chart.
- Colours come from `tokens.css`. Do not style the chart's insides.
- One `accent:` per chart, or none. Status colours only for status.
- In React, the `<pre>` holds one string: `<pre>{lines.join('\n')}</pre>`.
- If the lines cannot be read, the chart shows them with the reason, and
  `ux_audit` reports a `chart` finding. Fix the line it names. The kit also
  refuses what it could only draw wrong: an `accent:` or `mark:` that is not
  one of the labels, a line with fewer numbers than the others, a `| token`
  that `tokens.css` does not define.
- A chart can draw and still say the wrong thing. `ux_audit` reports
  `chart-fit`, with the type to use instead, for: parts that are not one whole
  on `donut` or `stack` (a single part, percentages that do not add up to 100,
  a negative part, more than five parts); more than three series; several
  numbers per line with no `series:` names, or on `bars`, `donut` or `stack`,
  which draw one; more than 12 `columns`; a `line` or `area` of one or two
  points.
