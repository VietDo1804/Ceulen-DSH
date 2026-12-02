// Motion kit. Copy this file and motion.css next to the page, do not retype them.
// It reads data-* attributes, so the page only marks up what it has.
// See references/motion.md for the attributes.
(() => {
  const root = document.documentElement
  /* a framework effect can load this twice, and the kit runs once */
  if (root.dataset.motionKit !== undefined) return
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
  const out = 'cubic-bezier(0.22, 1, 0.36, 1)'
  const spring = 'cubic-bezier(0.34, 1.56, 0.64, 1)'
  const all = (selector, scope = document) => [...scope.querySelectorAll(selector)]
  root.dataset.motionKit = calm ? 'calm' : 'on'

  /* the page may render after this file loads, so every part below is a scanner:
     it runs once at the start, then again on whatever appears later */
  const scanners = []
  function scan (roots) {
    const find = (selector) => roots.flatMap((node) => [...(node.matches(selector) ? [node] : []), ...all(selector, node)])
    for (const run of scanners) run(find)
  }
  const kitOwn = '.m-leaving, .m-word, .m-head, .m-pill, .m-progress, [data-fill] > i'
  function boot () {
    scan([root])
    const fresh = new Set()
    let queuedScan = false
    let rowsChanged = false
    const isRow = (node) => node instanceof Element && !node.classList.contains('m-leaving')
    new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === 'attributes') fresh.add(record.target)
        for (const node of record.addedNodes) if (node instanceof Element && !node.matches(kitOwn)) fresh.add(node)
        if (record.target.matches?.('[data-filter-list]') && [...record.addedNodes, ...record.removedNodes].some(isRow)) rowsChanged = true
      }
      if (queuedScan || (fresh.size === 0 && !rowsChanged)) return
      queuedScan = true
      requestAnimationFrame(() => {
        queuedScan = false
        const roots = [...fresh].filter((node) => node.isConnected)
        fresh.clear()
        scan(roots)
        if (rowsChanged) refilter()
        rowsChanged = false
        queueScroll()
      })
    }).observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-fill', 'data-from', 'data-start', 'data-end', 'data-time'] })
  }

  /* React keeps references to the text nodes it made, so text it split across several nodes is left alone */
  const tangled = (el) => el.childNodes.length > 1 && Object.keys(el).some((key) => key.startsWith('__react'))

  /* numbers: reads the number already in the text, keeps $, %, commas, and decimals */
  const counting = new WeakSet()
  function countUp (el) {
    const found = el.textContent.match(/-?[\d,]*\.?\d+/)
    if (found === null || counting.has(el) || tangled(el)) return
    counting.add(el)
    const end = Number(found[0].replaceAll(',', ''))
    const places = (found[0].split('.')[1] ?? '').length
    const format = new Intl.NumberFormat('en-US', { minimumFractionDigits: places, maximumFractionDigits: places, useGrouping: found[0].includes(',') })
    const [before, after] = el.textContent.split(found[0])
    const start = performance.now()
    let written = el.textContent
    const tick = (now) => {
      /* the app changed the number meanwhile, and the app is right */
      if (el.textContent !== written) { counting.delete(el); return }
      const t = Math.min((now - start) / 1400, 1)
      written = before + format.format(end * (1 - (1 - t) ** 3)) + after
      el.textContent = written
      if (t < 1) requestAnimationFrame(tick)
      else counting.delete(el)
    }
    requestAnimationFrame(tick)
  }

  /* bars are built in every mode, so they read the same with motion off */
  const filled = new WeakSet()
  scanners.push((find) => {
    for (const el of find('[data-fill]')) {
      el.style.setProperty('--m-fill', el.dataset.fill)
      el.style.setProperty('--m-from', el.dataset.from ?? 0)
      if (filled.has(el)) continue
      filled.add(el)
      el.classList.add('m-track')
      el.setAttribute('aria-hidden', 'true')
      el.append(document.createElement('i'))
    }
  })

  /* chart marks sit where their time falls on the line, in every mode, so nobody works out a percentage */
  const clockOf = (text) => {
    const found = /(?:^|T)(\d{1,2}):(\d{2})(?::(\d{2}))?(?![\d:])/.exec(String(text).trim())
    return found === null ? NaN : found[1] * 60 + Number(found[2]) + Number(found[3] ?? 0) / 60
  }
  const stamp = (text) => {
    const number = Number(text)
    return Number.isNaN(number) ? Date.parse(text) : number
  }
  /* 19:14 reads as a clock even against a span written as 18:55 UTC or a full date, and a clock can cross midnight */
  function fractionOf (svg, mark) {
    const time = String(mark.dataset.time).trim()
    if (!/^\d{1,2}:\d{2}/.test(time)) {
      const start = stamp(svg.dataset.start)
      return (stamp(time) - start) / (stamp(svg.dataset.end) - start)
    }
    const start = clockOf(svg.dataset.start)
    const end = clockOf(svg.dataset.end)
    const wraps = end < start
    const at = clockOf(time)
    return ((wraps && at < start ? at + 1440 : at) - start) / ((wraps ? end + 1440 : end) - start)
  }
  const outside = new WeakSet()
  function placeMarks (svg) {
    const line = svg.querySelector('[data-line]') ?? svg.querySelector('path, polyline')
    const view = svg.viewBox.baseVal
    const shape = line === null ? { x: view.x, width: view.width } : line.getBBox()
    const matrix = svg.getScreenCTM()
    if (matrix === null || shape.width === 0) return
    const lanes = new Map()
    for (const mark of all('[data-time]', svg.parentElement)) {
      const at = fractionOf(svg, mark)
      if (!(at >= 0 && at <= 1)) {
        console.error(`motion kit: ${mark.dataset.time} is outside ${svg.dataset.start} to ${svg.dataset.end}`)
        mark.hidden = true
        mark.classList.remove('m-timed')
        outside.add(mark)
        continue
      }
      if (outside.delete(mark)) mark.hidden = false
      const x = shape.x + at * shape.width
      mark.classList.add('m-timed')
      if (mark instanceof SVGElement) {
        for (const name of { line: ['x1', 'x2'], circle: ['cx'], ellipse: ['cx'], text: ['x'] }[mark.tagName] ?? []) mark.setAttribute(name, x)
        continue
      }
      const lane = mark.closest('[data-axis]') ?? mark.parentElement
      if (!lanes.has(lane)) lanes.set(lane, [])
      lanes.get(lane).push({ mark, x: matrix.a * x + matrix.e })
    }
    for (const [lane, marks] of lanes) {
      if (getComputedStyle(lane).position === 'static') lane.style.position = 'relative'
      const box = lane.getBoundingClientRect()
      const ends = []
      for (const { mark, x } of marks.sort((a, b) => a.x - b.x)) {
        mark.style.position = 'absolute'
        const width = mark.offsetWidth
        const left = Math.max(0, Math.min(x - box.left - width / 2, box.width - width))
        let row = ends.findIndex((end) => left >= end + 10)
        if (row === -1) row = ends.length
        ends[row] = left + width
        Object.assign(mark.style, { left: `${left}px`, right: 'auto', transform: 'none' })
        if (lane.matches('[data-axis]')) mark.style.top = `${row * mark.offsetHeight}px`
      }
      if (lane.matches('[data-axis]')) lane.style.minHeight = `${ends.length * marks[0].mark.offsetHeight}px`
    }
  }
  const charted = new WeakSet()
  scanners.push((find) => {
    if (find('svg[data-draw], [data-time]').length === 0) return
    for (const svg of all('svg[data-draw][data-start][data-end]')) {
      const place = () => placeMarks(svg)
      place()
      if (charted.has(svg)) continue
      charted.add(svg)
      new ResizeObserver(place).observe(svg)
      document.fonts?.ready.then(place)
    }
  })

  /* the chart line wipes in while a dot runs along it; [data-at] and [data-time] marks land as it passes */
  function drawLine (svg) {
    const duration = 2200
    const box = svg.getBoundingClientRect()
    const view = svg.viewBox.baseVal
    const line = svg.querySelector('[data-line]') ?? svg.querySelector('path, polyline')
    svg.animate({ clipPath: ['inset(-20% 100% -20% 0)', 'inset(-20% -2% -20% 0)'] }, { duration, fill: 'backwards' })
    const holder = svg.parentElement
    if (line !== null && view.width > 0) {
      if (getComputedStyle(holder).position === 'static') holder.style.position = 'relative'
      const head = document.createElement('span')
      head.className = 'm-head'
      head.setAttribute('aria-hidden', 'true')
      holder.append(head)
      const left = box.left - holder.getBoundingClientRect().left
      const top = box.top - holder.getBoundingClientRect().top
      const total = line.getTotalLength()
      let offset = 0
      const path = Array.from({ length: 64 }, (_, i) => {
        const point = line.getPointAtLength(total * i / 63)
        offset = Math.min(Math.max(offset, (point.x - view.x) / view.width), 1)
        return { transform: `translate(${left + (point.x - view.x) / view.width * box.width}px, ${top + (point.y - view.y) / view.height * box.height}px)`, offset }
      })
      path[0].offset = 0
      path[63].offset = 1
      head.animate(path, { duration, fill: 'both' }).finished.then(() => head.animate({ opacity: [1, 0] }, { duration: 360, fill: 'forwards' }).finished).then(() => head.remove())
    }
    for (const mark of all('[data-at], [data-time]', holder)) {
      if (mark instanceof SVGElement || mark.hidden) continue
      const at = mark.dataset.at === undefined ? fractionOf(svg, mark) : Number(mark.dataset.at)
      mark.animate({ opacity: [0, 1], scale: [0.6, 1] }, { duration: 460, delay: (Number.isFinite(at) ? at : 0) * duration, easing: spring, fill: 'backwards' })
    }
  }

  /* filter: survivors glide, leavers fade where they stood, newcomers slide in, sections below glide */
  const listNow = () => document.querySelector('[data-filter-list]')
  const followers = (el) => {
    const found = []
    for (let at = el; at !== null && at !== document.body; at = at.parentElement) {
      for (let next = at.nextElementSibling; next !== null; next = next.nextElementSibling) if (next.tagName !== 'SCRIPT') found.push(next)
    }
    return found
  }
  const rowsOf = () => [...(listNow()?.children ?? [])].filter((row) => row.dataset.type !== undefined && !row.classList.contains('m-leaving'))
  function apply (type) {
    const rows = rowsOf()
    let shown = 0
    for (const row of rows) {
      row.hidden = type !== 'all' && row.dataset.type !== type
      if (!row.hidden) shown++
    }
    const count = document.querySelector('[data-filter-count]')
    if (count !== null) count.textContent = `${shown} of ${rows.length}`
    const empty = document.querySelector('[data-filter-empty]')
    if (empty !== null) empty.hidden = shown > 0
    document.dispatchEvent(new CustomEvent('motion:filtered', { detail: { type, shown, total: rows.length } }))
  }
  function glide (type) {
    const list = listNow()
    const rows = rowsOf()
    const below = followers(list)
    const listTop = list.getBoundingClientRect().top
    const was = new Map(rows.filter((row) => !row.hidden).map((row) => [row, row.getBoundingClientRect()]))
    const tops = below.map((el) => el.getBoundingClientRect().top)
    for (const [row, box] of was) {
      if (type === 'all' || row.dataset.type === type) continue
      const ghost = row.cloneNode(true)
      ghost.classList.remove('m-wait', 'm-in')
      ghost.classList.add('m-leaving')
      ghost.setAttribute('aria-hidden', 'true')
      ghost.style.top = `${box.top - listTop}px`
      list.append(ghost)
      ghost.animate({ opacity: [1, 0], transform: ['none', 'translateX(-24px)'] }, { duration: 280, easing: 'ease-out' }).finished.then(() => ghost.remove())
    }
    for (const row of rows) for (const animation of row.getAnimations()) animation.cancel()
    apply(type)
    let fresh = 0
    for (const row of rows) {
      if (row.hidden) continue
      const box = row.getBoundingClientRect()
      if (box.top >= innerHeight) {
        row.classList.remove('m-in')
        row.classList.add('m-wait')
        seen.observe(row)
        continue
      }
      seen.unobserve(row)
      row.classList.remove('m-wait', 'm-in')
      const before = was.get(row)
      if (before === undefined) {
        row.animate({ opacity: [0, 1], transform: ['translateX(24px)', 'none'] }, { duration: 560, delay: 90 + fresh++ * 45, easing: out, fill: 'backwards' })
      } else if (before.top !== box.top) {
        row.animate({ transform: [`translateY(${before.top - box.top}px)`, 'none'] }, { duration: 560, easing: out })
      }
    }
    below.forEach((el, i) => {
      const dy = tops[i] - el.getBoundingClientRect().top
      if (dy !== 0) el.animate({ transform: [`translateY(${dy}px)`, 'none'] }, { duration: 560, easing: out })
    })
    const count = document.querySelector('[data-filter-count]')
    if (count !== null) count.animate({ opacity: [0, 1], transform: ['translateY(8px)', 'none'] }, { duration: 340, easing: out })
    queueScroll()
    setTimeout(queueScroll, 600)
  }

  /* the pill behind the active filter button */
  let pill = null
  /* set further down: puts the pointer's highlight away when the rows under it are about to change */
  let hush = () => {}
  function movePill (chip) {
    if (pill === null) return
    const bar = chip.parentElement.getBoundingClientRect()
    const box = chip.getBoundingClientRect()
    pill.style.height = `${box.height}px`
    pill.style.transform = `translate(${box.left - bar.left}px, ${box.top - bar.top}px) scaleX(${box.width / 100})`
  }
  const activeChip = () => {
    const chips = all('[data-filter]')
    return chips.find((chip) => chip.getAttribute('aria-pressed') === 'true') ?? chips[0]
  }
  function refilter () {
    const chip = activeChip()
    if (chip !== undefined && listNow() !== null) apply(chip.dataset.filter)
  }
  scanners.push((find) => {
    if (find('[data-filter]').length === 0) return
    const chip = activeChip()
    if (pill === null || pill.parentElement !== chip.parentElement) {
      pill?.remove()
      const made = document.createElement('span')
      pill = made
      made.className = 'm-pill'
      made.setAttribute('aria-hidden', 'true')
      chip.parentElement.classList.add('m-pilled')
      chip.parentElement.prepend(made)
      requestAnimationFrame(() => made.classList.add('m-ready'))
    }
    chip.setAttribute('aria-pressed', 'true')
    movePill(chip)
  })
  const repill = () => {
    const chip = activeChip()
    if (chip !== undefined) movePill(chip)
  }
  addEventListener('resize', repill)
  document.fonts?.ready.then(repill)
  document.addEventListener('click', (event) => {
    const chip = event.target.closest?.('[data-filter]')
    if (chip === null || chip === undefined) return
    for (const other of all('[data-filter]')) other.setAttribute('aria-pressed', String(other === chip))
    movePill(chip)
    hush()
    if (listNow() === null) return
    if (calm) apply(chip.dataset.filter)
    else glide(chip.dataset.filter)
  })

  /* arrivals: each item waits for itself, never for its list */
  const seen = new IntersectionObserver((entries) => {
    let n = 0
    for (const entry of entries) {
      if (!entry.isIntersecting) continue
      const el = entry.target
      el.style.setProperty('--m-n', Math.min(n++, 5))
      el.classList.add('m-in')
      if (el.matches('[data-count]')) countUp(el)
      all('[data-count]', el).forEach(countUp)
      if (el.matches('svg[data-draw]')) drawLine(el)
      all('svg[data-draw]', el).forEach(drawLine)
      seen.unobserve(el)
    }
  }, { threshold: 0.1, rootMargin: '0px 0px -6% 0px' })

  /* everything below the calm check only ever runs with motion on */
  const scrollers = []
  let queued = false
  function queueScroll () {
    if (queued || calm) return
    queued = true
    requestAnimationFrame(() => {
      queued = false
      for (const run of [...scrollers]) if (run() === false) scrollers.splice(scrollers.indexOf(run), 1)
    })
  }
  if (calm) {
    boot()
    return
  }

  const split = new WeakSet()
  scanners.push((find) => {
    for (const headline of find('[data-words]')) {
      if (split.has(headline) || tangled(headline)) continue
      split.add(headline)
      let index = 0
      // A phrase set apart inside the headline (<em>, <strong>, a plain <span>)
      // rises word by word with the rest; a <br> stays a line break. Anything
      // else, such as a `data-pop` mark, rides on the word before it.
      const phrase = (el) => /^(EM|I|STRONG|B|MARK|SPAN|U|S)$/.test(el.tagName) && ![...el.attributes].some((attr) => attr.name.startsWith('data-'))
      const splitIn = (host) => {
        let last = null
        for (const node of [...host.childNodes]) {
          if (node.nodeType === Node.ELEMENT_NODE && node.tagName === 'BR') { last = null; continue }
          if (node.nodeType === Node.ELEMENT_NODE && phrase(node)) { splitIn(node); last = null; continue }
          if (node.nodeType !== Node.TEXT_NODE) {
            if (last !== null) last.append(node)
            continue
          }
          const parts = node.textContent.split(/(\s+)/).filter((part) => part !== '')
          const frag = document.createDocumentFragment()
          for (const part of parts) {
            if (/^\s+$/.test(part)) { frag.append(' '); last = null; continue }
            const word = document.createElement('span')
            const inner = document.createElement('span')
            word.className = 'm-word'
            inner.textContent = part
            inner.style.setProperty('--m-w', index++)
            word.append(inner)
            frag.append(word)
            last = word
          }
          node.replaceWith(frag)
        }
      }
      splitIn(headline)
    }
  })

  const loaded = new WeakSet()
  scanners.push((find) => {
    let order = 0
    for (const el of find('[data-load]')) {
      if (loaded.has(el)) continue
      loaded.add(el)
      el.classList.add('m-load')
      el.style.setProperty('--m-n', order++)
      if (el.matches('[data-count]')) countUp(el)
    }
  })

  const placed = new WeakSet()
  scanners.push((find) => {
    for (const el of find('[data-arrive], [data-sweep], h2, svg[data-draw], [data-fill], [data-count]')) {
      if (placed.has(el)) continue
      placed.add(el)
      if (el.closest('[data-load]') !== null) { if (el.matches('[data-count]') && !el.matches('[data-load]')) countUp(el); continue }
      const covered = el.parentElement?.closest('[data-arrive]') ?? null
      if (covered !== null) continue
      if (el.matches('h2')) el.classList.add('m-wipe')
      if (el.matches('[data-arrive], [data-sweep], h2')) el.classList.add('m-wait')
      seen.observe(el)
    }
  })

  /* scroll: progress, parallax, the rail */
  let progress = null
  scanners.push(() => {
    if (progress !== null || root.scrollHeight <= innerHeight * 2) return
    const bar = document.createElement('div')
    progress = bar
    bar.className = 'm-progress'
    bar.setAttribute('aria-hidden', 'true')
    document.body.append(bar)
    scrollers.push(() => {
      const max = root.scrollHeight - innerHeight
      bar.style.transform = `scaleX(${max > 0 ? scrollY / max : 0})`
    })
  })
  const drifting = new WeakSet()
  scanners.push((find) => {
    for (const el of find('[data-parallax]')) {
      if (drifting.has(el)) continue
      drifting.add(el)
      const speed = Number(el.dataset.parallax) || 0.2
      scrollers.push(() => {
        if (el.isConnected) el.style.translate = `0 ${(scrollY * speed).toFixed(1)}px`
        return el.isConnected
      })
    }
  })
  const railed = new WeakSet()
  function watchRail (rail) {
    rail.classList.add('m-railed')
    scrollers.push(() => {
      if (!rail.isConnected) return false
      const box = rail.getBoundingClientRect()
      const rows = [...rail.children].filter((row) => !row.hidden && !row.classList.contains('m-leaving') && row.querySelector('[data-dot]') !== null)
      if (rows.length === 0) return true
      const dots = rows.map((row) => row.querySelector('[data-dot]').getBoundingClientRect())
      const first = dots[0].top + dots[0].height / 2
      const end = dots[dots.length - 1].top + dots[dots.length - 1].height / 2
      const line = innerHeight * 0.62
      rail.style.setProperty('--m-rail-x', `${dots[0].left + dots[0].width / 2 - box.left}px`)
      rail.style.setProperty('--m-rail-top', `${first - box.top}px`)
      rail.style.setProperty('--m-rail-h', `${end - first}px`)
      rail.style.setProperty('--m-p', Math.min(Math.max((line - first) / Math.max(end - first, 1), 0), 1).toFixed(4))
      rows.forEach((row, i) => { row.classList.toggle('m-lit', dots[i].top < line) })
      return true
    })
  }
  scanners.push((find) => {
    for (const rail of find('[data-rail]')) {
      if (railed.has(rail)) continue
      railed.add(rail)
      watchRail(rail)
    }
  })
  addEventListener('scroll', queueScroll, { passive: true })
  addEventListener('resize', queueScroll)
  document.fonts?.ready.then(queueScroll)

  /* pointer. Only what the pointer is on answers, and it answers without moving.
     The items of one group (the links of a nav, the rows of a table, a list of data-arrive
     rows, a set of questions, the children of [data-glide]) share one highlight that travels
     from item to item: the group's own ::before, clipped to the item. A button's hover colour
     opens from the point where the pointer came in: a gradient in its own background.
     So nothing is added to the page, and the page's own :hover colours say what the
     highlight and the fill look like. No touch, because touch has no resting pointer. */
  const pointerOff = () => root.dataset.pointer === 'off'
  const idle = ':disabled, [aria-disabled="true"], [data-filter]'
  /* a pressed, current or selected thing is filled for now, not for good */
  const held = '[aria-pressed="true"], [aria-current]:not([aria-current="false"]), [aria-selected="true"], [aria-checked="true"]'
  const clear = (colour) => /^transparent$|^rgba\(.*,\s*0\)$|\/\s*0\)$/.test(colour)
  const painted = (el) => {
    const style = getComputedStyle(el)
    return style.backgroundImage !== 'none' || !clear(style.backgroundColor)
  }
  /* the background the page gives a thing while the pointer is on it. Read from the thing itself,
     with the kit's class off and transitions off for the length of the reading: a stylesheet
     opened from a file or another site cannot be read, and the cascade is the browser's to run. */
  function hoverColour (el, mark, alsoFirstChild) {
    const parts = alsoFirstChild && el.firstElementChild !== null ? [el, el.firstElementChild] : [el]
    const kept = parts.map((part) => [part.style.getPropertyValue('transition'), part.style.getPropertyPriority('transition')])
    const marked = el.classList.contains(mark)
    for (const part of parts) part.style.setProperty('transition', 'none', 'important')
    el.classList.remove(mark)
    const colours = parts.map((part) => getComputedStyle(part).backgroundColor)
    if (marked) el.classList.add(mark)
    /* read again with the class back, so taking the transitions off below changes nothing and starts nothing */
    void getComputedStyle(el).backgroundColor
    parts.forEach((part, i) => {
      if (kept[i][0] === '') part.style.removeProperty('transition')
      else part.style.setProperty('transition', kept[i][0], kept[i][1])
    })
    return colours
  }

  /* which item of which group an element belongs to: the innermost one wins */
  function itemAt (el) {
    let best = null
    const offer = (item, group, named) => {
      if (item === null || group === null || item === group || !group.contains(item)) return
      if (best === null || (best.item !== item && best.item.contains(item))) best = { item, group, named }
    }
    const named = el.closest('[data-glide]')
    if (named !== null) {
      const within = named.dataset.glide
      if (within !== '' && within !== 'off') {
        let item = null
        try { item = el.closest(within) } catch { /* not a selector */ }
        offer(item, named, true)
      } else if (named.matches('table, tbody')) offer(el.closest('tbody > tr'), named, true)
      else {
        let child = el
        while (child !== named && child.parentElement !== named) child = child.parentElement
        offer(child, named, true)
      }
    }
    const row = el.closest('tbody > tr')
    offer(row, row?.parentElement ?? null, false)
    const link = el.closest('a, button, [role="tab"], [role="menuitem"]')
    offer(link, link?.closest('nav, [role="navigation"], [role="tablist"], [role="menu"]') ?? null, false)
    const question = el.closest('summary')
    const fold = question?.parentElement ?? null
    if (fold !== null && fold.matches('details') && (fold.previousElementSibling?.matches('details') || fold.nextElementSibling?.matches('details'))) offer(question, fold.parentElement, false)
    const line = el.closest('li[data-arrive]')
    offer(line, line?.parentElement ?? null, false)
    return best === null || best.item.matches(idle) || best.item.closest('[data-glide="off"]') !== null ? null : best
  }

  /* can this item take the highlight, and where does the highlight live. Judged at the scan,
     while the pointer is elsewhere, so the colours read are the resting ones. */
  const verdicts = new WeakMap()
  const framed = new WeakMap()
  function judge ({ item, group, named }) {
    if (verdicts.has(item)) return verdicts.get(item)
    const say = (verdict) => { verdicts.set(item, verdict); return verdict }
    const host = group.matches('table, tbody') ? group.closest('table')?.parentElement ?? null : group
    if (host === null || host === document.body || host === root) return say(null)
    const own = painted(item)
    /* a group whose items have their own surface (cards) gets a frame around the item, not a tint under it */
    let frame = false
    if (named && !item.matches('tr')) {
      if (!framed.has(group)) {
        const within = group.dataset.glide ?? ''
        const peers = (within === '' ? [...group.children] : all(within, group)).filter((peer) => peer !== item && !peer.matches('script, style, template')).slice(0, 3)
        framed.set(group, peers.length === 0 ? own : peers.every(painted))
      }
      frame = framed.get(group)
    }
    /* a filled button in a nav is not a row of it: its own hover colour answers. Something filled
       only by its state, or only because the pointer is already on it, is asked again next time. */
    if (own && !frame) return item.matches(held) || item.matches(':hover') ? null : say(null)
    if (!frame) {
      /* a tint under the item only shows through if nothing between the group and the item is filled */
      for (let at = item.parentElement; at !== null && at !== host; at = at.parentElement) if (painted(at)) return say(null)
      if (item.matches('tr') && item.firstElementChild !== null && painted(item.firstElementChild) && !item.matches(':hover')) return say(null)
    }
    return say(claim(host) ? { host, frame } : null)
  }
  /* the highlight is the group's ::before, or its ::after when the page already uses the first.
     To sit under the items it needs the group to be its own layer, and positioned. Both are refused
     where they would change the page: a menu or popup inside that stacks above the rest of the page
     would be held under it, and one placed against something outside the group would jump. */
  const refused = new WeakSet()
  function claim (host) {
    if (host.classList.contains('m-glide')) return true
    if (refused.has(host)) return false
    const taken = (pseudo) => !/^(none|normal)$/.test(getComputedStyle(host, pseudo).content)
    const after = taken('::before')
    const loose = getComputedStyle(host).position === 'static'
    const harmed = () => all('*', host).slice(0, 400).some((el) => {
      const style = getComputedStyle(el)
      if (style.position !== 'absolute' && style.position !== 'fixed') return false
      return style.zIndex !== 'auto' || (loose && style.position === 'absolute' && el.offsetParent !== null && !host.contains(el.offsetParent))
    })
    if ((after && taken('::after')) || harmed()) {
      refused.add(host)
      return false
    }
    host.classList.toggle('m-glide-rel', loose)
    host.classList.toggle('m-glide-after', after)
    host.classList.add('m-glide')
    return true
  }
  /* a framework re-render can wipe the classes: they go back on whenever the item is met again */
  function mark (item, verdict) {
    if (verdict === null || !claim(verdict.host)) return false
    if (!verdict.frame) item.classList.add('m-glide-item')
    return true
  }

  const glides = new WeakMap()
  let over = null
  function place (item, { host, frame }) {
    let state = glides.get(host)
    if (state === undefined) {
      state = { lit: false, timer: 0, left: 0, top: 0, bleed: 0 }
      glides.set(host, state)
    }
    clearTimeout(state.timer)
    const style = getComputedStyle(item)
    const hostStyle = getComputedStyle(host)
    let colour = null
    if (!frame) {
      /* a row may be coloured through its cells: `tr:hover td` */
      const [whole, cell] = hoverColour(item, 'm-glide-item', item.matches('tr'))
      colour = !clear(whole) ? whole : cell !== undefined && !clear(cell) ? cell : null
      item.classList.toggle('m-glide-cells', colour !== null && clear(whole))
    }
    /* an item the page gave a hover colour, or padding, has its shape. A bare line of text has none:
       the highlight hugs its content (not the space under it that separates the rows) with room around */
    const bare = !frame && colour === null && !item.matches('tr') && parseFloat(style.paddingLeft) < 6 && parseFloat(style.paddingTop) < 4
    const edged = (el) => el !== null && parseFloat(getComputedStyle(el).borderTopWidth) + parseFloat(getComputedStyle(el).borderBottomWidth) > 0
    const padX = frame ? 6 : bare ? 10 : 0
    const padY = frame ? 6 : bare && !edged(item) && !edged(item.parentElement) ? 5 : 0
    const outer = item.getBoundingClientRect()
    const box = !bare ? outer : { left: outer.left, top: outer.top, right: outer.right - parseFloat(style.paddingRight), bottom: outer.bottom - parseFloat(style.paddingBottom) }
    const dot = frame ? null : item.querySelector('[data-dot]')?.getBoundingClientRect() ?? null
    const edge = host.getBoundingClientRect()
    const x = edge.left + host.clientLeft - host.scrollLeft
    const y = edge.top + host.clientTop - host.scrollTop
    const left = Math.min(box.left, dot?.left ?? box.left) - x - padX
    const top = Math.min(box.top, dot?.top ?? box.top) - y - padY
    const right = Math.max(box.right, dot?.right ?? box.right) - x + padX
    const bottom = Math.max(box.bottom, dot?.bottom ?? box.bottom) - y + padY
    const clips = hostStyle.overflowX !== 'visible' || hostStyle.overflowY !== 'visible'
    /* the highlight may reach past its group, but then it must not count into what the group scrolls */
    if (!state.lit) state.bleed = clips ? 0 : Math.ceil(Math.max(0, -left, -top, right - host.clientWidth, bottom - host.clientHeight))
    const bleed = state.bleed
    const width = (clips ? host.scrollWidth : host.clientWidth) + bleed * 2
    const height = (clips ? host.scrollHeight : host.clientHeight) + bleed * 2
    const radius = (parseFloat(style.borderTopLeftRadius) || 6) + (frame ? 6 : 0)
    const clip = (shrink) => `inset(${(top + bleed + shrink).toFixed(1)}px ${(width - right - bleed + shrink).toFixed(1)}px ${(height - bottom - bleed + shrink).toFixed(1)}px ${(left + bleed + shrink).toFixed(1)}px round ${radius}px)`
    const set = (name, value) => host.style.setProperty(name, value)
    set('--m-g-x', `${-bleed}px`)
    set('--m-g-y', `${-bleed}px`)
    set('--m-g-w', `${width}px`)
    set('--m-g-h', `${height}px`)
    if (frame) set('--m-g-tint', 'var(--m-tint)')
    else if (colour !== null) set('--m-g-tint', colour)
    else host.style.removeProperty('--m-g-tint')
    /* a long trip does not overshoot: a frame that misses its card by 20px reads as a mistake */
    set('--m-g-ease', state.lit && Math.hypot(left - state.left, top - state.top) > 160 ? 'var(--m-out)' : 'var(--m-glide-spring)')
    state.left = left
    state.top = top
    if (!state.lit) {
      /* it opens where it is, from a little smaller, instead of flying in from its last place */
      set('--m-g-ms', '0ms')
      set('--m-g-clip', clip(6))
      void host.offsetWidth
      state.lit = true
    }
    set('--m-g-ms', '500ms')
    set('--m-g-clip', clip(0))
    set('--m-g-on', '1')
  }
  function leave () {
    if (over === null) return
    const { host } = over
    const state = glides.get(host)
    over = null
    if (state === undefined) return
    /* long enough to cross the gap to the next item, so the highlight travels instead of blinking */
    state.timer = setTimeout(() => {
      state.lit = false
      host.style.setProperty('--m-g-on', '0')
    }, 140)
  }
  hush = leave

  /* buttons: the hover colour the page wrote opens from where the pointer came in.
     What a button looks like at rest is noted while the pointer is elsewhere. */
  const pressable = 'a, button, [role="button"]'
  const rested = new WeakMap()
  function note (button) {
    if (button.matches(':hover')) return
    const style = getComputedStyle(button)
    const had = rested.get(button)
    const filled = button.classList.contains('m-fill')
    rested.set(button, { colour: style.backgroundColor, plain: filled ? had?.plain ?? true : style.backgroundImage === 'none', own: filled ? had?.own ?? 'all 0s' : style.transition || 'all 0s' })
  }
  function fill (button, event) {
    const rest = rested.get(button)
    const mine = rest !== undefined && rest.plain && !button.matches(idle) && !button.classList.contains('m-glide-item')
    const [colour] = mine ? hoverColour(button, 'm-fill', false) : [null]
    if (colour === null || clear(colour) || colour === rest.colour) {
      button.classList.remove('m-fill')
      return
    }
    const box = button.getBoundingClientRect()
    const x = Math.max(0, Math.min(box.width, event.clientX - box.left))
    const y = Math.max(0, Math.min(box.height, event.clientY - box.top))
    button.style.setProperty('--m-own', rest.own)
    button.style.setProperty('--m-rest', rest.colour)
    button.style.setProperty('--m-fill', colour)
    button.style.setProperty('--m-fx', `${(x - button.clientLeft).toFixed(1)}px`)
    button.style.setProperty('--m-fy', `${(y - button.clientTop).toFixed(1)}px`)
    button.style.setProperty('--m-fr-max', `${Math.ceil(Math.hypot(Math.max(x, box.width - x), Math.max(y, box.height - y))) + 2}px`)
    button.classList.add('m-fill')
  }
  /* it closes toward the point where the pointer left */
  function drain (button, event) {
    const box = button.getBoundingClientRect()
    button.style.setProperty('--m-fx', `${(Math.max(0, Math.min(box.width, event.clientX - box.left)) - button.clientLeft).toFixed(1)}px`)
    button.style.setProperty('--m-fy', `${(Math.max(0, Math.min(box.height, event.clientY - box.top)) - button.clientTop).toFixed(1)}px`)
  }

  /* everything is judged once before the pointer gets there, and again when the page adds to itself */
  scanners.push((find) => {
    if (pointerOff()) return
    const items = find('tbody > tr, nav a, nav button, [role="tab"], [role="menuitem"], summary, li[data-arrive]')
    for (const group of find('[data-glide]')) {
      const within = group.dataset.glide
      if (within === 'off') continue
      try { items.push(...(within !== '' ? all(within, group) : group.matches('table, tbody') ? all('tbody > tr', group) : group.children)) } catch { /* not a selector */ }
    }
    for (const el of items.slice(0, 600)) {
      const found = itemAt(el)
      if (found !== null && found.item === el) mark(el, judge(found))
    }
    for (const button of find(pressable).slice(0, 400)) note(button)
  })

  document.addEventListener('pointerover', (event) => {
    if (event.pointerType === 'touch' || pointerOff() || !(event.target instanceof Element)) return
    const found = itemAt(event.target)
    if (found?.item !== over?.item) {
      leave()
      const verdict = found === null ? null : judge(found)
      if (mark(found?.item, verdict)) {
        place(found.item, verdict)
        over = { item: found.item, host: verdict.host }
      }
    }
    const button = event.target.closest(pressable)
    if (button !== null && !(event.relatedTarget instanceof Node && button.contains(event.relatedTarget))) fill(button, event)
  })
  document.addEventListener('pointerout', (event) => {
    if (!(event.target instanceof Element)) return
    const to = event.relatedTarget
    if (over !== null && !(to instanceof Node && over.item.contains(to))) leave()
    const button = event.target.closest(pressable)
    if (button === null || (to instanceof Node && button.contains(to))) return
    if (button.classList.contains('m-fill')) drain(button, event)
    /* the pointer has gone: what the button shows now is its resting look, whatever changed meanwhile */
    requestAnimationFrame(() => note(button))
  })
  addEventListener('resize', () => {
    if (over === null) return
    const { host } = over
    leave()
    clearTimeout(glides.get(host).timer)
    glides.get(host).lit = false
    host.style.setProperty('--m-g-on', '0')
  })

  /* the dot on a data-draw chart follows the pointer along the line */
  const chartHead = new Map()
  function followChart (svg, x) {
    const line = svg.querySelector('[data-line]') ?? svg.querySelector('path, polyline')
    const view = svg.viewBox.baseVal
    if (line === null || view.width === 0) return
    const holder = svg.parentElement
    let head = chartHead.get(svg)
    if (head === undefined) {
      if (getComputedStyle(holder).position === 'static') holder.style.position = 'relative'
      head = document.createElement('span')
      head.className = 'm-head'
      head.setAttribute('aria-hidden', 'true')
      holder.append(head)
      chartHead.set(svg, head)
    }
    const box = svg.getBoundingClientRect()
    const hold = holder.getBoundingClientRect()
    const wanted = view.x + (x - box.left) / box.width * view.width
    const total = line.getTotalLength()
    let low = 0
    let high = total
    for (let i = 0; i < 18; i++) {
      const middle = (low + high) / 2
      if (line.getPointAtLength(middle).x < wanted) low = middle
      else high = middle
    }
    const point = line.getPointAtLength(low)
    head.style.opacity = '1'
    head.style.transform = `translate(${box.left - hold.left + (point.x - view.x) / view.width * box.width}px, ${box.top - hold.top + (point.y - view.y) / view.height * box.height}px)`
  }
  addEventListener('pointermove', (event) => {
    if (event.pointerType === 'touch' || pointerOff()) return
    const chart = event.target instanceof Element ? event.target.closest('svg[data-draw]') : null
    if (chart !== null) followChart(chart, event.clientX)
    for (const [svg, head] of chartHead) {
      if (svg !== chart) head.style.opacity = '0'
      if (!svg.isConnected) { head.remove(); chartHead.delete(svg) }
    }
  }, { passive: true })

  boot()
  queueScroll()
})()
