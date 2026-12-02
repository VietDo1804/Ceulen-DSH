// Runtime half of the UX gate: opens the page in Chrome (via the repo's own
// CDP client) and checks what stylesheet text cannot — focus indicators by
// actually focusing, accessible names, heading order, tap targets, overflow,
// document meta, and approximate contrast against the inherited background.
//
// ponytail: reuses runInteraction from the web module's vendored CDP client.
// No Playwright, no axe-core, no new dependency.

import { runInteraction } from '../../vendor/ceulen/web/cdp.js'
import { assertCaptureScope } from '../web/index.js'
import { errorMessage } from '../../core/tools.js'

export type Severity = 'high' | 'medium' | 'low'

export interface RuntimeFinding {
  severity: Severity
  check: string
  message: string
  detail?: string
}

export interface MotionSummary {
  /** Distinct CSS animation names in use. */
  animations: number
  /** Distinct element kinds that declare a transition. */
  transitions: number
  /** Animations tied to scroll position, which have no clock to sample. */
  scrollLinked: number
}

export interface RuntimeAudit {
  url: string
  viewports: number[]
  /** Deduped across viewports; `seenAt` lists the widths where it fired. */
  findings: Array<RuntimeFinding & { seenAt: number[] }>
  /** PNG base64 for the two viewports worth showing the model. */
  shots: Array<{ width: number; base64: string }>
  /** What the stylesheets declare outside the reduced-motion fallback. */
  motion?: MotionSummary
  /** Page-load animation frames, only when `motion` was requested. */
  frames?: Array<{ at: number; base64: string }>
  /** Why no frames came back, when frames were requested. */
  framesNote?: string
  /** Set when the page could not be rendered at all (no PASS is claimed). */
  inconclusive?: string
  /** The page's stylesheet text was read for `:hover` rules that move things. */
  hoverChecked?: boolean
  /** DESIGN.md named a content width or signature parts, and a wide viewport checked them. */
  layoutChecked?: boolean
}

const DEFAULT_VIEWPORTS = [360, 390, 768, 1024, 1440, 1920]
const HEIGHTS: Record<number, number> = { 360: 800, 390: 844, 768: 1024, 1024: 768, 1440: 900, 1920: 1080 }

/** Validates the caller's tier list: 320–3840 px, deduped, ascending, max 6. */
export function resolveViewports(input: unknown): number[] {
  if (input === undefined) return [...DEFAULT_VIEWPORTS]
  if (!Array.isArray(input) || input.length === 0) throw new Error('`viewports` must be a non-empty array of pixel widths.')
  const widths = [...new Set(input.map((value) => {
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error('`viewports` entries must be numbers.')
    const width = Math.round(value)
    if (width < 320 || width > 3840) throw new Error(`Viewport ${width} is outside 320–3840.`)
    return width
  }))].sort((a, b) => a - b)
  if (widths.length > 6) throw new Error('At most 6 viewports per run.')
  return widths
}

/**
 * Runs in the page, not in Node. `runRuntimeAudit` sends `pageChecks.toString()`
 * through CDP, so this function must stay self-contained: no imports, no
 * module-scope constants.
 */
export function pageChecks(): RuntimeFinding[] {
  const findings: RuntimeFinding[] = []
  const add = (severity: Severity, check: string, message: string, detail?: string): void => {
    findings.push(detail === undefined ? { severity, check, message } : { severity, check, message, detail })
  }
  const vw = window.innerWidth

  const docW = document.documentElement.scrollWidth
  if (docW > vw + 1) {
    const wide = Array.from(document.querySelectorAll('*'))
      .filter((el) => el.getBoundingClientRect().right > vw + 1)
      .slice(0, 5)
      .map((el) => {
        const cls = typeof el.className === 'string' && el.className.trim() !== '' ? `.${el.className.trim().split(/\s+/)[0]}` : ''
        return el.tagName.toLowerCase() + cls
      })
    add('high', 'horizontal-overflow', `page is ${docW}px wide — horizontal scroll`, wide.join(', '))
  }

  const imgs = Array.from(document.querySelectorAll('img'))
  const noAlt = imgs.filter((im) => im.getAttribute('alt') === null)
  if (noAlt.length > 0) add('high', 'img-alt', `${noAlt.length}/${imgs.length} <img> missing alt`)
  const unsized = imgs.filter((im) => !im.getAttribute('width') || !im.getAttribute('height'))
  if (unsized.length > 0) add('medium', 'unsized-media', `${unsized.length}/${imgs.length} <img> without width/height (CLS risk)`)

  const controls = Array.from(document.querySelectorAll('button, a[href]'))
  const nameless = controls.filter((el) => {
    const text = (el.textContent ?? '').trim()
    const label = el.getAttribute('aria-label') ?? el.getAttribute('title')
    const imgAlt = el.querySelector('img[alt]:not([alt=""])')
    return text === '' && !label && imgAlt === null
  })
  if (nameless.length > 0) add('high', 'accessible-name', `${nameless.length} of ${controls.length} controls have no accessible name`)

  const h1 = document.querySelectorAll('h1')
  if (h1.length === 0) add('medium', 'headings', 'no <h1> on the page')
  else if (h1.length > 1) add('low', 'headings', `${h1.length} <h1> elements (expected 1)`)

  if (document.querySelector('meta[name=viewport]') === null) add('high', 'viewport-meta', 'missing meta[name=viewport]')
  if (document.documentElement.getAttribute('lang') === null) add('medium', 'html-lang', 'missing lang attribute on <html>')

  if (vw <= 480) {
    const small = Array.from(document.querySelectorAll('a,button,[role=button],input,select')).filter((el) => {
      let rect = el.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return false
      // WCAG 2.5.8 exempts links inline in a sentence: their size is bounded
      // by the line-height of surrounding text, not by the link.
      if (el.tagName === 'A' && getComputedStyle(el).display === 'inline') return false
      // A checkbox or radio is pressed through its label, so the label is the target.
      const type = (el.getAttribute('type') ?? '').toLowerCase()
      if (el.tagName === 'INPUT' && (type === 'checkbox' || type === 'radio')) {
        const id = el.getAttribute('id')
        const label = el.closest('label') ?? (id === null ? null : document.querySelector(`label[for="${id.replace(/"/g, '\\"')}"]`))
        if (label !== null) rect = label.getBoundingClientRect()
      }
      return rect.width < 44 || rect.height < 44
    })
    if (small.length > 0) {
      const sample = small.slice(0, 4).map((el) => {
        const rect = el.getBoundingClientRect()
        const cls = typeof el.className === 'string' && el.className.trim() !== '' ? `.${el.className.trim().split(/\s+/)[0]}` : ''
        return `${el.tagName.toLowerCase()}${cls} ${Math.round(rect.width)}x${Math.round(rect.height)}`
      })
      add('medium', 'tap-target', `${small.length} targets < 44x44`, `${sample.join(', ')}: give each min-height: 44px and min-width: 44px with display: inline-flex and align-items: center at this width`)
    }
  }

  // A diagram written for the kit that never became a drawing: the kit file is
  // missing, or a line did not parse. Either way the reader sees raw lines.
  const diagrams = Array.from(document.querySelectorAll('[data-diagram]'))
  const undrawn = diagrams.filter((el) => el.querySelector('svg') === null)
  if (undrawn.length > 0) {
    const error = undrawn.map((el) => el.querySelector('.d-error')?.textContent ?? '').find((text) => text !== '')
    add('high', 'diagram', `${undrawn.length}/${diagrams.length} diagram(s) show their source lines instead of a drawing`, error === undefined ? 'load diagram.js at the end of <body> (ux_kit copies it), and keep the lines in a <pre> directly inside <figure data-diagram>' : error.slice(0, 220))
  }

  // The same for a chart: data lines the reader sees as text.
  const charts = Array.from(document.querySelectorAll('[data-chart]'))
  const unplotted = charts.filter((el) => (el as HTMLElement).dataset.chartState !== 'drawn')
  if (unplotted.length > 0) {
    const error = unplotted.map((el) => el.querySelector('.c-error')?.textContent ?? '').find((text) => text !== '')
    add('high', 'chart', `${unplotted.length}/${charts.length} chart(s) show their data lines instead of a drawing`, error === undefined ? 'load chart.js at the end of <body> (ux_kit copies it), and keep the lines in a <pre> directly inside <figure data-chart="…">' : error.slice(0, 220))
  }

  // Drawn, but the type cannot show these lines: a donut whose parts are not
  // one whole, a fourth series in a colour already used. The kit knows what it
  // drew, so it leaves the reason on the figure.
  const misfit = charts.filter((el) => ((el as HTMLElement).dataset.chartFit ?? '') !== '')
  if (misfit.length > 0) {
    const reasons = misfit.slice(0, 4).map((el) => `"${(el.querySelector('figcaption')?.textContent ?? el.getAttribute('data-chart') ?? '').trim().replace(/\s+/g, ' ').slice(0, 40)}": ${(el as HTMLElement).dataset.chartFit}`)
    add('medium', 'chart-fit', `${misfit.length}/${charts.length} chart(s) use a type that cannot show their data`, reasons.join(' | '))
  }

  // A kit script the page loads and never calls: a diagram or chart the recipe
  // asked for was left out (seen 2026-12-02: diagram.js and chart.js linked on
  // a landing page with neither a figure nor a spark on it).
  const loaded = (file: string): boolean => Array.from(document.scripts).some((script) => new RegExp(`(?:^|/)${file.replace('.', '\\.')}(?:[?#]|$)`).test(script.getAttribute('src') ?? ''))
  if (loaded('diagram.js') && diagrams.length === 0) add('low', 'kit-unused', 'diagram.js is loaded but the page has no diagram', 'show how the subject works as `<figure data-diagram><pre>` lines such as `Write -> Sync: saved` (references/diagram.md): every product has a flow to show, from install to result')
  if (loaded('chart.js') && charts.length === 0 && document.querySelector('[data-spark]') === null) add('low', 'kit-unused', 'chart.js is loaded but the page has no chart or spark', 'chart a real number from the brief with `<figure data-chart><pre>` lines (references/chart.md), or remove the script tag. Never invent a number to fill a chart')

  // A submit button that starts disabled cannot be asked what is missing: the
  // reader fills what they think is everything and is left guessing.
  const locked = Array.from(document.querySelectorAll('form')).filter((form) => {
    if (form.getClientRects().length === 0) return false
    const submits = Array.from(form.querySelectorAll<HTMLButtonElement | HTMLInputElement>('button, input[type=submit]')).filter((el) => (el.getAttribute('type') ?? 'submit').toLowerCase() === 'submit')
    const open = Array.from(form.querySelectorAll<HTMLInputElement>('input, select, textarea')).some((el) => !['hidden', 'submit', 'button', 'reset', 'image'].includes(el.type) && !el.disabled && el.getClientRects().length > 0)
    return open && submits.length > 0 && submits.every((el) => el.disabled)
  })
  if (locked.length > 0) {
    const names = locked.slice(0, 3).map((form) => `"${(form.querySelector('button:disabled, input[type=submit]:disabled')?.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 30)}"`)
    add('medium', 'submit-disabled', `${locked.length} form(s) start with the submit button disabled`, `${names.join(', ')}: leave it enabled, and on submit say under each field what is missing. A disabled button gives no reason and cannot be asked for one`)
  }

  // What the reader can see: text, pictures, controls, and small decorated
  // boxes (bars, rules, shapes). Used by the two layout checks below.
  const seen = (el: Element): boolean => {
    for (let node: Element | null = el; node !== null; node = node.parentElement) {
      const style = getComputedStyle(node)
      if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) < 0.05) return false
      if (style.position === 'fixed') return false
    }
    return true
  }
  const pageY = window.scrollY
  const inked: Array<{ top: number; bottom: number }> = []
  const textBoxes: Array<{ el: Element; size: number; faint: boolean; rects: Array<{ left: number; right: number; top: number; bottom: number }> }> = []
  for (const el of Array.from(document.body.querySelectorAll('*'))) {
    const tag = el.tagName.toLowerCase()
    if (tag === 'script' || tag === 'style' || tag === 'option' || (tag !== 'svg' && el.closest('svg') !== null)) continue
    const box = el.getBoundingClientRect()
    if (box.width <= 2 || box.height <= 2 || !seen(el)) continue
    const style = getComputedStyle(el)
    const own = Array.from(el.childNodes).filter((node) => node.nodeType === 3 && (node.textContent ?? '').trim() !== '')
    const replaced = ['img', 'svg', 'canvas', 'video', 'iframe', 'input', 'button', 'select', 'textarea', 'hr'].includes(tag)
    const painted = style.backgroundImage !== 'none' || ((style.backgroundColor !== 'rgba(0, 0, 0, 0)' && style.backgroundColor !== 'transparent' || style.borderTopWidth !== '0px' || style.borderBottomWidth !== '0px') && box.height <= 240)
    if (own.length > 0 || replaced || painted) inked.push({ top: box.top + pageY, bottom: box.bottom + pageY })
    if (own.length === 0) continue
    const size = Number.parseFloat(style.fontSize)
    const alpha = /rgba?\([^)]*[,/]\s*([\d.]+)\s*\)$/.exec(style.color)
    // Only the part an ancestor does not clip away is on screen.
    const clip = { left: -1e9, right: 1e9, top: -1e9, bottom: 1e9 }
    for (let node = el.parentElement; node !== null; node = node.parentElement) {
      const flow = getComputedStyle(node)
      if (!/hidden|clip|auto|scroll/.test(`${flow.overflowX} ${flow.overflowY}`)) continue
      const frame = node.getBoundingClientRect()
      clip.left = Math.max(clip.left, frame.left); clip.right = Math.min(clip.right, frame.right)
      clip.top = Math.max(clip.top, frame.top); clip.bottom = Math.min(clip.bottom, frame.bottom)
    }
    const rects: Array<{ left: number; right: number; top: number; bottom: number }> = []
    for (const node of own) {
      const range = document.createRange()
      range.selectNodeContents(node)
      for (const rect of Array.from(range.getClientRects())) {
        if (rect.width < 2 || rect.height < 2) continue
        // A line box is taller than its letters: keep the middle, where the ink is.
        const trim = rect.height * 0.2
        const ink = { left: Math.max(rect.left, clip.left), right: Math.min(rect.right, clip.right), top: Math.max(rect.top + trim, clip.top), bottom: Math.min(rect.bottom - trim, clip.bottom) }
        if (ink.right - ink.left >= 2 && ink.bottom - ink.top >= 2) rects.push(ink)
      }
    }
    if (rects.length > 0) textBoxes.push({ el, size, faint: Number(style.opacity) < 0.3 || (alpha !== null && Number(alpha[1]) < 0.3), rects })
  }

  // An empty band: a stretch of the page, full width, where nothing renders.
  // Seen on a phone: a sidebar turned into a top bar kept its desktop height.
  inked.sort((a, b) => a.top - b.top)
  let reach = inked[0]?.bottom ?? 0
  let band: { from: number; to: number } | undefined
  for (const box of inked) {
    if (box.top - reach > (band === undefined ? 0 : band.to - band.from)) band = { from: reach, to: box.top }
    reach = Math.max(reach, box.bottom)
  }
  if (band !== undefined && band.to - band.from >= Math.max(360, window.innerHeight * 0.5)) {
    const gap = band
    const holder = Array.from(document.body.querySelectorAll('*')).filter((el) => {
      const rect = el.getBoundingClientRect()
      return rect.top + pageY <= gap.from + 1 && rect.bottom + pageY >= gap.to - 1 && el.closest('svg') === null
    }).pop()
    const name = holder === undefined ? '' : `${holder.tagName.toLowerCase()}${typeof holder.className === 'string' && holder.className.trim() !== '' ? `.${holder.className.trim().split(/\s+/)[0]}` : ''}`
    add('medium', 'empty-band', `nothing renders for ${Math.round(gap.to - gap.from)}px, from ${Math.round(gap.from)}px to ${Math.round(gap.to)}px down the page`, `${name === '' ? '' : `inside ${name}: `}something there keeps a height it does not need at this width (a min-height, a 100vh, a margin-top: auto, or a grid row that stretches); let it shrink to its content`)
  }

  // Text on text: a large word or numeral that runs under or over other text.
  // A faint watermark is a choice; ink on ink at full strength is a collision.
  const collisions: string[] = []
  const label = (el: Element): string => `${el.tagName.toLowerCase()} "${(el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 24)}"`
  const large = textBoxes.filter((box) => box.size >= 56 && !box.faint)
  for (const big of large) {
    for (const other of textBoxes) {
      if (other === big || other.faint || big.el.contains(other.el) || other.el.contains(big.el)) continue
      if (other.size >= 56 && textBoxes.indexOf(other) < textBoxes.indexOf(big)) continue
      let shared = 0
      let smaller = 0
      for (const a of other.rects) {
        smaller += (a.right - a.left) * (a.bottom - a.top)
        for (const b of big.rects) {
          const w = Math.min(a.right, b.right) - Math.max(a.left, b.left)
          const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
          if (w > 0 && h > 0) shared += w * h
        }
      }
      if (smaller > 0 && shared >= Math.max(240, smaller * 0.12)) {
        collisions.push(`${label(big.el)} (${Math.round(big.size)}px) and ${label(other.el)}`)
        break
      }
    }
  }
  if (collisions.length > 0) add('medium', 'text-overlap', `${collisions.length} large text block(s) sit on other text`, `${collisions.slice(0, 2).join('; ')}: give the large one its own grid column or row, or make it smaller at this width`)

  const fields = Array.from(document.querySelectorAll('input, select, textarea')).filter((el) => {
    const type = (el.getAttribute('type') ?? '').toLowerCase()
    return !['hidden', 'submit', 'button', 'reset', 'image'].includes(type)
  })
  const labelTargets = new Set(Array.from(document.querySelectorAll('label[for]')).map((label) => label.getAttribute('for')))
  const unlabelled = fields.filter((el) => {
    const id = el.getAttribute('id')
    if ((id !== null && labelTargets.has(id)) || el.closest('label') !== null) return false
    const aria = el.getAttribute('aria-label') ?? el.getAttribute('aria-labelledby') ?? el.getAttribute('title')
    return aria === null || aria.trim() === ''
  })
  if (unlabelled.length > 0) {
    const sample = unlabelled.slice(0, 3).map((el) => el.tagName.toLowerCase() + (el.getAttribute('placeholder') === null ? '' : `(placeholder "${(el.getAttribute('placeholder') ?? '').slice(0, 24)}")`))
    const hint = unlabelled.some((el) => el.getAttribute('placeholder') !== null) ? 'a placeholder is gone once typing starts, so it is not a label: ' : ''
    add('medium', 'unlabelled-input', `${unlabelled.length}/${fields.length} fields have no label`, `${sample.join(', ')}: ${hint}give each a <label for="…">, or an aria-label where the design has no room for one`)
  }

  const clippers = Array.from(document.querySelectorAll('p, span, h1, h2, h3, h4, li, td, th, label, button, a, div')).filter((el) => {
    const style = getComputedStyle(el)
    if (!/(?:hidden|clip)/.test(style.overflowX)) return false
    if ((el.textContent ?? '').trim() === '') return false
    // A marquee of repeated words is decoration, hidden from readers, and clips on purpose.
    if (el.closest('[aria-hidden="true"]') !== null) return false
    // Text for screen readers only is a 1px box that clips on purpose.
    const box = el.getBoundingClientRect()
    if (box.width <= 2 || box.height <= 2) return false
    return el.scrollWidth > el.clientWidth + 2
  })
  if (clippers.length > 0) {
    const sample = clippers.slice(0, 3).map((el) => `${el.tagName.toLowerCase()}${typeof el.className === 'string' && el.className.trim() !== '' ? `.${el.className.trim().split(/\s+/)[0]}` : ''}`)
    add('medium', 'clipped-text', `${clippers.length} element(s) clip their text`, sample.join(', '))
  }

  // Wasted space, as a lead (never high): a large block that renders nothing —
  // no text, no replaced content, no background, no border. The owner complaint
  // the deterministic gates could not see.
  const emptyBlocks = Array.from(document.querySelectorAll('main, section, div, aside, footer')).filter((el) => {
    const rect = el.getBoundingClientRect()
    if (rect.height < 480 || rect.width < vw * 0.5) return false
    if ((el.textContent ?? '').trim() !== '') return false
    if (el.querySelector('img, svg, canvas, video, iframe, input, button, select, textarea, table, ul, ol') !== null) return false
    const style = getComputedStyle(el)
    if (style.backgroundColor !== 'rgba(0, 0, 0, 0)' && style.backgroundColor !== 'transparent') return false
    if (style.backgroundImage !== 'none') return false
    if (style.boxShadow !== 'none') return false
    const border = ['borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth'] as const
    return border.every((side) => style[side] === '0px')
  })
  if (emptyBlocks.length > 0) {
    const tallest = emptyBlocks.reduce((max, el) => (el.getBoundingClientRect().height > max.getBoundingClientRect().height ? el : max))
    const rect = tallest.getBoundingClientRect()
    const cls = typeof tallest.className === 'string' && tallest.className.trim() !== '' ? `.${tallest.className.trim().split(/\s+/)[0]}` : ''
    add('low', 'wasted-space', `${emptyBlocks.length} block(s) over 480px tall render nothing; tallest ${Math.round(rect.height)}px`, `${tallest.tagName.toLowerCase()}${cls}`)
  }

  // This pass renders with motion reduced, so anything still running means the
  // fallback does not work; `*{animation:none}` without !important loses to any
  // class selector, and the stylesheet gate cannot see that.
  const stillMoving = document.getAnimations().filter((animation) => animation.playState === 'running')
  if (stillMoving.length > 0) add('medium', 'reduced-motion', `${stillMoving.length} animation(s) keep running with reduced motion on`, 'add !important to the fallback')

  // Wasted space between columns: a side column that stops far above its
  // neighbour leaves a hole no single element owns, so the empty-block check
  // above cannot see it. A narrow sticky column (a table of contents) follows
  // the reader, so it is exempt; a half-width one only hides the hole. Seen
  // 2026-12-02: told "or make it sticky", a model made both halves of a hero
  // sticky and left the gap where it was.
  if (vw >= 768) {
    const contentBottom = (el: Element): number => {
      let bottom = 0
      for (const node of Array.from(el.querySelectorAll('*'))) {
        if (node.children.length > 0) continue
        const rect = node.getBoundingClientRect()
        if (rect.width > 0 && rect.height > 0) bottom = Math.max(bottom, rect.bottom)
      }
      return bottom === 0 ? el.getBoundingClientRect().bottom : bottom
    }
    const followsScroll = (el: Element, row: Element): boolean => el.getBoundingClientRect().width <= row.getBoundingClientRect().width * 0.4 && [el, el.firstElementChild].some((node) => node !== null && /sticky|fixed/.test(getComputedStyle(node).position))
    let holes = 0
    let worst = 0
    let worstName = ''
    for (const row of Array.from(document.querySelectorAll('main, section, div, article'))) {
      if (!/grid|flex/.test(getComputedStyle(row).display)) continue
      const columns = Array.from(row.children).filter((el) => {
        const rect = el.getBoundingClientRect()
        return rect.width >= vw * 0.15 && rect.height > 0 && el.tagName !== 'NAV'
      })
      if (columns.length < 2) continue
      const longest = columns.reduce((max, el) => (contentBottom(el) > contentBottom(max) ? el : max))
      const span = longest.getBoundingClientRect()
      const end = contentBottom(longest)
      // In a bento grid a card below fills the space under a short one: the
      // column ends where the lowest item in its own lane ends.
      const laneEnd = (column: Element): number => {
        const own = column.getBoundingClientRect()
        return Math.max(...columns.filter((other) => other !== longest).filter((other) => {
          const rect = other.getBoundingClientRect()
          return rect.left < own.right - 1 && rect.right > own.left + 1
        }).map(contentBottom))
      }
      for (const column of columns) {
        if (column === longest || followsScroll(column, row)) continue
        const rect = column.getBoundingClientRect()
        const beside = rect.left >= span.right - 1 || rect.right <= span.left + 1
        const sameRow = rect.top < span.bottom && rect.bottom > span.top
        if (!beside || !sameRow) continue
        const gap = end - laneEnd(column)
        if (gap < 320 || gap < (end - span.top) * 0.3) continue
        holes++
        if (gap > worst) {
          worst = gap
          worstName = typeof column.className === 'string' && column.className.trim() !== '' ? `.${column.className.trim().split(/\s+/)[0]}` : column.tagName.toLowerCase()
        }
      }
    }
    if (holes > 0) add('low', 'uneven-columns', `${holes} column(s) end far above their neighbour; largest gap ${Math.round(worst)}px`, `${worstName}: fill the hole with the page's own content: move an item from the long column into this one, let the next block span both columns, or stack the two`)
  }

  const focusables = Array.from(document.querySelectorAll('a[href],button,input,select,textarea,[tabindex]:not([tabindex="-1"])')).filter((el) => {
    const style = getComputedStyle(el)
    if (style.display === 'none' || style.visibility === 'hidden') return false
    // Inside a hidden parent (a nav list folded away on a phone) it has no box
    // and cannot take focus, so it has no ring to show.
    if (el.getClientRects().length === 0) return false
    // A control the user cannot focus legitimately shows no focus ring.
    if ((el as HTMLInputElement).disabled) return false
    return el.getAttribute('aria-disabled') !== 'true'
  }).slice(0, 25)
  let noFocus = 0
  for (const el of focusables) {
    ;(el as HTMLElement).focus()
    const style = getComputedStyle(el)
    const outline = style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0
    const shadow = style.boxShadow !== '' && style.boxShadow !== 'none'
    if (!outline && !shadow) noFocus++
    ;(el as HTMLElement).blur()
  }
  if (noFocus > 0) add('high', 'focus-visible', `${noFocus}/${focusables.length} sampled controls show no focus indicator`)

  const toRgb = (value: string): { r: number; g: number; b: number; a: number } | null => {
    const match = value === '' ? null : value.match(/rgba?\(([^)]+)\)/)
    if (match === null || match[1] === undefined) return null
    const parts = match[1].split(',').map((part) => parseFloat(part))
    if (parts.length < 3 || parts.some((part) => Number.isNaN(part))) return null
    return { r: parts[0]!, g: parts[1]!, b: parts[2]!, a: parts[3] === undefined ? 1 : parts[3]! }
  }
  const luminance = (color: { r: number; g: number; b: number }): number => {
    const channel = (value: number): number => {
      const v = value / 255
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
    }
    return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b)
  }
  const ratioOf = (a: { r: number; g: number; b: number }, b: { r: number; g: number; b: number }): number => {
    const x = luminance(a)
    const y = luminance(b)
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
  }
  const backgroundOf = (el: Element): { r: number; g: number; b: number; a: number } => {
    let node: Element | null = el
    while (node !== null) {
      const color = toRgb(getComputedStyle(node).backgroundColor)
      if (color !== null && color.a !== 0) return color
      node = node.parentElement
    }
    return { r: 255, g: 255, b: 255, a: 1 }
  }
  let lowContrast = 0
  let sample = ''
  const textEls = Array.from(document.querySelectorAll('p,span,a,li,h1,h2,h3,h4,button,label,td'))
    // Decorative type (aria-hidden) is atmosphere; judging it as copy is noise.
    .filter((el) => (el.textContent ?? '').trim().length > 1 && (el as HTMLElement).offsetParent !== null && el.closest('[aria-hidden="true"]') === null)
    .slice(0, 120)
  for (const el of textEls) {
    const style = getComputedStyle(el)
    const fg = toRgb(style.color)
    if (fg === null) continue
    const size = parseFloat(style.fontSize)
    const bold = parseInt(style.fontWeight, 10) >= 700
    const need = size >= 24 || (size >= 18.66 && bold) ? 3 : 4.5
    const ratio = ratioOf(fg, backgroundOf(el))
    if (ratio < need - 0.05) {
      lowContrast++
      if (sample === '') sample = `${el.tagName.toLowerCase()}.${typeof el.className === 'string' ? el.className : ''} ${ratio.toFixed(2)}:1, need ${need}`
    }
  }
  if (lowContrast > 0) add('medium', 'contrast', `${lowContrast}/${textEls.length} sampled text nodes below AA`, sample)

  // A value the page failed to format reads as data, so nothing else flags it.
  // "undefined" is an ordinary word in a sentence, so only short text counts.
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  const broken = new Set<string>()
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const text = (node.nodeValue ?? '').trim()
    const parent = node.parentElement
    if (text === '' || parent === null || parent.closest('script, style, code, pre, kbd, samp, noscript') !== null) continue
    if (text.includes('[object Object]') || (text.length <= 40 && /(^|[^\w])(NaN|undefined)($|[^\w])/.test(text))) broken.add(text.slice(0, 60))
  }
  if (broken.size > 0) add('high', 'broken-text', `${broken.size} text value(s) failed to format`, [...broken].slice(0, 3).join(' | '))

  return findings
}

/**
 * Runs in the page, self-contained like `pageChecks`. Only a page written in
 * Vietnamese is checked: ă đ ơ ư and U+1EA0–U+1EF9 occur in no other language,
 * so English, French or Portuguese copy never triggers it.
 *
 * - `vi-glyphs`: a font without Vietnamese glyphs. The browser takes the letter
 *   from another font, or breaks ế into ê plus a loose accent. A web font's
 *   `unicode-range` says what it covers (Google Fonts serves a `vietnamese`
 *   subset only for families that have one); any other font is compared
 *   against two different fallbacks, which agree only when it drew the letter.
 * - `vi-fallback`: a fallback font with no Vietnamese (Georgia, Futura…): while
 *   the web font loads, or if it fails, ầ shows as "â`".
 * - `vi-mixed-font`: one family drawn by two typefaces, Vietnamese letters from
 *   one and the rest from another, so a word mixes designs.
 * - `vi-line-height`: a wrapped headline where the ink of a letter, marks
 *   included, touches the ink of the letter above it, descenders, dots below
 *   and commas included, so Ấn reads as Ận or Ổ sits on a comma.
 */
// Runs in Chrome via toString(), so Node coverage cannot see it; the runtime
// tests in test/ux-review.test.ts drive every branch that matters.
/* v8 ignore start -- @preserve */
export async function vietnameseChecks(): Promise<RuntimeFinding[]> {
  const findings: RuntimeFinding[] = []
  const add = (severity: Severity, check: string, message: string, detail: string): void => {
    findings.push({ severity, check, message, detail })
  }
  const VIET = /[ăđơưĂĐƠƯẠ-ỹ]/
  const body = document.body
  if (body === null) return findings
  const lang = (document.documentElement.getAttribute('lang') ?? '').toLowerCase()
  if (!lang.startsWith('vi') && ((body.textContent ?? '').match(/[ăđơưĂĐƠƯẠ-ỹ]/g)?.length ?? 0) < 3) return findings

  const visible = (el: Element): boolean => {
    const style = getComputedStyle(el)
    return style.display !== 'none' && style.visibility !== 'hidden' && el.closest('[aria-hidden="true"]') === null
  }
  const shown = (el: Element, ch: string): string => (getComputedStyle(el).textTransform === 'uppercase' ? ch.toLocaleUpperCase('vi') : ch)
  const unquote = (name: string): string => name.trim().replace(/^["']|["']$/g, '')
  const GENERIC = /^(serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-[a-z-]+|math|emoji|fangsong|-apple-system|BlinkMacSystemFont)$/i
  const name = (el: Element): string => el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className.trim() !== '' ? `.${el.className.trim().split(/\s+/)[0]}` : '')

  // Letters outside ASCII, per first-choice font, with the generic family the stack falls to.
  const groups = new Map<string, { family: string; font: string; full: string; fallbacks: string[]; generic: string; chars: Set<string> }>()
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const parent = node.parentElement
    const text = node.nodeValue ?? ''
    if (parent === null || !/[\u0080-\uFFFF]/.test(text) || parent.closest('script, style, noscript, svg') !== null || !visible(parent)) continue
    const style = getComputedStyle(parent)
    const stack = style.fontFamily.split(',').map(unquote)
    const family = stack[0] ?? ''
    if (family === '' || GENERIC.test(family)) continue
    const lower = stack.map((part) => part.toLowerCase())
    const generic = lower.some((part) => /monospace|mono$/.test(part)) ? 'monospace' : lower.some((part) => part === 'serif' || part === 'ui-serif') ? 'serif' : 'sans-serif'
    const key = `${family}|${style.fontWeight}|${style.fontStyle}`
    let group = groups.get(key)
    if (group === undefined) {
      const fallbacks = stack.slice(1).filter((part) => part !== '' && !GENERIC.test(part))
      group = { family, font: `${style.fontStyle} ${style.fontWeight} 48px "${family}"`, full: `${style.fontStyle} ${style.fontWeight} 48px ${style.fontFamily}`, fallbacks, generic, chars: new Set() }
      groups.set(key, group)
    }
    for (const ch of text) if (/[\u0080-\uFFFF]/.test(ch) && /\p{L}/u.test(ch)) group.chars.add(shown(parent, ch))
  }

  const ranges = (value: string): Array<[number, number]> => value.split(',').map((part) => part.trim().replace(/^u\+/i, '')).filter((part) => part !== '').map((part) => {
    if (part.includes('?')) return [parseInt(part.replace(/\?/g, '0'), 16), parseInt(part.replace(/\?/g, 'f'), 16)] as [number, number]
    const [from, to] = part.split('-')
    return [parseInt(from ?? '0', 16), parseInt(to ?? from ?? '0', 16)] as [number, number]
  })
  const canvas = document.createElement('canvas').getContext('2d')
  const signature = (font: string, fallback: string, ch: string): string => {
    if (canvas === null) return ''
    canvas.font = `${font}, ${fallback}`
    const m = canvas.measureText(ch)
    return [m.width, m.actualBoundingBoxAscent, m.actualBoundingBoxDescent, m.actualBoundingBoxLeft, m.actualBoundingBoxRight].map((v) => Math.round(v * 2)).join()
  }
  const drawnBy = (font: string, ch: string): boolean => signature(font, 'monospace', ch) === signature(font, 'serif', ch)

  const missingBy = new Map<string, { generic: string; chars: Set<string> }>()
  for (const group of groups.values()) {
    const chars = [...group.chars].filter((ch) => VIET.test(ch.normalize('NFC')))
    if (chars.length === 0) continue
    try {
      await Promise.race([document.fonts.load(group.font, chars.join('')), new Promise((done) => setTimeout(done, 3000))])
    } catch {
      // A face that fails to load leaves the fallback in place, which the comparison below reports.
    }
    const faces = Array.from(document.fonts).filter((face) => unquote(face.family) === group.family)
    const covered = faces.flatMap((face) => ranges(face.unicodeRange))
    const fullFace = covered.some(([from, to]) => from <= 0x20 && to >= 0x10ffff)
    let missing: string[]
    if (faces.length > 0 && !fullFace) {
      missing = chars.filter((ch) => {
        const code = ch.normalize('NFC').codePointAt(0) ?? 0
        return !covered.some(([from, to]) => code >= from && code <= to)
      })
    } else {
      // Not installed here at all: nothing to judge, the page names a font it cannot have.
      if (!drawnBy(group.font, 'a') && !drawnBy(group.font, 'H')) continue
      missing = chars.filter((ch) => !drawnBy(group.font, ch))
    }
    if (missing.length === 0) continue
    const seen = missingBy.get(group.family) ?? { generic: group.generic, chars: new Set<string>() }
    for (const ch of missing) seen.chars.add(ch)
    missingBy.set(group.family, seen)
  }
  if (missingBy.size > 0) {
    const SUGGEST: Record<string, string> = {
      monospace: 'Roboto Mono, IBM Plex Mono or Space Mono',
      serif: 'Playfair Display, Noto Serif or Lora',
      'sans-serif': 'Inter, Noto Sans or Be Vietnam Pro',
    }
    const families = [...missingBy.keys()]
    const detail = [...missingBy.entries()].map(([family, info]) => `"${family}" lacks ${[...info.chars].slice(0, 6).join(' ')}; use ${SUGGEST[info.generic] ?? SUGGEST['sans-serif']}`).join(' | ')
    add('high', 'vi-glyphs', `Vietnamese letters fall back to another font: ${families.map((family) => `"${family}"`).join(', ')} ${families.length === 1 ? 'has' : 'have'} no Vietnamese glyphs`, `${detail}. Load the family with its vietnamese subset, change the font name in DESIGN.md to match, then audit again`)
  }

  // A stack whose fallback has no Vietnamese shows "â`" for ầ while the web
  // font loads (display=swap), or for good if it never arrives. Desktop
  // system fonts the audit machine may not have, so judged by name.
  const NO_VIETNAMESE = new Set(['georgia', 'didot', 'futura', 'century gothic', 'rockwell', 'bodoni 72', 'baskerville', 'optima', 'hoefler text', 'american typewriter', 'big caslon'])
  const weakFallbacks = new Set<string>()
  for (const group of groups.values()) {
    if (![...group.chars].some((ch) => VIET.test(ch))) continue
    for (const part of group.fallbacks) if (NO_VIETNAMESE.has(part.toLowerCase())) weakFallbacks.add(part)
  }
  if (weakFallbacks.size > 0) {
    const names = [...weakFallbacks].map((part) => `"${part}"`).join(', ')
    add('medium', 'vi-fallback', `The font stack falls back to ${names}, which has no Vietnamese letters: until the web font loads, or if it fails, ầ shows as "â\`"`, 'Put a fallback with Vietnamese in its place: "Times New Roman" for serif, Arial or system-ui for sans, "Courier New" for mono. Change the CSS and DESIGN.md')
  }

  // One family drawn by two typefaces: Vietnamese letters from one font, the
  // rest from another (a unicode-range composite, or a fallback per letter).
  // A dot below changes neither the top of a letter nor its width, so ạ and a
  // measure alike in one design and apart across two.
  const PAIRS = ['aạ', 'eẹ', 'oọ', 'uụ', 'yỵ', 'AẠ', 'EẸ', 'OỌ', 'UỤ']
  const mixed: string[] = []
  for (const group of groups.values()) {
    if (canvas === null || missingBy.has(group.family) || ![...group.chars].some((ch) => VIET.test(ch)) || mixed.some((line) => line.startsWith(`"${group.family}"`))) continue
    try {
      await Promise.race([document.fonts.load(group.full, PAIRS.join('')), new Promise((done) => setTimeout(done, 3000))])
    } catch {
      // Measured as it renders.
    }
    canvas.font = group.full
    let apart = 0
    let sample = ''
    for (const pair of PAIRS) {
      const [plain, dotted] = [...pair]
      const a = canvas.measureText(plain ?? '')
      const b = canvas.measureText(dotted ?? '')
      if (Math.abs(a.actualBoundingBoxAscent - b.actualBoundingBoxAscent) > 1 || Math.abs(a.width - b.width) > 1) {
        apart++
        if (sample === '') sample = `${dotted} is ${Math.round(b.actualBoundingBoxAscent)}px tall and ${Math.round(b.width)}px wide, ${plain} ${Math.round(a.actualBoundingBoxAscent)}px and ${Math.round(a.width)}px at 48px`
      }
    }
    if (apart >= 2) mixed.push(`"${group.family}": ${sample}`)
  }
  if (mixed.length > 0) {
    add('high', 'vi-mixed-font', `Vietnamese letters are drawn by a different typeface than the letters around them in ${mixed.length} font(s), so one word mixes two designs`, `${mixed.slice(0, 2).join(' | ')}. Use one family that has Vietnamese for this text; never assemble one from two fonts with unicode-range. If the request named a font without Vietnamese, use the closest family that has it and say why in your report`)
  }

  // Wrapped headlines: the ink of each letter, marks included, must clear the
  // ink of the letter above it, descenders, dots below and commas included, or
  // Ấn reads as Ận and Ổ sits on a comma. Each letter is measured in its own
  // font, so an italic run is judged as italic, and only letters that sit over
  // each other count.
  const crowded: string[] = []
  for (const el of Array.from(document.querySelectorAll('h1, h2, h3, h4, [data-words]'))) {
    if (canvas === null || !visible(el) || !VIET.test(el.textContent ?? '')) continue
    const style = getComputedStyle(el)
    const size = parseFloat(style.fontSize)
    const lineHeight = parseFloat(style.lineHeight)
    if (!Number.isFinite(lineHeight) || size < 20) continue
    const inks: Array<{ baseline: number; left: number; right: number; top: number; bottom: number; ch: string }> = []
    const range = document.createRange()
    const texts = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    let budget = 600
    for (let node = texts.nextNode(); node !== null && budget > 0; node = texts.nextNode()) {
      const parent = node.parentElement
      if (parent === null) continue
      const own = getComputedStyle(parent)
      canvas.font = `${own.fontStyle} ${own.fontWeight} ${own.fontSize} ${own.fontFamily}`
      const ascent = canvas.measureText('H').fontBoundingBoxAscent
      const value = node.nodeValue ?? ''
      for (let i = 0; i < value.length && budget > 0; i++, budget--) {
        const raw = value[i] ?? ''
        if (/\s/.test(raw)) continue
        range.setStart(node, i)
        range.setEnd(node, i + 1)
        const rect = range.getBoundingClientRect()
        if (rect.width === 0 && rect.height === 0) continue
        const ch = shown(parent, raw)
        const m = canvas.measureText(ch)
        const baseline = rect.top + ascent
        inks.push({ baseline, left: rect.left - m.actualBoundingBoxLeft, right: rect.left + m.actualBoundingBoxRight, top: baseline - m.actualBoundingBoxAscent, bottom: baseline + m.actualBoundingBoxDescent, ch })
      }
    }
    const baselines: number[] = []
    for (const ink of [...inks].sort((x, y) => x.baseline - y.baseline)) {
      if (baselines.length === 0 || ink.baseline - (baselines.at(-1) ?? 0) > size * 0.5) baselines.push(ink.baseline)
    }
    if (baselines.length < 2) continue
    const lineOf = (ink: { baseline: number }): number => baselines.findIndex((value) => Math.abs(value - ink.baseline) <= size * 0.5)
    let worst = 0
    let pair = ''
    for (const lower of inks) {
      const row = lineOf(lower)
      if (row <= 0) continue
      for (const upper of inks) {
        if (lineOf(upper) !== row - 1 || upper.right - 0.5 <= lower.left || lower.right - 0.5 <= upper.left) continue
        const overlap = upper.bottom + size * 0.02 - lower.top
        if (overlap > worst) {
          worst = overlap
          pair = `"${lower.ch}" touches "${upper.ch}" above`
        }
      }
    }
    if (worst <= 0) continue
    const need = Math.ceil(((lineHeight + worst) / size) * 100) / 100
    crowded.push(`${name(el)}: line-height ${(lineHeight / size).toFixed(2)}, ${pair}; needs ${need.toFixed(2)}`)
  }
  if (crowded.length > 0) add('medium', 'vi-line-height', `${crowded.length} headline(s) set Vietnamese marks into the line above`, `${crowded.slice(0, 3).join(' | ')}. Raise line-height to the value given, here and in DESIGN.md`)

  return findings
}

/* v8 ignore stop -- @preserve */

/** One part a preset's signature cannot do without, as DESIGN.md's `## Audit parts` block names it. */
export interface DesignPart {
  name: string
  /** What to build, said to the model when the part is missing. */
  say: string
  /** Present when at least `min` (default 1) visible elements match, starting within `before` screens if given. */
  selector?: string
  min?: number
  /** A block in this token's colour, at least `width` of the page wide (default 1: edge to edge) and `height` px tall (default 120), starting within `before` screens (default 2). */
  band?: string
  width?: number
  height?: number
  before?: number
  /** A tilted element in this token's colour. */
  tilted?: string
}

/** What a preset asks of the rendered page beyond its colours. */
export interface DesignSpec {
  /** The content container: at most `max` px, with at least `gutter` px a side. */
  content?: { max: number; gutter: number }
  /** `edge`: the nav bar runs edge to edge inside the content gutter, not inside the container. */
  nav?: 'edge'
  parts?: DesignPart[]
}

/**
 * The JSON block under `## Audit parts` in DESIGN.md. Anything that does not
 * parse or has the wrong shape is dropped: a project's own DESIGN.md is free
 * text, and a check built from half a spec would fail pages for nothing.
 */
export function designSpec(design: string | undefined): DesignSpec | undefined {
  const block = design === undefined ? undefined : /^##\s+Audit parts\s*\n[\s\S]*?```json\s*\n([\s\S]*?)```/m.exec(design)?.[1]
  if (block === undefined) return undefined
  let raw: unknown
  try {
    raw = JSON.parse(block)
  } catch {
    return undefined
  }
  if (raw === null || typeof raw !== 'object') return undefined
  const { content, nav, parts } = raw as { content?: { max?: unknown; gutter?: unknown }; nav?: unknown; parts?: unknown }
  const spec: DesignSpec = {}
  if (typeof content?.max === 'number' && typeof content.gutter === 'number' && content.max > 0 && content.gutter >= 0) spec.content = { max: content.max, gutter: content.gutter }
  // The nav is measured against the gutter, so it needs the content block too.
  if (nav === 'edge' && spec.content !== undefined) spec.nav = 'edge'
  const text = (value: unknown): value is string => typeof value === 'string' && value.trim() !== ''
  const token = (value: unknown): value is string => typeof value === 'string' && /^--[a-z0-9-]+$/i.test(value)
  const kept = (Array.isArray(parts) ? parts : []).filter((part): part is DesignPart => {
    if (part === null || typeof part !== 'object') return false
    const { name, say, selector, band, tilted, min, before, width, height } = part as Record<string, unknown>
    // Measures, when given, are positive numbers; a width is a share of the page.
    const measure = (value: unknown, most = Infinity): boolean => value === undefined || (typeof value === 'number' && value > 0 && value <= most)
    return text(name) && text(say) && [text(selector), token(band), token(tilted)].filter(Boolean).length === 1 &&
      measure(min) && measure(before) && measure(width, 1) && measure(height)
  })
  if (kept.length > 0) spec.parts = kept
  return spec.content === undefined && spec.parts === undefined ? undefined : spec
}

/**
 * Runs in the page at wide viewports, self-contained like `pageChecks`; the
 * spec comes in as a JSON argument. Measures how wide the content runs (the
 * median width of what sits inside each full-width band) and looks for the
 * signature parts DESIGN.md names. Seen 2026-12-02: two models built the same
 * landing page, one at 1320px and one at 1180px, and the narrow one read as
 * the weaker page even though its motion was better.
 */
export function layoutChecks(spec: DesignSpec): RuntimeFinding[] {
  const findings: RuntimeFinding[] = []
  // The page's own width: innerWidth counts a classic scrollbar, which no band can cover.
  const vw = document.documentElement.clientWidth
  const shown = (el: Element): boolean => {
    const style = getComputedStyle(el)
    return style.display !== 'none' && style.visibility !== 'hidden' && el.getClientRects().length > 0
  }

  if (spec.content !== undefined) {
    const widths: number[] = []
    const walk = (el: Element, depth: number): void => {
      if (depth > 8) return
      let left = Number.POSITIVE_INFINITY
      let right = Number.NEGATIVE_INFINITY
      for (const kid of Array.from(el.children)) {
        if (['SCRIPT', 'STYLE', 'TEMPLATE', 'svg'].includes(kid.tagName) || !shown(kid)) continue
        const style = getComputedStyle(kid)
        if (style.position === 'absolute' || style.position === 'fixed') continue
        const rect = kid.getBoundingClientRect()
        if (rect.width <= 0 || rect.height <= 0) continue
        if (rect.width >= vw - 2) {
          walk(kid, depth + 1)
          continue
        }
        left = Math.min(left, Math.max(rect.left, 0))
        right = Math.max(right, Math.min(rect.right, vw))
      }
      if (right - left >= vw * 0.4) widths.push(right - left)
    }
    walk(document.body, 0)
    if (widths.length > 0) {
      widths.sort((a, b) => a - b)
      const measured = Math.round(widths[Math.floor(widths.length / 2)]!)
      const { max, gutter } = spec.content
      const aim = Math.round(Math.min(max, vw - 2 * gutter))
      if (measured < aim - 48) {
        findings.push({
          severity: 'medium',
          check: 'content-width',
          message: `the content runs ${measured}px wide at ${window.innerWidth}px, where DESIGN.md asks for ${aim}px: ${Math.round((vw - measured) / 2)}px of empty margin a side instead of ${Math.round((vw - aim) / 2)}px`,
          detail: `give the container every section uses width: min(${max}px, 100% - ${2 * gutter}px) (tokens.css may name them --wrap and --gutter), and run the nav edge to edge inside the same gutter`,
        })
      }
    }
  }

  // The nav bar: where its first and last visible things sit against the page edges.
  // Seen 2026-12-02: told in DESIGN.md to run the nav edge to edge, a model kept it
  // inside the 1320px container twice, 300px in from each side at 1920px.
  if (spec.nav === 'edge' && spec.content !== undefined) {
    const nav = Array.from(document.querySelectorAll('nav, [role="navigation"]')).find((el) => shown(el) && el.getBoundingClientRect().top + window.scrollY < 200)
    if (nav !== undefined) {
      let bar: Element = nav
      for (let up = nav.parentElement; up !== null && up !== document.body; up = up.parentElement) {
        const rect = up.getBoundingClientRect()
        if (rect.top + window.scrollY >= 200 || rect.height >= 240) break
        bar = up
      }
      let left = Number.POSITIVE_INFINITY
      let right = Number.NEGATIVE_INFINITY
      const take = (rect: DOMRect): void => {
        if (rect.width <= 0 || rect.height <= 0 || rect.width >= vw - 2) return
        left = Math.min(left, rect.left)
        right = Math.max(right, rect.right)
      }
      const walker = document.createTreeWalker(bar, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        if ((node.textContent ?? '').trim() === '' || node.parentElement === null || !shown(node.parentElement)) continue
        const range = document.createRange()
        range.selectNodeContents(node)
        for (const rect of Array.from(range.getClientRects())) take(rect)
      }
      for (const el of Array.from(bar.querySelectorAll('img, svg, button, input, a'))) if (shown(el)) take(el.getBoundingClientRect())
      const { gutter } = spec.content
      if (Number.isFinite(left) && Math.max(left, vw - right) > gutter + 24) {
        findings.push({
          severity: 'medium',
          check: 'nav-edge',
          message: `the nav starts ${Math.round(left)}px from the left edge and ends ${Math.round(vw - right)}px from the right at ${window.innerWidth}px, where DESIGN.md runs it edge to edge with a ${gutter}px gutter`,
          detail: `take the nav bar out of the content container: the bar spans the full width with padding-inline: var(--gutter) (at most ${gutter}px), the name at the left edge and the last link at the right edge. The sections below keep their container`,
        })
      }
    }
  }

  const missing: DesignPart[] = []
  for (const part of spec.parts ?? []) {
    const token = part.band ?? part.tilted
    let colour: string | undefined
    if (token !== undefined) {
      if (getComputedStyle(document.documentElement).getPropertyValue(token).trim() === '') continue
      const probe = document.createElement('i')
      probe.style.backgroundColor = `var(${token})`
      document.body.append(probe)
      colour = getComputedStyle(probe).backgroundColor
      probe.remove()
    }
    let found = false
    if (part.selector !== undefined) {
      let matches: Element[] = []
      try {
        matches = Array.from(document.querySelectorAll(part.selector)).filter(shown)
      } catch {
        continue
      }
      const reach = part.before
      if (reach !== undefined) matches = matches.filter((el) => el.getBoundingClientRect().top + window.scrollY < reach * window.innerHeight)
      found = matches.length >= (part.min ?? 1)
    } else if (part.band !== undefined) {
      const limit = (part.before ?? 2) * window.innerHeight
      // A part of the page is measured against the content, which stops growing at its max.
      const wide = (part.width ?? 1) >= 1 ? vw - 2 : (part.width ?? 1) * Math.min(vw, spec.content?.max ?? vw)
      let near: { name: string; width: number; top: number } | undefined
      for (const el of Array.from(document.body.querySelectorAll('*'))) {
        const rect = el.getBoundingClientRect()
        if (rect.height < (part.height ?? 120) || getComputedStyle(el).backgroundColor !== colour || !shown(el)) continue
        const top = rect.top + window.scrollY
        if (rect.width >= wide && top < limit) {
          found = true
          break
        }
        if (near === undefined || rect.width > near.width) near = { name: el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className.trim() !== '' ? `.${el.className.trim().split(/\s+/)[0]}` : ''), width: Math.round(rect.width), top: Math.round(top) }
      }
      // Say what was found instead, so the fix is not a guess.
      if (!found && near !== undefined) {
        const edge = wide >= vw - 2
        const why = near.width < wide ? (edge ? `${near.width}px wide, not the full ${vw}px` : `${near.width}px wide, under the ${Math.round(wide)}px asked for`) : `it starts ${near.top}px down, below the first ${Math.round(limit)}px`
        missing.push({ ...part, say: `${part.say}. var(${part.band}) fills ${near.name} now, but ${why}${edge ? ': run the band edge to edge (outside the container)' : ''}` })
        continue
      }
    } else if (part.tilted !== undefined) {
      found = Array.from(document.body.querySelectorAll('*')).some((el) => {
        const style = getComputedStyle(el)
        if (style.backgroundColor !== colour || !shown(el)) return false
        const matrix = /^matrix\(([^)]+)\)$/.exec(style.transform)?.[1]?.split(',').map(Number)
        const turned = matrix !== undefined && Math.abs(matrix[1] ?? 0) > 0.01
        return turned || (style.rotate !== '' && style.rotate !== 'none' && Number.parseFloat(style.rotate) !== 0)
      })
    }
    if (!found) missing.push(part)
  }
  if (missing.length > 0) {
    findings.push({
      severity: 'medium',
      check: 'preset-signature',
      message: `${missing.length} part(s) of this preset's signature are missing: ${missing.map((part) => part.name).join(', ')}. They are what makes the page this preset: build them, and do not finish with this finding`,
      // Each part keeps its own words: a cap on the whole line cut the last parts off (seen with five missing).
      detail: missing.map((part) => `${part.name}: ${part.say.slice(0, 480)}`).join(' | '),
    })
  }
  return findings
}

/** The colours a page really shows, by how much of it they cover. */
export function paletteChecks(): Array<{ hex: string; share: number; kind: 'surface' | 'text' }> {
  const hexOf = (value: string): string | null => {
    const parts = /^rgba?\(([^)]+)\)$/.exec(value)?.[1]?.split(/[,\s/]+/).filter((part) => part !== '').map(Number)
    if (parts === undefined || parts.length < 3 || (parts[3] ?? 1) < 1) return null
    return `#${parts.slice(0, 3).map((part) => Math.round(part).toString(16).padStart(2, '0')).join('')}`
  }
  const page = Math.max(document.documentElement.scrollWidth * document.documentElement.scrollHeight, 1)
  const surfaces = new Map<string, number>()
  const inks = new Map<string, number>()
  let letters = 0
  for (const el of [document.documentElement, ...document.body.querySelectorAll('*'), document.body]) {
    if (el.closest('svg, script, style') !== null) continue
    const style = getComputedStyle(el)
    const box = el.getBoundingClientRect()
    const surface = hexOf(style.backgroundColor)
    if (surface !== null) surfaces.set(surface, (surfaces.get(surface) ?? 0) + box.width * box.height)
    const own = [...el.childNodes].reduce((sum, node) => sum + (node.nodeType === Node.TEXT_NODE ? (node.nodeValue ?? '').trim().length : 0), 0)
    const ink = hexOf(style.color)
    if (own > 0 && ink !== null && box.width > 0) {
      inks.set(ink, (inks.get(ink) ?? 0) + own)
      letters += own
    }
  }
  return [
    ...[...surfaces].map(([hex, area]) => ({ hex, share: Math.min(area / page, 1), kind: 'surface' as const })),
    ...[...inks].map(([hex, count]) => ({ hex, share: count / Math.max(letters, 1), kind: 'text' as const })),
  ]
}

/** Colours covering a real part of the page that are nowhere near DESIGN.md. */
export function offPalette(shown: ReturnType<typeof paletteChecks>, design: string): string[] {
  const rgb = (hex: string): number[] => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16))
  const allowed = [...new Set([...design.matchAll(/#[0-9a-f]{6}\b/gi)].map((match) => match[0].toLowerCase()))].map(rgb)
  if (allowed.length < 3) return []
  const near = (hex: string): boolean => allowed.some((colour) => Math.hypot(...rgb(hex).map((part, i) => part - colour[i]!)) <= 14)
  return shown
    .filter((item) => item.share >= (item.kind === 'surface' ? 0.05 : 0.03) && !near(item.hex))
    .sort((a, b) => b.share - a.share)
    .slice(0, 5)
    .map((item) => `${item.hex} (${item.kind}, ${Math.round(item.share * 100)}%)`)
}

/**
 * Runs in the page, like pageChecks, so it must stay self-contained. Reads
 * computed styles, not stylesheet rules: Chrome throws SecurityError on
 * `sheet.cssRules` for an external stylesheet opened over file://, which would
 * report a page full of motion as static. Needs a load with motion on, so the
 * reduced-motion fallback does not hide what it is meant to measure.
 */
export function motionChecks(): { findings: RuntimeFinding[]; animations: number; transitions: number; scrollLinked: number } {
  const findings: RuntimeFinding[] = []
  const layout = /^(top|left|right|bottom|width|height|min-|max-|margin|padding|font-size|line-height|gap|grid|flex)/
  const seconds = (value: string): number => Math.max(0, ...value.split(',').map((part) => {
    const amount = parseFloat(part)
    if (Number.isNaN(amount)) return 0
    return part.trim().endsWith('ms') ? amount / 1000 : amount
  }))
  const nameOf = (el: Element): string => {
    const cls = typeof el.className === 'string' && el.className.trim() !== '' ? `.${el.className.trim().split(/\s+/)[0]}` : ''
    return el.tagName.toLowerCase() + cls
  }
  const names = new Set<string>()
  const moving = new Set<string>()
  const janky = new Set<string>()
  const slow = new Set<string>()
  for (const el of Array.from(document.querySelectorAll('body, body *')).slice(0, 4000)) {
    const style = getComputedStyle(el)
    if (style.transitionProperty !== 'none' && seconds(style.transitionDuration) > 0) {
      const name = nameOf(el)
      moving.add(name)
      const moved = style.transitionProperty.split(',').map((part) => part.trim()).filter((part) => part === 'all' || layout.test(part))
      // A skip link slides in from off-screen on purpose, once, on focus.
      if (moved.length > 0 && !/skip/i.test(name)) janky.add(`${name} (${moved.join(', ')})`)
      if (seconds(style.transitionDuration) > 1.2) slow.add(name)
    }
    if (style.animationName !== 'none') {
      for (const name of style.animationName.split(',')) names.add(name.trim())
      if (style.animationIterationCount !== 'infinite' && seconds(style.animationDuration) > 1.2) slow.add(nameOf(el))
    }
  }
  for (const animation of document.getAnimations()) {
    const label = (animation as Animation & { animationName?: string }).animationName
    if (label === undefined) continue
    const frames = (animation.effect as KeyframeEffect | null)?.getKeyframes() ?? []
    const props = frames.flatMap((frame) => Object.keys(frame)).map((prop) => prop.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`))
    const moved = [...new Set(props.filter((prop) => layout.test(prop)))]
    if (moved.length > 0) janky.add(`@keyframes ${label} (${moved.join(', ')})`)
  }
  // Every other pass renders with motion off, so an element sliding past the
  // edge only shows here: sample the timeline and measure the page at each point.
  // Scroll-driven animations have no clock, and setting currentTime on one throws.
  const all = document.getAnimations()
  const running = all.filter((animation) => animation.timeline === document.timeline)
  const ends = running.map((animation) => animation.effect?.getComputedTiming().endTime).filter((end): end is number => typeof end === 'number' && Number.isFinite(end))
  const span = Math.min(ends.length === 0 ? 1000 : Math.max(...ends), 4000)
  let widest = 0
  for (const animation of running) animation.pause()
  for (const fraction of [0, 0.25, 0.5, 0.75, 0.9, 1]) {
    for (const animation of running) animation.currentTime = span * fraction
    widest = Math.max(widest, document.documentElement.scrollWidth)
  }
  // Left at the end, a `backwards` animation stops being listed, and the frames need it.
  for (const animation of running) animation.currentTime = 0
  if (widest > window.innerWidth + 1) findings.push({ severity: 'medium', check: 'motion-overflow', message: `page grows to ${widest}px wide while animating: clip the moving element's parent` })
  if (janky.size > 0) findings.push({ severity: 'low', check: 'motion-layout', message: `${janky.size} kind(s) of element animate layout properties, which can stutter: use transform and opacity`, detail: [...janky].slice(0, 3).join('; ') })
  if (slow.size > 0) findings.push({ severity: 'low', check: 'motion-slow', message: `${slow.size} animation(s) run longer than 1.2s, which feels sluggish`, detail: [...slow].slice(0, 3).join(', ') })
  return { findings, animations: names.size, transitions: moving.size, scrollLinked: all.length - running.length }
}

/**
 * What only shows with motion on and a reader scrolling: list items that arrive
 * as they come in. Runs last, after the frames, because it scrolls.
 */
export async function arrivalChecks(): Promise<{ findings: RuntimeFinding[]; items: number; arrived: number }> {
  const findings: RuntimeFinding[] = []
  const root = document.documentElement
  const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

  let items: Element[] = []
  if (root.scrollHeight >= window.innerHeight * 2) {
    for (const parent of Array.from(document.querySelectorAll('body *')).slice(0, 4000)) {
      if (parent.children.length < 6 || parent.closest('nav, select, svg') !== null) continue
      const kids = Array.from(parent.children).filter((kid) => {
        const box = kid.getBoundingClientRect()
        return kid.tagName === parent.children[0]?.tagName && box.height >= 24 && box.top + window.scrollY >= window.innerHeight
      })
      if (kids.length >= 6 && kids.length > items.length) items = kids
    }
  }
  const arrived = new Set<Element>()
  if (items.length > 0) {
    const limit = root.scrollHeight - window.innerHeight
    for (let top = 0, steps = 0; top <= limit + 200 && steps < 120; top += 200, steps++) {
      window.scrollTo({ top, behavior: 'instant' })
      await wait(60)
      for (const item of items) {
        const box = item.getBoundingClientRect()
        if (box.bottom <= 0 || box.top >= window.innerHeight) continue
        const moving = item.getAnimations({ subtree: true }).some((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
        if (moving || Number(getComputedStyle(item).opacity) < 0.98) arrived.add(item)
      }
    }
    if (arrived.size < items.length / 2) {
      findings.push({ severity: 'low', check: 'motion-arrival', message: `only ${arrived.size} of ${items.length} list items move as they scroll in, so the page goes still below the first screen`, detail: 'put data-arrive on each item (motion kit, references/motion.md in ux-design)' })
    }
  }
  return { findings, items: items.length, arrived: arrived.size }
}

/**
 * Time labels on a drawn chart must agree with each other, and a peak named in
 * the text must sit on the line. No label is trusted alone: the fit that most
 * labels agree on decides. Edges use offsetWidth, because a mark frozen at the
 * start of its arrival is scaled down around its centre.
 */
export function chartChecks(): { findings: RuntimeFinding[] } {
  const findings: RuntimeFinding[] = []
  const clockOf = (hours: string, minutes: string): string => `${hours.padStart(2, '0')}:${minutes}`
  for (const svg of document.querySelectorAll<SVGSVGElement>('svg[data-draw]')) {
    const box = svg.getBoundingClientRect()
    const holder = svg.parentElement
    if (box.width === 0 || holder === null) continue
    const unplaced = [...holder.querySelectorAll<HTMLElement>('[data-time]:not(.m-timed)')].map((el) => el.dataset.time)
    if (unplaced.length > 0) {
      findings.push({
        severity: 'high',
        check: 'chart-time',
        message: `Chart labels were not placed, so they are missing or in the wrong spot: ${unplaced.join(', ')}`,
        detail: 'Each data-time must fall between data-start and data-end on the svg, in the same format, and the page must load motion.js.',
      })
    }
    const labels: Array<{ text: string; at: number; spots: number[] }> = []
    for (const el of holder.querySelectorAll('*')) {
      if (el.children.length > 0 || el.matches('desc, title')) continue
      const match = /^(\d{1,2}):(\d{2})\b/.exec((el.textContent ?? '').trim())
      const rect = el.getBoundingClientRect()
      if (match === null || rect.width === 0 || rect.bottom < box.top - 48 || rect.top > box.bottom + 48) continue
      const centre = (rect.left + rect.right) / 2 - box.left
      const half = (el instanceof HTMLElement ? el.offsetWidth : rect.width) / 2
      labels.push({ text: clockOf(match[1]!, match[2]!), at: Number(match[1]) * 60 + Number(match[2]), spots: [centre, centre - half, centre + half] })
    }
    if (labels.length < 3) continue
    labels.sort((a, b) => a.spots[0]! - b.spots[0]!)
    for (let i = 1; i < labels.length; i++) if (labels[i]!.at < labels[i - 1]!.at - 720) labels[i]!.at += 1440

    const tolerance = box.width * 0.025
    let best = { fits: 0, miss: Infinity, slope: 0, x: 0, at: 0 }
    for (const first of labels) {
      for (const second of labels) {
        if (second.at <= first.at) continue
        for (const x of first.spots) {
          for (const y of second.spots) {
            const slope = (y - x) / (second.at - first.at)
            if (slope <= 0) continue
            let fits = 0
            let miss = 0
            for (const label of labels) {
              const gap = Math.min(...label.spots.map((spot) => Math.abs(spot - (x + slope * (label.at - first.at)))))
              if (gap <= tolerance) fits++
              miss += Math.min(gap, tolerance)
            }
            if (fits > best.fits || (fits === best.fits && miss < best.miss)) best = { fits, miss, slope, x, at: first.at }
          }
        }
      }
    }
    if (best.fits < 2) continue
    const xOf = (at: number): number => best.x + best.slope * (at - best.at)
    const off = labels.filter((label) => Math.min(...label.spots.map((spot) => Math.abs(spot - xOf(label.at)))) > tolerance)
    if (off.length > 0) {
      const worst = off.map((label) => `${label.text} is ${Math.round(Math.abs(label.spots[0]! - xOf(label.at)) / box.width * 100)}% of the width off`)
      findings.push({
        severity: 'high',
        check: 'chart-time',
        message: `Chart time labels do not match the line: ${worst.join(', ')}`,
        detail: 'Do not place them by hand: put data-start and data-end on the svg and data-time on each label, and the motion kit places them.',
      })
    }

    const scope = svg.closest<HTMLElement>('section, article, figure') ?? holder
    const said = /\bpeak\w*\b[\s\S]{0,40}?\b(\d{1,2}):(\d{2})\b/i.exec(scope.innerText)
    const line = svg.querySelector<SVGGeometryElement>('[data-line]') ?? svg.querySelector<SVGGeometryElement>('path, polyline')
    const matrix = svg.getScreenCTM()
    if (said === null || line === null || matrix === null) continue
    const points = Array.from({ length: 400 }, (_, i) => line.getPointAtLength(line.getTotalLength() * i / 399))
    const top = points.reduce((low, point) => (point.y < low.y ? point : low))
    const bottom = Math.max(...points.map((point) => point.y))
    let claimed = Number(said[1]) * 60 + Number(said[2])
    if (claimed < labels[0]!.at - 720) claimed += 1440
    const claimedX = (xOf(claimed) + box.left - matrix.e) / matrix.a
    const reach = tolerance / matrix.a
    const there = Math.min(...points.filter((point) => Math.abs(point.x - claimedX) <= reach).map((point) => point.y), bottom)
    if (there - top.y > (bottom - top.y) * 0.05) {
      const at = Math.round(best.at + ((matrix.a * top.x + matrix.e - box.left) - best.x) / best.slope) % 1440
      // Labels that disagree give no clock worth repeating, so name a time only when they agree.
      const peak = off.length > 0 ? 'the line is not at its top there' : `the line peaks near ${clockOf(String(Math.floor(at / 60)), String(at % 60).padStart(2, '0'))}`
      findings.push({
        severity: 'high',
        check: 'chart-peak',
        message: `The text puts the peak at ${clockOf(said[1]!, said[2]!)}, but ${peak}`,
        detail: 'Read the time off the series and put that in the text.',
      })
    }
  }
  return { findings }
}

/**
 * What a form says when it is submitted with a required field empty. Runs in
 * the page and last of all, because it submits. Only a form that took
 * validation away from the browser (`novalidate`) is tried: the browser would
 * have named the empty field, so now the page has to. Nothing leaves the page:
 * the network calls are replaced first, and a submit the page lets through is
 * stopped at the window.
 *
 * Seen in live runs: fields that turn red with no word about what to type, and
 * messages that appear in words but are tied to nothing a screen reader reads.
 */
/* v8 ignore start -- @preserve */
export async function formChecks(): Promise<{ findings: RuntimeFinding[]; forms: number }> {
  const findings: RuntimeFinding[] = []
  const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
  const seen = (el: Element): boolean => {
    if (el.getClientRects().length === 0) return false
    for (let node: Element | null = el; node !== null; node = node.parentElement) {
      const style = getComputedStyle(node)
      if (style.visibility === 'hidden' || Number(style.opacity) < 0.05) return false
    }
    return true
  }
  type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
  const missing = (form: HTMLFormElement): Field[] => Array.from(form.querySelectorAll<Field>('input, select, textarea')).filter((el) => {
    if (['hidden', 'submit', 'button', 'reset', 'image'].includes(el.type) || el.disabled) return false
    if (!el.required && el.getAttribute('aria-required') !== 'true') return false
    return el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio') ? !el.checked : el.value.trim() === ''
  })
  const candidates = Array.from(document.querySelectorAll('form')).filter((form) => form.noValidate && form.closest('[role=search]') === null && missing(form).length > 0).slice(0, 3)
  if (candidates.length === 0) return { findings, forms: 0 }

  const quiet = new Promise<Response>(() => {})
  try {
    window.fetch = () => quiet
    XMLHttpRequest.prototype.send = () => {}
    navigator.sendBeacon = () => true
  } catch {
    // A page that froze these cannot be tried safely.
    return { findings, forms: 0 }
  }
  window.addEventListener('submit', (event) => event.preventDefault())

  // Where a form can answer: in itself, in what its fields point at, and in a
  // live region anywhere. The rest of the page is left out, because a number
  // counting up as it scrolls into view would read as an answer.
  const LIVE = '[role=alert], [role=status], [aria-live], output'
  const shownText = (form: HTMLFormElement): Set<string> => {
    const pointed = Array.from(form.querySelectorAll('[aria-describedby], [aria-errormessage]')).flatMap((el) => `${el.getAttribute('aria-describedby') ?? ''} ${el.getAttribute('aria-errormessage') ?? ''}`.split(/\s+/)).map((id) => (id === '' ? null : document.getElementById(id)))
    const texts = new Set<string>()
    for (const root of [form, ...Array.from(document.querySelectorAll(LIVE)), ...pointed]) {
      if (root === null) continue
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        const text = (node.nodeValue ?? '').trim()
        const parent = node.parentElement
        if (text !== '' && parent !== null && parent.closest('script, style, option') === null && seen(parent)) texts.add(text)
      }
    }
    return texts
  }
  // The motion checks leave load animations paused at their start, where a form
  // that fades in is still invisible: let them end.
  for (const animation of document.getAnimations()) {
    try {
      animation.finish()
    } catch {
      // An endless one has no end to jump to.
    }
  }
  let tried = 0
  for (const form of candidates) {
    form.scrollIntoView({ block: 'center', behavior: 'instant' })
    // A form that arrives with motion is still filling in: wait until it holds still.
    let before = shownText(form)
    for (let round = 0; round < 8; round++) {
      await wait(300)
      const now = shownText(form)
      const same = now.size === before.size && [...now].every((text) => before.has(text))
      before = now
      if (same) break
    }
    const button = Array.from(form.querySelectorAll<HTMLButtonElement | HTMLInputElement>('button, input[type=submit]')).find((el) => (el.getAttribute('type') ?? 'submit').toLowerCase() === 'submit')
    // No submit button, or one the page checks already report as disabled: nothing to press.
    if (!seen(form) || button === undefined || button.disabled) continue
    const empty = missing(form)
    button.click()
    await wait(700)
    tried++
    const fresh = [...shownText(form)].filter((text) => !before.has(text))
    const name = `"${(button.textContent ?? button.getAttribute('value') ?? '').trim().replace(/\s+/g, ' ').slice(0, 30)}"`
    const marked = empty.filter((el) => el.getAttribute('aria-invalid') === 'true')
    if (fresh.length === 0) {
      const now = marked.length > 0 ? 'the fields are marked invalid, but a colour does not say what to type' : 'no words appear in the form or in a live region'
      findings.push({ severity: 'medium', check: 'form-errors', message: `the form ${name} says nothing when it is submitted with ${empty.length} required field(s) empty`, detail: `${now}: under each field that fails, write what it needs ("Enter the part name"), set aria-invalid="true" on the field and point its aria-describedby at the message` })
      continue
    }
    const described = empty.some((el) => (el.getAttribute('aria-describedby') ?? '').split(/\s+/).some((id) => {
      const target = id === '' ? null : document.getElementById(id)
      return target !== null && seen(target) && (target.textContent ?? '').trim() !== ''
    }))
    const announced = Array.from(document.querySelectorAll(LIVE)).some((el) => seen(el) && fresh.some((text) => (el.textContent ?? '').includes(text)))
    if (marked.length === 0 && !described && !announced) {
      findings.push({ severity: 'low', check: 'form-errors', message: `the error messages of the form ${name} are tied to nothing, so a screen reader hears no error`, detail: `"${fresh[0]!.slice(0, 50)}" appears, but no field is marked: set aria-invalid="true" on each field that fails and point its aria-describedby at its message` })
    }
  }
  return { findings, forms: tried }
}
/* v8 ignore stop -- @preserve */

/**
 * An app paints after load, so a check that runs at load reads an empty page and
 * reports what is missing from it. Waits for visible text, then for the page to
 * stop changing for `quietMs`, capped so a live page cannot hold the audit. A
 * page with no scripts has nothing to wait for.
 */
export const settleStep = (quietMs: number): string => `new Promise((done) => {
  if (document.scripts.length === 0) { done(true); return }
  let timer = 0
  const hasText = () => document.body !== null && document.body.innerText.trim() !== ''
  const finish = () => { watcher.disconnect(); clearTimeout(cap); clearTimeout(timer); done(true) }
  const arm = () => { clearTimeout(timer); if (hasText()) timer = setTimeout(finish, ${quietMs}) }
  const watcher = new MutationObserver(arm)
  const cap = setTimeout(finish, 4000)
  watcher.observe(document.documentElement, { childList: true, subtree: true })
  arm()
})`

const FREEZE_STEP = `(() => {
  const list = document.getAnimations().filter((animation) => animation.timeline === document.timeline);
  list.forEach((animation) => animation.pause());
  window.__uxFrames = list;
  const ends = list.map((animation) => animation.effect?.getComputedTiming().endTime).filter((end) => Number.isFinite(end));
  const end = Math.round(Math.min(ends.length === 0 ? 1000 : Math.max(...ends), 1500));
  list.forEach((animation) => { animation.currentTime = 0; });
  return { count: list.length, end };
})()`

const seekStep = (fraction: number): string => `(() => {
  const list = window.__uxFrames ?? [];
  const ends = list.map((animation) => animation.effect?.getComputedTiming().endTime).filter((end) => Number.isFinite(end));
  const end = Math.min(ends.length === 0 ? 1000 : Math.max(...ends), 1500);
  list.forEach((animation) => { animation.currentTime = end * ${fraction}; });
  return true;
})()`

const FRAME_VIEWPORT = { width: 1280, height: 800 }

interface MotionPass extends Pick<RuntimeAudit, 'frames' | 'framesNote'> {
  palette?: ReturnType<typeof paletteChecks>
  summary?: MotionSummary
  findings: RuntimeFinding[]
}

/**
 * One load with motion on, for the checks and, when asked, the filmstrip.
 * Seeking through the Web Animations API makes the frames exact on any machine,
 * where a wall-clock capture would race the load. CSS and WAAPI only:
 * requestAnimationFrame motion cannot be frozen. Advisory, so a failure here
 * must not cost the audit the findings it already has.
 */
async function motionPass(url: string, wantFrames: boolean, signal?: AbortSignal): Promise<MotionPass> {
  const fractions = [0, 0.4, 1]
  const frameSteps = [
    { evaluate: FREEZE_STEP, label: 'freeze' },
    { screenshot: true as const, label: 'frame-start' },
    { evaluate: seekStep(fractions[1]!), label: 'seek-middle' },
    { screenshot: true as const, label: 'frame-middle' },
    { evaluate: seekStep(fractions[2]!), label: 'seek-end' },
    { screenshot: true as const, label: 'frame-end' },
  ]
  try {
    const result = await runInteraction({
      url,
      viewport: FRAME_VIEWPORT,
      steps: [
        // Text only, not quiet: a page's load animation must still be running for the frames.
        { evaluate: settleStep(0), label: 'first-text' },
        { evaluate: `(${motionChecks.toString()})()`, label: 'motion' },
        ...(wantFrames ? frameSteps : []),
        { evaluate: settleStep(500), label: 'settle' },
        { evaluate: `(${paletteChecks.toString()})()`, label: 'palette' },
        { evaluate: `(${chartChecks.toString()})()`, label: 'charts' },
        { evaluate: `(${arrivalChecks.toString()})()`, label: 'arrivals' },
        // Last: it submits forms, and nothing after it should see the page it leaves.
        { evaluate: `(${formChecks.toString()})()`, label: 'forms' },
      ],
      stepTimeoutMs: 30_000,
      signal,
    })
    const checked = result.outcomes[1]?.value as ReturnType<typeof motionChecks> | undefined
    const forms = result.outcomes.at(-1)?.value as Awaited<ReturnType<typeof formChecks>> | undefined
    const arrivals = result.outcomes.at(-2)?.value as Awaited<ReturnType<typeof arrivalChecks>> | undefined
    const charts = result.outcomes.at(-3)?.value as ReturnType<typeof chartChecks> | undefined
    const palette = result.outcomes.at(-4)?.value as ReturnType<typeof paletteChecks> | undefined
    const base = {
      findings: [...(checked?.findings ?? []), ...(charts?.findings ?? []), ...(arrivals?.findings ?? []), ...(forms?.findings ?? [])],
      palette: palette ?? [],
      ...(checked === undefined ? {} : { summary: { animations: checked.animations, transitions: checked.transitions, scrollLinked: checked.scrollLinked } }),
    }
    if (checked === undefined) {
      const reason = result.outcomes[1]?.error ?? 'the page did not answer'
      return { ...base, ...(wantFrames ? { frames: [] } : {}), framesNote: `motion checks did not run: ${reason.slice(0, 160)}` }
    }
    if (!wantFrames) return base
    const timeline = result.outcomes[2]?.value as { count?: number; end?: number } | undefined
    if (timeline?.count === undefined || timeline.count === 0) {
      return { ...base, frames: [], framesNote: 'no CSS or Web Animations motion was running at page load, so there is nothing to film' }
    }
    const end = timeline.end ?? 0
    const images = result.outcomes.filter((outcome) => outcome.image !== undefined).map((outcome) => outcome.image!)
    return { ...base, frames: images.map((base64, index) => ({ at: Math.round(end * (fractions[index] ?? 1)), base64 })) }
  } catch (error) {
    const framesNote = `frames unavailable: ${error instanceof Error ? error.message.slice(0, 120) : String(error)}`
    return { findings: [], ...(wantFrames ? { frames: [] } : {}), framesNote }
  }
}

/** The two widths a model should actually look at: smallest phone, widest ≤1440. */
export function screenshotWidths(viewports: number[]): number[] {
  const small = viewports.find((width) => width <= 480)
  const wide = [...viewports].reverse().find((width) => width <= 1440)
  const picked = [small, wide].filter((width): width is number => width !== undefined)
  return [...new Set(picked)]
}

// Scroll-reveal content sits at opacity:0 until observed, so capture it only
// after a pass to the bottom; return to the top so the shot is the real page.
export const SCROLL_STEP = `(async () => {
  const step = window.innerHeight;
  for (let y = 0; y < document.documentElement.scrollHeight; y += step) {
    window.scrollTo(0, y);
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
  window.scrollTo(0, 0);
  await new Promise((resolve) => setTimeout(resolve, 60));
  return true;
})()`

/** Opens the page at every tier and merges identical findings across widths. */
/** Whether a `:hover` declaration leaves the element where it is: `none`, a zero move, a scale of one. */
function restsOnHover(property: string, raw: string): boolean {
  const value = raw.replace(/!important/i, '').trim().toLowerCase()
  if (/^(none|initial|unset|inherit|revert)$/.test(value)) return true
  if (value.includes('var(')) return false
  const numbers = (text: string): number[] => (text.match(/-?\d*\.?\d+/g) ?? []).map(Number)
  if (property === 'scale') return numbers(value).every(n => n === 1)
  if (property !== 'transform') return numbers(value).every(n => n === 0)
  const calls = [...value.matchAll(/([a-z0-9]+)\(([^()]*)\)/g)]
  return calls.length > 0 && calls.every(([, name, args]) => {
    const kind = name!.replace(/3d$|[xyz]$/, '')
    return kind === 'scale' ? numbers(args!).every(n => n === 1) : (kind === 'translate' || kind === 'rotate') && numbers(args!).every(n => n === 0)
  })
}

/**
 * Selectors whose `:hover` rule moves the hovered element itself: a lift, a
 * grow, a tilt. Read from the stylesheet text, because nothing hovers during an
 * audit and Chrome refuses `cssRules` for a stylesheet opened from a file.
 * `.card:hover .arrow` is not reported: what moves there is not what is hovered.
 */
export function hoverMoves(css: string): string[] {
  const found = new Set<string>()
  for (const [, prelude, body] of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!prelude!.includes(':hover')) continue
    const moves = [...body!.matchAll(/(?:^|;)\s*(transform|translate|scale|rotate)\s*:\s*([^;]+)/gi)].some(([, property, raw]) => !restsOnHover(property!.toLowerCase(), raw!))
    if (!moves) continue
    for (const part of prelude!.split(/,(?![^(]*\))/)) {
      const selector = part.trim()
      const at = selector.lastIndexOf(':hover')
      if (at === -1 || /[\s>+~]/.test(selector.slice(at + 6).replace(/\([^)]*\)/g, ''))) continue
      found.add(selector)
    }
  }
  return [...found]
}

/** The finding for `hoverMoves`, shared by the runtime report and the stylesheet report. */
export function hoverMoveMessage(selectors: string[]): { message: string; detail: string } {
  return {
    message: `${selectors.length} hover rule(s) move the thing the pointer is on, which reads as fake`,
    detail: `${selectors.slice(0, 3).join(', ')}: on hover change colour, border or shadow, and remove the transform. The motion kit already answers the pointer: a highlight travels between the items of a nav, table or \`data-glide\` group, and a button's hover colour fills from where the pointer came in`,
  }
}

export async function runRuntimeAudit(options: { url: string; cwd: string; viewports?: number[]; motion?: boolean; design?: string; css?: string; signal?: AbortSignal }): Promise<RuntimeAudit> {
  assertCaptureScope(options.url, options.cwd)
  const viewports = resolveViewports(options.viewports)
  const merged = new Map<string, RuntimeFinding & { seenAt: number[] }>()
  const shots: Array<{ width: number; base64: string }> = []
  const wanted = new Set(screenshotWidths(viewports))
  // Layout against DESIGN.md is judged where there is room to judge it.
  const spec = designSpec(options.design)

  for (const width of viewports) {
    const layout = spec !== undefined && width >= 1280
    let result: Awaited<ReturnType<typeof runInteraction>>
    try {
      result = await runInteraction({
        url: options.url,
        viewport: { width, height: HEIGHTS[width] ?? 900 },
        reducedMotion: true,
        steps: [
          { evaluate: settleStep(500), label: `settle@${width}` },
          { evaluate: SCROLL_STEP, label: `scroll@${width}` },
          { evaluate: `(${pageChecks.toString()})()`, label: `checks@${width}` },
          { evaluate: `(${vietnameseChecks.toString()})()`, label: `vietnamese@${width}` },
          ...(layout ? [{ evaluate: `(${layoutChecks.toString()})(${JSON.stringify(spec)})`, label: `layout@${width}` }] : []),
        ],
        waitForSec: 0.25,
        stepTimeoutMs: 30_000,
        signal: options.signal,
      })
    } catch (error) {
      // No browser is an INCOMPLETE audit, never a passing one.
      const message = errorMessage(error)
      if (/No local Chrome|DevTools websocket|Failed to launch|spawn /i.test(message)) {
        return { url: options.url, viewports, findings: [], shots: [], inconclusive: message }
      }
      throw error
    }
    const step = result.outcomes[2]
    if (step === undefined || !step.ok) {
      throw new Error(`Runtime check failed at ${width}px: ${step?.error ?? 'no result returned'}`)
    }
    const vietnamese = result.outcomes[3]
    const laidOut = layout ? result.outcomes[4] : undefined
    const found = [
      ...(Array.isArray(step.value) ? (step.value as RuntimeFinding[]) : []),
      ...(vietnamese?.ok === true && Array.isArray(vietnamese.value) ? (vietnamese.value as RuntimeFinding[]) : []),
      ...(laidOut?.ok === true && Array.isArray(laidOut.value) ? (laidOut.value as RuntimeFinding[]) : []),
    ]
    const note = (finding: RuntimeFinding): void => {
      const key = `${finding.check}|${finding.message}`
      const hit = merged.get(key)
      if (hit === undefined) merged.set(key, { ...finding, seenAt: [width] })
      else hit.seenAt.push(width)
    }
    for (const finding of found) note(finding)
    for (const message of result.consoleErrors ?? []) note({ severity: 'medium', check: 'console-error', message })
    if (wanted.has(width) && result.screenshot !== undefined) shots.push({ width, base64: result.screenshot })
  }

  const pass = await motionPass(options.url, options.motion === true, options.signal)
  for (const finding of pass.findings) merged.set(`${finding.check}|${finding.message}`, { ...finding, seenAt: [FRAME_VIEWPORT.width] })
  const lifted = options.css === undefined ? [] : hoverMoves(options.css)
  if (lifted.length > 0) merged.set('hover-move', { severity: 'low', check: 'hover-move', ...hoverMoveMessage(lifted), seenAt: [FRAME_VIEWPORT.width] })
  const off = options.design === undefined ? [] : offPalette(pass.palette ?? [], options.design)
  if (off.length > 0) {
    merged.set('off-palette', {
      severity: 'high',
      check: 'off-palette',
      message: `This page uses colours that are not in DESIGN.md: ${off.join(', ')}`,
      detail: 'Use the tokens in DESIGN.md, and its status colours for a colorful page. A concept keeps them too. Do not finish with this finding unless the request contains the words "new identity", "rebrand", or "ignore DESIGN.md". "Premium", "colors", and "attractive" do not count.',
      seenAt: [FRAME_VIEWPORT.width],
    })
  }

  const order: Record<Severity, number> = { high: 0, medium: 1, low: 2 }
  const findings = [...merged.values()].sort((a, b) => order[a.severity] - order[b.severity] || a.check.localeCompare(b.check))
  return {
    url: options.url,
    viewports,
    findings,
    shots,
    ...(pass.summary === undefined ? {} : { motion: pass.summary }),
    ...(pass.frames === undefined ? {} : { frames: pass.frames }),
    ...(pass.framesNote === undefined ? {} : { framesNote: pass.framesNote }),
    ...(options.css === undefined ? {} : { hoverChecked: true }),
    ...(spec !== undefined && viewports.some((width) => width >= 1280) ? { layoutChecked: true } : {}),
  }
}

function motionLine(audit: RuntimeAudit): string | undefined {
  if (audit.motion === undefined) return undefined
  const { animations, transitions, scrollLinked } = audit.motion
  if (animations === 0 && transitions === 0 && scrollLinked === 0) return 'motion: none. The page is static: add its motion moment (see references/motion.md in ux-design).'
  const plan = animations === 0 ? ' No load or reveal moment yet.' : ''
  const next = audit.frames === undefined
    ? 'add `motion: true` for load frames, then look.'
    : 'look at the load frames, then check scroll and filters with web_interact.'
  const scroll = scrollLinked === 0 ? '' : `, ${scrollLinked} scroll-linked`
  return `motion: ${animations} animation(s), ${transitions} element kind(s) with transitions${scroll}.${plan} Smoothness is not measured here: ${next}`
}

export function formatRuntimeReport(audit: RuntimeAudit): string {
  const counts = { high: 0, medium: 0, low: 0 }
  for (const finding of audit.findings) counts[finding.severity]++
  const total = audit.findings.length
  const tiers = audit.viewports.join('/')
  const lines: string[] = []
  if (audit.inconclusive !== undefined) {
    lines.push(`UX runtime audit: INCOMPLETE — the page could not be rendered at ${tiers}, so nothing was checked and no PASS is claimed.`)
    lines.push(`reason: ${audit.inconclusive.slice(0, 200)}`)
  } else if (total === 0) {
    lines.push(`UX runtime audit: PASS — no findings at ${tiers}`)
  } else {
    lines.push(`UX runtime audit: FAIL — ${counts.high} high · ${counts.medium} medium · ${counts.low} low (viewports ${tiers})`)
    for (const finding of audit.findings) {
      const detail = finding.detail === undefined || finding.detail === '' ? '' : ` (${finding.detail})`
      lines.push(`${finding.severity.padEnd(6)} ${finding.check} — ${finding.message}${detail} [${finding.seenAt.join(', ')}]`)
    }
  }
  const motion = motionLine(audit)
  if (motion !== undefined) lines.push(motion)
  if (audit.framesNote !== undefined) lines.push(`motion frames: ${audit.framesNote}`)
  // Honesty: these two limits are real, not boilerplate — say them every run.
  lines.push('')
  const motionChecked = audit.motion === undefined ? '' : 'jank-prone motion, overflow during motion, arrivals on scroll, chart time labels, what a novalidate form says to an empty submit, '
  const hoverChecked = audit.hoverChecked === true ? 'hover rules that move things, ' : ''
  const layoutChecked = audit.layoutChecked === true ? 'content width, nav and signature parts against DESIGN.md (≥1280px), ' : ''
  lines.push(`checks: overflow, images, names, headings, meta, tap targets (≤480px), focus, contrast (approximate, inherited background), field labels, submit buttons disabled from the start, clipped text, empty space and empty bands, uneven columns, text on text, diagrams and charts, chart types against their data, kit scripts left unused, ${layoutChecked}${motionChecked}${hoverChecked}reduced-motion fallback, broken text values, colours against DESIGN.md, Vietnamese glyphs and headline marks (Vietnamese pages only), console errors.`)
  lines.push('not checked: keyboard order — drive the page with web_interact to verify it.')
  return lines.join('\n')
}
