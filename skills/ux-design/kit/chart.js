// Chart kit. Copy this file next to the page, do not retype it.
// It turns plain lines of data into a drawn, animated chart:
//
//   <figure data-chart="area">
//     <pre>
//   Mon: 12
//   Tue: 18
//   Wed: 15
//   target: 16 | Daily goal
//     </pre>
//     <figcaption>Orders per day</figcaption>
//   </figure>
//
//   <span data-spark="3,5,4,8,9,12"></span>   a small trend line beside a number
//
// Types: line, area, columns, bars, donut, stack. Never draw a chart as your
// own <svg>, and never write a coordinate. See references/chart.md.
(() => {
  const root = document.documentElement
  if (root.dataset.chartKit !== undefined) return
  root.dataset.chartKit = 'on'
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
  const NS = 'http://www.w3.org/2000/svg'
  const TYPES = ['line', 'area', 'columns', 'bars', 'donut', 'stack']

  const style = document.createElement('style')
  style.dataset.chartKit = ''
  style.textContent = `
[data-chart], [data-spark] { --c-surface: var(--k-surface, Canvas); --c-text: var(--k-text, CanvasText); --c-muted: var(--k-muted, GrayText); --c-line: var(--k-link, var(--k-accent, CanvasText)); --c-rule: color-mix(in srgb, var(--c-text) 14%, transparent); --c-1: var(--c-line); --c-2: color-mix(in srgb, var(--c-line) 58%, var(--c-surface)); --c-3: color-mix(in srgb, var(--c-line) 34%, var(--c-surface)); --c-4: color-mix(in srgb, var(--c-text) 62%, var(--c-surface)); --c-5: color-mix(in srgb, var(--c-text) 34%, var(--c-surface)); --c-6: color-mix(in srgb, var(--c-line) 18%, var(--c-surface)); }
:where([data-chart]) { position: relative; margin: 0; min-width: 0; }
[data-chart] > pre[hidden] { display: none !important; }
[data-chart] .c-svg { display: block; width: 100%; height: auto; font-family: inherit; overflow: visible; }
[data-chart] .c-grid { stroke: var(--c-rule); stroke-width: 1; shape-rendering: crispEdges; }
[data-chart] .c-tick { fill: var(--c-muted); font-size: 12px; font-variant-numeric: tabular-nums; }
[data-chart] .c-value { fill: var(--c-text); font-size: 12px; font-weight: 600; font-variant-numeric: tabular-nums; }
[data-chart] .c-moment { stroke: var(--c-text); stroke-width: 1; stroke-dasharray: 3 4; opacity: 0.7; }
[data-chart] .c-halo, [data-chart] .c-target-label { paint-order: stroke; stroke: var(--c-surface); stroke-width: 4px; stroke-linejoin: round; }
[data-chart] .c-path { fill: none; stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
[data-chart] .c-area { stroke: none; opacity: 0.14; transition: opacity 700ms 300ms; }
[data-chart] .c-end { stroke: var(--c-surface); stroke-width: 2; transition: opacity 300ms 800ms; }
[data-chart] .c-col { transform-box: fill-box; transform-origin: 50% 100%; transition: transform 700ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms; }
[data-chart] .c-target { stroke: var(--c-text); stroke-width: 1.5; stroke-dasharray: 4 4; }
[data-chart] .c-target-label { fill: var(--c-text); font-size: 12px; font-weight: 600; }
[data-chart] .c-guide { stroke: var(--c-text); stroke-width: 1; opacity: 0; }
[data-chart] .c-seg { fill: none; transition: stroke-dasharray 900ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms; }
[data-chart] .c-total { fill: var(--c-text); font-size: 22px; font-weight: 700; font-variant-numeric: tabular-nums; }
[data-chart] .c-tip { position: absolute; z-index: 2; left: 0; top: 0; pointer-events: none; padding: 6px 10px; border-radius: 6px; background: var(--c-text); color: var(--c-surface); font-size: 12px; line-height: 1.4; white-space: nowrap; font-variant-numeric: tabular-nums; opacity: 0; transition: opacity 120ms; }
[data-chart] .c-tip b { font-weight: 600; }
[data-chart] .c-legend { display: flex; flex-wrap: wrap; gap: 6px 16px; margin: 12px 0 0; padding: 0; list-style: none; font-size: 0.8125rem; color: var(--c-muted); }
[data-chart] .c-legend li { display: flex; align-items: center; gap: 8px; min-width: 0; }
[data-chart] .c-legend i { flex: none; width: 10px; height: 10px; border-radius: 3px; }
[data-chart] .c-legend b { color: var(--c-text); font-weight: 600; font-variant-numeric: tabular-nums; }
[data-chart] .c-donut { display: flex; flex-wrap: wrap; align-items: center; gap: 16px 24px; }
[data-chart] .c-donut .c-svg { flex: none; width: 152px; }
[data-chart] .c-donut .c-legend { flex: 1 1 10rem; flex-direction: column; margin: 0; gap: 8px; }
[data-chart] .c-donut .c-legend li span { flex: 1; overflow-wrap: anywhere; }
[data-chart] .c-rows { display: grid; grid-template-columns: minmax(0, max-content) minmax(3rem, 1fr) max-content; gap: 10px 14px; align-items: center; }
[data-chart] .c-rows .c-name { color: var(--c-text); overflow-wrap: anywhere; }
[data-chart] .c-rows .c-num { color: var(--c-text); font-weight: 600; text-align: right; font-variant-numeric: tabular-nums; }
[data-chart] .c-track { position: relative; height: 10px; border-radius: 5px; background: var(--c-rule); }
[data-chart] .c-bar { display: block; height: 100%; border-radius: 5px; transform-origin: 0 50%; transition: transform 800ms cubic-bezier(0.22, 1, 0.36, 1); }
[data-chart] .c-mark { position: absolute; top: -4px; bottom: -4px; width: 2px; background: var(--c-text); }
[data-chart] .c-stack { display: flex; gap: 2px; height: 14px; border-radius: 7px; overflow: hidden; clip-path: inset(0 0 0 0); transition: clip-path 900ms cubic-bezier(0.22, 1, 0.36, 1); }
[data-chart] .c-stack span { min-width: 3px; }
[data-chart] .c-note { margin: 10px 0 0; font-size: 0.8125rem; color: var(--c-muted); }
[data-chart] .c-error { margin: 8px 0 0; color: var(--c-text); font-weight: 600; }
[data-chart].c-wait .c-area, [data-chart].c-wait .c-end { opacity: 0; }
[data-chart].c-wait .c-col { transform: scaleY(0); }
[data-chart].c-wait .c-bar { transform: scaleX(0); }
[data-chart].c-wait .c-stack { clip-path: inset(0 100% 0 0); }
:where([data-spark]) { display: inline-block; vertical-align: middle; width: 88px; height: 28px; color: var(--c-line); }
[data-spark] svg { display: block; width: 100%; height: 100%; overflow: visible; }
@media (prefers-reduced-motion: reduce) { [data-chart] *, [data-spark] * { transition: none !important; } }
`
  document.head.append(style)

  function svgEl (name, attrs, text) {
    const el = document.createElementNS(NS, name)
    for (const [key, value] of Object.entries(attrs ?? {})) el.setAttribute(key, String(value))
    if (text !== undefined) el.textContent = text
    return el
  }
  function htmlEl (name, className, text) {
    const el = document.createElement(name)
    if (className) el.className = className
    if (text !== undefined) el.textContent = text
    return el
  }

  /* ---------- reading the lines ---------- */

  /** `$1,240.50k` → { value: 1240.5, prefix: '$', suffix: 'k' } */
  function readNumber (raw) {
    const match = /^([^\d+\-.]*)([+-]?(?:\d[\d,]*\.?\d*|\.\d+))\s*(.*)$/.exec(raw.trim())
    if (match === null) return null
    const value = Number(match[2].replace(/,/g, ''))
    return Number.isFinite(value) ? { value, prefix: match[1].trim(), suffix: match[3].trim() } : null
  }

  function parse (source) {
    const data = { rows: [], series: [], marks: [], target: null, accent: null, prefix: '', suffix: '', errors: [] }
    for (const raw of source.split('\n')) {
      const line = raw.trim()
      if (line === '' || line.startsWith('#')) continue
      const word = /^(series|accent|target|mark)\s*:\s*(.*)$/i.exec(line)
      if (word !== null) {
        const key = word[1].toLowerCase()
        const [body, extra, tone] = word[2].split('|').map((part) => part.trim())
        if (key === 'series') data.series = body.split(',').map((name) => name.trim()).filter(Boolean)
        else if (key === 'accent') data.accent = body
        else if (key === 'mark') data.marks.push({ at: body, label: extra ?? '', token: /^[a-z][a-z0-9-]*$/i.test(tone ?? '') ? tone : null })
        else {
          const number = readNumber(body)
          if (number === null) data.errors.push(`target "${body}" is not a number`)
          else data.target = { value: number.value, label: extra ?? '' }
        }
        continue
      }
      const split = /^(.*):\s*(.+)$/.exec(line)
      if (split === null) { data.errors.push(`"${line}" is not "Label: number"`); continue }
      const label = split[1].trim()
      const [body, extra] = split[2].split('|').map((part) => part.trim())
      const numbers = body.split(/,\s+|;\s*/).map(readNumber)
      if (numbers.some((number) => number === null)) { data.errors.push(`"${line}": "${body}" is not a number`); continue }
      if (data.rows.length === 0) { data.prefix = numbers[0].prefix; data.suffix = numbers[0].suffix }
      data.rows.push({ label, values: numbers.map((number) => number.value), token: /^[a-z][a-z0-9-]*$/i.test(extra ?? '') ? extra : null })
    }
    if (data.rows.length === 0 && data.errors.length === 0) data.errors.push('no "Label: number" lines')
    for (const mark of data.marks) {
      if (data.rows.length > 0 && !data.rows.some((row) => row.label === mark.at)) data.errors.push(`mark "${mark.at}" is not one of the labels`)
    }
    /* drawn anyway, these two would lie: every bar goes quiet, or a missing number is taken from the first series */
    if (data.accent !== null && data.rows.length > 0 && !data.rows.some((row) => row.label === data.accent)) data.errors.push(`accent "${data.accent}" is not one of the labels`)
    const most = Math.max(0, ...data.rows.map((row) => row.values.length))
    const short = data.rows.find((row) => row.values.length < most)
    if (short !== undefined) data.errors.push(`"${short.label}" has ${short.values.length} number(s) and other lines have ${most}`)
    return data
  }

  /** What this type cannot show about these lines. ux_audit reports it as chart-fit. */
  function fitOf (type, data) {
    const n = data.rows.length
    const count = Math.max(...data.rows.map((row) => row.values.length))
    const parts = type === 'donut' || type === 'stack'
    const sum = data.rows.reduce((total, row) => total + row.values[0], 0)
    if (count > 1 && (parts || type === 'bars')) return `${type} draws one number per line, so the other ${count - 1} on each line are not shown: use columns or line, with a "series:" line`
    if (count > 3) return `${count} series share three colours, so two of them look the same: keep three at most, or draw two charts`
    if (count > 1 && data.series.length < count) return `${count} numbers per line and no names for them: add "series: A, B" so a legend says which is which`
    if (parts && data.rows.some((row) => row.values[0] < 0)) return `a part cannot be negative, and ${type} draws it as nothing: use columns`
    if (parts && n === 1) return `one part fills the whole ${type === 'donut' ? 'ring' : 'bar'} whatever its number: add the remainder as a second line, or show the number alone`
    if (parts && data.suffix === '%' && Math.abs(sum - 100) > 2) return `the parts add up to ${Number(sum.toFixed(1))}%, not 100%, so they are not shares of one whole: use bars`
    if (parts && n > 5) return `${n} parts, and the colours stop being distinct after five: keep the four largest and add the rest up as "Other", or use bars`
    if (type === 'columns' && n > 12) return `${n} columns, so some lose their label and none shows its value: use area or line for a run of time, bars for a ranking`
    if ((type === 'line' || type === 'area') && n < 3) return `${n} point${n === 1 ? '' : 's'} do not make a trend: show the number${n === 1 ? '' : 's'}, or use columns`
    return ''
  }

  function niceStep (span, count) {
    const raw = span / Math.max(1, count)
    const power = 10 ** Math.floor(Math.log10(raw))
    const unit = raw / power
    return (unit <= 1 ? 1 : unit <= 2 ? 2 : unit <= 2.5 ? 2.5 : unit <= 5 ? 5 : 10) * power
  }
  function scaleFor (values, fromZero) {
    let low = Math.min(...values)
    let high = Math.max(...values)
    if (fromZero || low < 0 || low < high * 0.5) low = Math.min(0, low)
    if (high === low) high = low + 1
    const step = niceStep(high - low, 4)
    const min = Math.floor(low / step) * step
    const max = Math.ceil(high / step) * step
    const ticks = []
    for (let tick = min; tick <= max + step / 2; tick += step) ticks.push(Number(tick.toFixed(10)))
    return { min, max, ticks }
  }
  function formatter (data) {
    const all = data.rows.flatMap((row) => row.values)
    const digits = all.some((value) => !Number.isInteger(value)) ? (Math.max(...all.map(Math.abs)) < 10 ? 2 : 1) : 0
    return (value, loose) => {
      const places = loose === true && Number.isInteger(value) ? 0 : digits
      const text = Math.abs(value).toLocaleString('en-US', { minimumFractionDigits: places, maximumFractionDigits: Math.max(places, loose === true ? 2 : places) })
      return `${value < 0 ? '−' : ''}${data.prefix}${text}${data.suffix}`
    }
  }
  const ruler = document.createElement('canvas').getContext('2d')
  function widthOf (text, family, weight) {
    if (ruler === null) return text.length * 7
    ruler.font = `${weight ?? 400} 12px ${family}`
    return ruler.measureText(text).width
  }
  const colourOf = (row, index) => (row.token ? `var(--${row.token})` : `var(--c-${(index % 6) + 1})`)

  /* ---------- line, area, columns ---------- */

  function plot (figure, type, data, format, width) {
    const family = getComputedStyle(figure).fontFamily
    const count = Math.max(...data.rows.map((row) => row.values.length))
    const all = data.rows.flatMap((row) => row.values)
    if (data.target !== null) all.push(data.target.value)
    const scale = scaleFor(all, type !== 'line')
    const height = Number(figure.dataset.height) || (width < 480 ? 200 : 260)
    const tickWidth = Math.max(...scale.ticks.map((tick) => widthOf(format(tick, true), family)))
    const box = { left: Math.ceil(tickWidth) + 10, right: width - 14, top: data.marks.length > 0 ? 44 : 24, bottom: height - 26 }
    const y = (value) => box.bottom - ((value - scale.min) / (scale.max - scale.min)) * (box.bottom - box.top)
    const n = data.rows.length
    const columns = type === 'columns'
    const band = (box.right - box.left) / (columns ? n : Math.max(1, n - 1))
    const x = (index) => (columns ? box.left + band * (index + 0.5) : n === 1 ? (box.left + box.right) / 2 : box.left + band * index)

    const svg = svgEl('svg', { class: 'c-svg', viewBox: `0 0 ${width} ${height}`, role: 'img' })
    for (const tick of scale.ticks) {
      svg.append(svgEl('line', { class: 'c-grid', x1: box.left, x2: box.right, y1: Math.round(y(tick)) + 0.5, y2: Math.round(y(tick)) + 0.5 }))
      svg.append(svgEl('text', { class: 'c-tick', x: box.left - 8, y: y(tick) + 4, 'text-anchor': 'end' }, format(tick, true)))
    }
    /* as many x labels as fit, always the first and the last */
    const widest = Math.max(...data.rows.map((row) => widthOf(row.label, family))) + 24
    const every = Math.max(1, Math.ceil((widest * n) / (box.right - box.left)))
    const shown = []
    for (let index = 0; index < n; index += every) shown.push(index)
    if (shown.at(-1) !== n - 1) {
      /* the last label would crowd the one before it: that one gives way */
      if (n - 1 - shown.at(-1) < every * 0.7 && shown.length > 1) shown.pop()
      shown.push(n - 1)
    }
    for (const index of shown) {
      const anchor = columns ? 'middle' : index === 0 ? 'start' : index === n - 1 ? 'end' : 'middle'
      svg.append(svgEl('text', { class: 'c-tick', x: x(index), y: height - 6, 'text-anchor': anchor }, data.rows[index].label))
    }

    const palette = ['var(--c-line)', 'var(--c-text)', 'var(--c-muted)']
    const drawn = []
    if (columns) {
      const inner = Math.max(2, Math.min(56, band * 0.68))
      const each = inner / count
      data.rows.forEach((row, index) => {
        row.values.forEach((value, k) => {
          const top = Math.min(y(value), y(Math.max(scale.min, 0)))
          const size = Math.max(1, Math.abs(y(value) - y(Math.max(scale.min, 0))))
          const quiet = data.accent !== null && data.accent !== row.label
          const fill = row.token ? `var(--${row.token})` : count > 1 ? palette[k % 3] : quiet ? 'var(--c-3)' : 'var(--c-line)'
          const rect = svgEl('rect', { class: 'c-col', x: x(index) - inner / 2 + each * k + (count > 1 ? 1 : 0), y: top, width: Math.max(1, each - (count > 1 ? 2 : 0)), height: size, rx: Math.min(4, each / 3), fill })
          rect.style.transitionDelay = `${index * 35}ms`
          svg.append(rect)
        })
        /* with a target line the labels would sit on it: name only the bar the chart is about */
        const named = data.target === null || data.accent === row.label
        if (named && count === 1 && n <= 12 && band > widthOf(format(row.values[0]), family, 600) + 4) {
          svg.append(svgEl('text', { class: 'c-value', x: x(index), y: y(row.values[0]) - 6, 'text-anchor': 'middle' }, format(row.values[0])))
        }
      })
    } else {
      for (let k = 0; k < count; k++) {
        const points = data.rows.map((row, index) => [x(index), y(row.values[k] ?? row.values[0])])
        const d = points.map(([px, py], index) => `${index === 0 ? 'M' : 'L'}${px.toFixed(1)} ${py.toFixed(1)}`).join(' ')
        if (type === 'area' && k === 0) {
          svg.append(svgEl('path', { class: 'c-area', fill: palette[0], d: `${d} L${points.at(-1)[0].toFixed(1)} ${box.bottom} L${points[0][0].toFixed(1)} ${box.bottom} Z` }))
        }
        const path = svgEl('path', { class: 'c-path', d, stroke: palette[k % 3] })
        if (k === 2) path.setAttribute('stroke-dasharray', '5 5')
        svg.append(path)
        drawn.push(path)
        const [ex, ey] = points.at(-1)
        svg.append(svgEl('circle', { class: 'c-end', cx: ex, cy: ey, r: 4.5, fill: palette[k % 3] }))
        if (k === 0 && count === 1) {
          /* the last value is named at the line's end, clear of the top edge and of a target line */
          const text = format(data.rows.at(-1).values[0])
          let ly = ey - 10
          if (data.target !== null) {
            const ty = y(data.target.value)
            if (ty > ly - 14 && ty < ly + 6) ly = Math.min(ey, ty) - 10
          }
          /* a grid line through the digits reads as struck out: sit just above it */
          for (const tick of scale.ticks) {
            if (Math.abs(ly - 4 - y(tick)) < 8) ly = y(tick) - 5
          }
          svg.append(svgEl('text', { class: 'c-value c-halo', x: ex - 8, y: ly, 'text-anchor': 'end' }, text))
        }
      }
    }
    if (data.target !== null) {
      const ty = Math.round(y(data.target.value)) + 0.5
      svg.append(svgEl('line', { class: 'c-target', x1: box.left, x2: box.right, y1: ty, y2: ty }))
      const text = data.target.label === '' ? format(data.target.value) : `${data.target.label} ${format(data.target.value)}`
      /* the label goes to the side where the data is lower, clear of the last value on a line */
      const third = Math.max(1, Math.floor(n / 3))
      const mean = (rows) => rows.reduce((sum, row) => sum + row.values[0], 0) / rows.length
      const right = columns && mean(data.rows.slice(-third)) < mean(data.rows.slice(0, third))
      /* and to the side of the line the data is not on, so a series that hugs the target does not run through it */
      const near = mean(right ? data.rows.slice(-third) : data.rows.slice(0, third))
      const under = !columns && near > data.target.value && ty + 16 < box.bottom
      svg.append(svgEl('text', { class: 'c-target-label', x: right ? box.right - 6 : box.left + 6, y: under ? ty + 15 : ty - 6, 'text-anchor': right ? 'end' : 'start' }, text))
    }

    /* a moment on the axis, named above the plot; a second name that would collide drops a row */
    let edge = -1e9
    let row = 0
    for (const mark of data.marks) {
      const index = data.rows.findIndex((entry) => entry.label === mark.at)
      const text = mark.label === '' ? mark.at : `${mark.at} · ${mark.label}`
      const wide = widthOf(text, family, 600)
      const mx = x(index)
      const start = Math.max(box.left, Math.min(box.right - wide, mx - wide / 2))
      row = start < edge + 10 ? (row + 1) % 2 : 0
      edge = start + wide
      const ly = 12 + row * 15
      const line = svgEl('line', { class: 'c-moment', x1: mx, x2: mx, y1: ly + 5, y2: box.bottom })
      const name = svgEl('text', { class: 'c-target-label', x: start, y: ly }, text)
      if (mark.token) { line.style.stroke = `var(--${mark.token})`; line.style.opacity = '1'; name.style.fill = `var(--${mark.token})` }
      svg.append(line, name)
    }

    /* the value under the pointer */
    const guide = svgEl('line', { class: 'c-guide', y1: box.top, y2: box.bottom })
    svg.append(guide)
    const tip = htmlEl('div', 'c-tip')
    tip.setAttribute('aria-hidden', 'true')
    const point = (event) => {
      const bounds = svg.getBoundingClientRect()
      const at = ((event.clientX - bounds.left) / bounds.width) * width
      const index = Math.max(0, Math.min(n - 1, columns ? Math.floor((at - box.left) / band) : Math.round((at - box.left) / band)))
      const row = data.rows[index]
      guide.setAttribute('x1', x(index)); guide.setAttribute('x2', x(index))
      guide.style.opacity = columns ? '0' : '0.35'
      tip.replaceChildren(htmlEl('b', '', row.label), document.createTextNode(` ${row.values.map((value, k) => `${data.series[k] ? `${data.series[k]} ` : ''}${format(value)}`).join(' · ')}`))
      const left = (x(index) / width) * bounds.width
      const topValue = (Math.min(...row.values.map(y)) / height) * bounds.height
      tip.style.opacity = '1'
      const half = tip.offsetWidth / 2
      tip.style.transform = `translate(${Math.max(0, Math.min(bounds.width - tip.offsetWidth, left - half))}px, ${Math.max(0, topValue - tip.offsetHeight - 10)}px)`
    }
    const leave = () => { tip.style.opacity = '0'; guide.style.opacity = '0' }
    svg.addEventListener('pointermove', point)
    svg.addEventListener('pointerdown', point)
    svg.addEventListener('pointerleave', leave)

    const parts = [svg, tip]
    if (data.series.length > 1) {
      const legend = htmlEl('ul', 'c-legend')
      data.series.slice(0, count).forEach((name, k) => {
        const item = htmlEl('li')
        const swatch = htmlEl('i')
        swatch.style.background = palette[k % 3]
        item.append(swatch, htmlEl('span', '', name))
        legend.append(item)
      })
      parts.push(legend)
    }
    return {
      parts,
      enter () {
        for (const path of drawn) {
          const length = path.getTotalLength()
          const dashed = path.getAttribute('stroke-dasharray')
          path.style.strokeDasharray = `${length}`
          path.style.strokeDashoffset = `${length}`
          path.getBoundingClientRect()
          path.style.transition = 'stroke-dashoffset 1000ms cubic-bezier(0.22, 1, 0.36, 1)'
          path.style.strokeDashoffset = '0'
          path.addEventListener('transitionend', () => {
            path.style.transition = ''
            path.style.strokeDashoffset = ''
            path.style.strokeDasharray = dashed ?? ''
          }, { once: true })
        }
      },
    }
  }

  /* ---------- bars, stack, donut ---------- */

  function bars (data, format) {
    const max = Math.max(...data.rows.map((row) => row.values[0]), data.target?.value ?? 0, 0) || 1
    const grid = htmlEl('div', 'c-rows')
    data.rows.forEach((row, index) => {
      const quiet = data.accent !== null && data.accent !== row.label
      const track = htmlEl('span', 'c-track')
      const bar = htmlEl('span', 'c-bar')
      bar.style.width = `${Math.max(0, (row.values[0] / max) * 100).toFixed(2)}%`
      bar.style.background = row.token ? `var(--${row.token})` : quiet ? 'var(--c-3)' : 'var(--c-line)'
      bar.style.transitionDelay = `${index * 50}ms`
      track.append(bar)
      if (data.target !== null) {
        const mark = htmlEl('span', 'c-mark')
        mark.style.left = `${((data.target.value / max) * 100).toFixed(2)}%`
        track.append(mark)
      }
      grid.append(htmlEl('span', 'c-name', row.label), track, htmlEl('span', 'c-num', format(row.values[0])))
    })
    const parts = [grid]
    if (data.target !== null) parts.push(htmlEl('p', 'c-note', `The mark is ${data.target.label === '' ? 'the target' : data.target.label.toLowerCase()}, ${format(data.target.value)}.`))
    return { parts, enter () {} }
  }

  function legendOf (data, format, total) {
    const legend = htmlEl('ul', 'c-legend')
    data.rows.forEach((row, index) => {
      const item = htmlEl('li')
      const swatch = htmlEl('i')
      swatch.style.background = colourOf(row, index)
      const share = total > 0 ? ` · ${Math.round((row.values[0] / total) * 100)}%` : ''
      item.append(swatch, htmlEl('span', '', row.label), htmlEl('b', '', format(row.values[0])), document.createTextNode(data.suffix === '%' ? '' : share))
      legend.append(item)
    })
    return legend
  }

  function stack (data, format) {
    const total = data.rows.reduce((sum, row) => sum + Math.max(0, row.values[0]), 0)
    const bar = htmlEl('div', 'c-stack')
    data.rows.forEach((row, index) => {
      const part = htmlEl('span')
      part.style.flexGrow = String(Math.max(0, row.values[0]))
      part.style.background = colourOf(row, index)
      part.title = `${row.label} ${format(row.values[0])}`
      bar.append(part)
    })
    return { parts: [bar, legendOf(data, format, total)], enter () {} }
  }

  function donut (data, format) {
    const total = data.rows.reduce((sum, row) => sum + Math.max(0, row.values[0]), 0) || 1
    const size = 152
    const radius = 60
    const around = 2 * Math.PI * radius
    const svg = svgEl('svg', { class: 'c-svg', viewBox: `0 0 ${size} ${size}`, role: 'img' })
    svg.append(svgEl('circle', { cx: size / 2, cy: size / 2, r: radius, fill: 'none', stroke: 'var(--c-rule)', 'stroke-width': 20 }))
    let turned = 0
    const segments = []
    data.rows.forEach((row, index) => {
      const share = Math.max(0, row.values[0]) / total
      const length = Math.max(0, share * around - (data.rows.length > 1 ? 2 : 0))
      const seg = svgEl('circle', { class: 'c-seg', cx: size / 2, cy: size / 2, r: radius, stroke: colourOf(row, index), 'stroke-width': 20, transform: `rotate(${-90 + turned * 360} ${size / 2} ${size / 2})` })
      seg.style.strokeDasharray = `${length} ${around}`
      seg.style.transitionDelay = `${index * 90}ms`
      seg.dataset.length = String(length)
      svg.append(seg)
      segments.push(seg)
      turned += share
    })
    const sum = data.rows.reduce((value, row) => value + row.values[0], 0)
    svg.append(svgEl('text', { class: 'c-total', x: size / 2, y: size / 2 + 8, 'text-anchor': 'middle' }, format(sum, true)))
    const wrap = htmlEl('div', 'c-donut')
    wrap.append(svg, legendOf(data, format, total))
    return {
      parts: [wrap],
      wait () { for (const seg of segments) seg.style.strokeDasharray = `0 ${around}` },
      enter () { for (const seg of segments) seg.style.strokeDasharray = `${seg.dataset.length} ${around}` },
    }
  }

  /* ---------- drawing a figure ---------- */

  function draw (figure) {
    const source = figure.querySelector(':scope > pre, :scope > script[type="text/plain"]')
    if (source === null) return
    const wanted = (figure.dataset.chart || 'columns').trim().toLowerCase()
    const type = wanted === 'bar' ? 'bars' : wanted === 'column' ? 'columns' : wanted === 'pie' ? 'donut' : wanted
    const data = parse(source.textContent ?? '')
    if (!TYPES.includes(type)) data.errors.unshift(`data-chart="${wanted}" is not a chart type; use one of ${TYPES.join(', ')}`)
    /* a status colour the page does not define would paint nothing */
    const defined = getComputedStyle(figure)
    for (const token of new Set([...data.rows, ...data.marks].map((entry) => entry.token).filter(Boolean))) {
      if (defined.getPropertyValue(`--${token}`).trim() === '') data.errors.push(`"| ${token}" names a colour, and tokens.css has no --${token}`)
    }
    for (const el of figure.querySelectorAll(':scope > .c-made, :scope > .c-error')) el.remove()
    if (data.errors.length > 0) {
      figure.dataset.chartState = 'error'
      source.hidden = false
      const note = htmlEl('p', 'c-error', `Chart not drawn — ${data.errors.slice(0, 3).join('; ')}`)
      note.setAttribute('role', 'alert')
      source.after(note)
      console.error(`chart.js: ${data.errors.join('; ')}`)
      return
    }
    const width = Math.max(240, Math.round(figure.clientWidth))
    const format = formatter(data)
    const made = type === 'bars' ? bars(data, format) : type === 'stack' ? stack(data, format) : type === 'donut' ? donut(data, format) : plot(figure, type, data, format, width)
    const caption = figure.querySelector(':scope > figcaption')
    const summary = data.rows.map((row) => `${row.label} ${row.values.map((value) => format(value)).join(', ')}`).join('; ')
    for (const part of made.parts) {
      part.classList.add('c-made')
      const svg = part.matches?.('svg') ? part : part.querySelector?.('svg')
      if (svg) {
        svg.setAttribute('aria-label', (caption?.textContent ?? 'Chart').trim())
        svg.prepend(svgEl('desc', {}, summary))
      }
    }
    source.hidden = true
    source.after(...made.parts)
    if (figure.querySelector('svg') === null) {
      /* bars and stack are plain elements: say what they show */
      made.parts[0].setAttribute('role', 'img')
      made.parts[0].setAttribute('aria-label', `${(caption?.textContent ?? 'Chart').trim()}: ${summary}`)
    }
    figure.dataset.chartState = 'drawn'
    const fit = fitOf(type, data)
    if (fit === '') delete figure.dataset.chartFit
    else figure.dataset.chartFit = fit

    /* it draws itself once, when the reader gets to it; a redraw after a resize stays still */
    if (figure.cSeen === true) return
    if (calm || !('IntersectionObserver' in window)) { figure.cSeen = true; return }
    figure.classList.add('c-wait')
    made.wait?.()
    const watcher = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return
      watcher.disconnect()
      figure.cSeen = true
      figure.getBoundingClientRect()
      figure.classList.remove('c-wait')
      made.enter()
    }, { threshold: 0.2 })
    watcher.observe(figure)
  }

  /* ---------- a trend line beside a number ---------- */

  function spark (el) {
    if (el.dataset.sparkState !== undefined) return
    const values = (el.dataset.spark ?? '').split(/[\s,;]+/).map((part) => readNumber(part)?.value).filter((value) => value !== undefined)
    if (values.length < 2) {
      el.dataset.sparkState = 'error'
      console.error(`chart.js: data-spark needs two or more numbers, got "${el.dataset.spark ?? ''}"`)
      return
    }
    el.dataset.sparkState = 'drawn'
    const width = 88
    const height = 28
    const low = Math.min(...values)
    const span = Math.max(...values) - low || 1
    const points = values.map((value, index) => [3 + (index / (values.length - 1)) * (width - 8), height - 4 - ((value - low) / span) * (height - 8)])
    const d = points.map(([px, py], index) => `${index === 0 ? 'M' : 'L'}${px.toFixed(1)} ${py.toFixed(1)}`).join(' ')
    const svg = svgEl('svg', { viewBox: `0 0 ${width} ${height}`, 'aria-hidden': 'true', preserveAspectRatio: 'none' })
    /* the element itself is the picture: its own aria-label says more than the numbers can */
    el.setAttribute('role', 'img')
    if (!el.hasAttribute('aria-label')) el.setAttribute('aria-label', `Trend from ${values[0]} to ${values.at(-1)}`)
    svg.append(svgEl('path', { d: `${d} L${points.at(-1)[0].toFixed(1)} ${height} L${points[0][0].toFixed(1)} ${height} Z`, fill: 'currentColor', opacity: 0.12 }))
    const path = svgEl('path', { d, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.75, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'vector-effect': 'non-scaling-stroke' })
    const [ex, ey] = points.at(-1)
    svg.append(path, svgEl('circle', { cx: ex, cy: ey, r: 2.5, fill: 'currentColor' }))
    el.replaceChildren(svg)
    if (calm || !('IntersectionObserver' in window)) return
    const length = path.getTotalLength()
    path.style.strokeDasharray = `${length}`
    path.style.strokeDashoffset = `${length}`
    const watcher = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return
      watcher.disconnect()
      path.style.transition = 'stroke-dashoffset 900ms cubic-bezier(0.22, 1, 0.36, 1) 200ms'
      path.style.strokeDashoffset = '0'
    }, { threshold: 0.2 })
    watcher.observe(el)
  }

  /* ---------- finding charts, now and later ---------- */

  const widths = new WeakMap()
  const resized = new ResizeObserver((entries) => {
    for (const entry of entries) {
      const before = widths.get(entry.target)
      const now = Math.round(entry.contentRect.width)
      if (before !== undefined && Math.abs(before - now) < 24) continue
      widths.set(entry.target, now)
      if (before !== undefined || entry.target.dataset.chartState === 'pending') draw(entry.target)
    }
  })
  function adopt (figure) {
    if (figure.dataset.chartState !== undefined) return
    figure.dataset.chartState = 'pending'
    if (figure.clientWidth > 0) {
      draw(figure)
      widths.set(figure, Math.round(figure.clientWidth))
    }
    resized.observe(figure)
  }
  function scan () {
    document.querySelectorAll('[data-chart]').forEach(adopt)
    document.querySelectorAll('[data-spark]').forEach(spark)
  }
  const start = () => {
    scan()
    new MutationObserver(() => scan()).observe(document.body, { childList: true, subtree: true })
  }
  const ready = () => Promise.race([document.fonts?.ready ?? Promise.resolve(), new Promise((resolve) => setTimeout(resolve, 1200))]).then(start)
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready)
  else ready()
})()
