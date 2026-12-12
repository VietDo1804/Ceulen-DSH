/**
 * The lead's plan in orchestrator mode: a markdown file under `.dsh/plans/`
 * that the user approves before anything is built, and that stays the scope
 * of the run. Pure reading of that file; the approval itself is in
 * ./orchestrator.ts.
 *
 * The shape follows DSH's own plan mode (decision-complete, reviewed by the
 * user through the plan review card) plus what a team needs: tasks with ids,
 * so every brief can say which approved task it carries out.
 */
import { createHash } from 'node:crypto'

/** A plan file the lead writes: .dsh/plans/<date>-<task>.md. */
export const PLAN_FILE = /(?:^|\/)\.dsh\/plans\/[^/]+\.md$/

/**
 * A plan file name that says when it was written: a date first, as on the
 * plans `/plan` saves (`2026-11-16T05-01-37-079Z-<slug>.md`). A lead named its
 * plan `tokeneconomizer-research.md`, and beside dated files nobody could tell
 * afterwards when that plan was from.
 */
export const DATED_PLAN = /^\d{4}-\d{2}-\d{2}[-T]/

/** The user's calendar day, the prefix of a lead's plan file. */
export function planDate(now = new Date()): string {
  const two = (value: number): string => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`
}

/** Headings a plan must have, in the words the mode prompt gives. */
export const PLAN_SECTIONS = ['Goal', 'Scope', 'Tasks', 'Acceptance', 'Delivery', 'Assumptions'] as const

/** What the plan says about one task, as far as its row could be read. */
export interface PlanTask {
  readonly id: string
  readonly title?: string
  /** The owner cell as written: a role, often with a route after it. */
  readonly owner?: string
  readonly scope?: string
  readonly wave?: number
  /** What the task waits for from an earlier one, as written: `T1: generated client`. */
  readonly needs?: string
  /** `routine` when the approved task row says `Routing: routine`; undefined otherwise. */
  readonly routing?: 'routine'
}

/** One check of the plan's `## Acceptance`: what a tester gives a verdict on. */
export interface PlanCriterion {
  /** A1, A2, … as the plan numbers them, or in the order it lists them; `LIVE` for the Delivery line. */
  readonly id: string
  readonly text: string
}

export interface LeadPlan {
  readonly title: string
  /** Task ids the plan lists: T1, T2, … */
  readonly tasks: readonly string[]
  /** One entry per task id, in the plan's order. */
  readonly rows: readonly PlanTask[]
  /** The checks under `## Acceptance`, and `LIVE` when the plan ends live. */
  readonly criteria: readonly PlanCriterion[]
  /** The first line under `## Delivery`: `Live: …` or `Not live: …`. */
  readonly delivery?: string
  /** Required headings the file lacks. */
  readonly missing: readonly string[]
  /** Identity of this exact text: an approval covers one hash. */
  readonly hash: string
}

const heading = (name: string): RegExp => new RegExp(`^#{1,6}[ \\t]*(?:\\d+[.)][ \\t]*)?(?:\\*\\*|__)?${name}\\b`, 'im')
/** A task id opening a list item, a table row or a heading. */
const TASK_ID = /^[\s>*|#-]*(?:\*\*|__|`)?(T\d+)\b/gm

const CELL_CHARS = 120
const plain = (text: string): string => text.replace(/[*_`]+/g, '').replace(/\s+/g, ' ').trim().slice(0, CELL_CHARS)
const cellsOf = (line: string): string[] => line.trim().replace(/^\||\|$/g, '').split('|').map(plain)
const SCOPE_CHARS = 400
/**
 * A write-scope cell as paths: only the code marks go. `plain` also drops
 * asterisks and underscores, which are part of a path (`src/**`,
 * `src/__tests__/my_file.ts`), and cuts at 120 characters, in the middle of
 * one. A follow-up is checked against this cell, so it has to hold what the
 * plan wrote.
 */
const paths = (text: string): string => text.replace(/`+/g, '').replace(/\s+/g, ' ').trim().slice(0, SCOPE_CHARS)
type Field = 'title' | 'owner' | 'scope' | 'needs'
const COLUMNS: readonly { key: Field | 'wave' | 'routing'; name: RegExp }[] = [
  { key: 'owner', name: /owner|role|assignee/i },
  { key: 'wave', name: /wave/i },
  { key: 'needs', name: /needs|depends|after|waits|blocked/i },
  { key: 'scope', name: /scope|files/i },
  { key: 'routing', name: /^routing$/i },
  { key: 'title', name: /^(?:task|title|name|what|summary|description)$/i },
]

/** A needs cell that names nothing. */
const NOTHING = /^(?:[-–—.]+|none|nothing|no|n\/a|không(?: có)?)$/i
/** `after T1: the parser`, `needs T1 (generated client)` on a task's own line. */
const WAITS = /\b(?:after|needs|waits for|depends on)[ \t:]+(T\d+\b[^|]*)/i

/** One `Routing:` marker and the value written after it, to the next cell or segment. */
const ROUTING = /^routing[ \t]*:[ \t]*routine$/i
type Label = 'routine' | 'other'
/**
 * Work the pilot never labels routine: a new feature, UI, auth/security, data
 * or migration, rollout — plus the Vietnamese words an approved plan uses for
 * the same. A behavior-preserving refactor with a targeted check is not here:
 * that is exactly what `routine` is for. Deliberately a denylist, not a model.
 */
const RISKY = /\b(?:feature|features|ui|ux|frontend|front-end|layout|stylesheet|css|component|screen|page|auth|authentication|authorization|login|log-in|sign-?in|oauth|jwt|password|credential|credentials|secret|secrets|security|permission|permissions|session|data|migration|migrations|migrate|schema|database|db|sql|deploy|deployment|roll[ -]?out|release|publish|upgrade)\b|tính năng|giao diện|xác thực|bảo mật|di trú|triển khai|phát hành|cơ sở dữ liệu/i

/**
 * Whether a task's own words describe mechanical work: no new feature, UI,
 * auth/security, data/migration or rollout. The lead calls this on a brief as
 * well, so a label is honoured only while the work still reads routine; an
 * empty description is not safe, because nothing about it can be checked.
 */
export function routineSafe(text: string): boolean {
  const said = text.replace(/[*_`]+/g, ' ').replace(/\s+/g, ' ').trim()
  return said !== '' && !RISKY.test(said)
}

/** Line numbers inside a fenced code block: a plan shows examples there, not task rows. */
const fencedLines = (lines: readonly string[]): Set<number> => {
  const inside = new Set<number>()
  let open: string | undefined
  for (const [index, line] of lines.entries()) {
    const fence = /^[ \t]*(`{3,}|~{3,})/.exec(line)?.[1]
    if (open === undefined) {
      if (fence !== undefined) {
        open = fence[0]
        inside.add(index)
      }
      continue
    }
    inside.add(index)
    if (fence !== undefined && fence[0] === open) open = undefined
  }
  return inside
}

/** The `## Tasks` section, to the next heading of the same or a higher level. */
const tasksSection = (lines: readonly string[]): { start: number; end: number } | undefined => {
  const start = lines.findIndex(line => heading('Tasks').test(line))
  if (start === -1) return undefined
  const level = /^(#{1,6})/.exec(lines[start]!)?.[1]?.length ?? 1
  const next = lines.findIndex((line, index) => index > start && (/^(#{1,6})/.exec(line)?.[1]?.length ?? 7) <= level)
  return { start, end: next === -1 ? lines.length : next }
}

/**
 * What the plan says per task. A table is read by its header (the mode asks
 * for id, owner, write scope, check, wave); any other line that opens with a
 * task id gives the rest of the line as the title. The first reading of an id
 * that has a field wins, so a `### T1 — title` heading can fill in a table row.
 *
 * `Routing: routine` is read only on an actual task row under `## Tasks`: not
 * in prose elsewhere, not in a fenced example, not as a denial or a question,
 * not twice with two answers, and not on work whose own words name a new
 * feature, UI, auth/security, data/migration or rollout. A markdown without
 * the plan's headings is a fragment and is read whole, as callers pass them.
 */
export function planTasks(markdown: string, ids: readonly string[]): PlanTask[] {
  const lines = markdown.split('\n')
  const fenced = fencedLines(lines)
  const visible = lines.map((line, i) => fenced.has(i) ? '' : line)
  const section = tasksSection(visible)
  const planLike = visible.some(line => /^#{1,2}\s/.test(line)) || section !== undefined
  const uniqueSection = visible.filter(line => heading('Tasks').test(line)).length <= 1
  const found = new Map<string, { title?: string; owner?: string; scope?: string; wave?: number; needs?: string }>()
  const put = (id: string, key: Field, value: string | undefined): void => {
    const row = found.get(id) ?? {}
    // A dash or "none" in the needs cell says the task waits for nothing.
    if (value !== undefined && value !== '' && row[key] === undefined && !(key === 'needs' && NOTHING.test(value))) row[key] = value
    found.set(id, row)
  }
  const wave = (id: string, text: string | undefined): void => {
    const row = found.get(id) ?? {}
    const value = Number(/\d+/.exec(text ?? '')?.[0])
    if (row.wave === undefined && Number.isInteger(value) && value > 0) row.wave = value
    found.set(id, row)
  }
  const labels = new Map<string, Label>()
  const mark = (id: string, affirmative: boolean, line: string): void => {
    // A second task row is ambiguous even if one of its labels is blank.
    labels.set(id, !labels.has(id) && affirmative && routineSafe(line) ? 'routine' : 'other')
  }
  let columns: Map<number, Field | 'wave' | 'routing'> | undefined
  // Examples cannot supply an owner or scope ahead of the real task row.
  for (const [index, line] of visible.entries()) {
    const here = uniqueSection && !line.trimStart().startsWith('>') && !fenced.has(index) && (!planLike || (section !== undefined && index > section.start && index < section.end))
    if (!line.trim().startsWith('|')) {
      columns = undefined
      // `T1 · worker · src/a/** · npm test · wave 1`: the mode's columns on one line.
      const dotted = /^[\s>#-]*(?:[*+][ \t]+)?(?:\*\*|__|`)?(T\d+)(?:\*\*|__|`)?[ \t]*·(.+)$/.exec(line)
      if (dotted !== null) {
        const parts = dotted[2]!.split('·').map(plain)
        put(dotted[1]!, 'owner', parts[0])
        put(dotted[1]!, 'scope', parts[1] === undefined ? undefined : paths(dotted[2]!.split('·')[1]!))
        wave(dotted[1]!, parts.find(part => /\bwave\b/i.test(part)))
        put(dotted[1]!, 'needs', parts.map(part => WAITS.exec(part)?.[1]?.trim()).find(part => part !== undefined))
        if (here) {
          const labels = dotted[2]!.split('·').filter(part => /\brouting\b/i.test(part))
          mark(dotted[1]!, labels.length === 1 && ROUTING.test(labels[0]!.trim()), line)
        }
        continue
      }
      // `T1: title`, `**T1 — title** (files)`, `### T2 (wave 1) - title`; a sentence that only starts with an id is not a title.
      const match = /^[\s>#-]*(?:[*+][ \t]+)?(\*\*|__|`)?(T\d+)(?:\*\*|__|`)?[ \t]*(\([^)]*\))?[ \t]*(?::|[—–-](?=\s)|\.(?=\s))[ \t]*(.+)$/.exec(line)
      if (match === null) continue
      // Inside bold, the title ends where the bold does.
      const rest = match[1] === undefined ? match[4]! : match[4]!.split(match[1])[0]!
      put(match[2]!, 'title', plain(rest))
      wave(match[2]!, /\bwave\s*(\d+)/i.exec(`${match[3] ?? ''} ${rest}`)?.[1])
      const waits = WAITS.exec(match[3]?.slice(1, -1) ?? '')?.[1] ?? WAITS.exec(match[4]!)?.[1]
      put(match[2]!, 'needs', waits === undefined ? undefined : plain(waits))
      if (here) mark(match[2]!, /\(routing:\s*routine\)\s*$/i.test(line) && !/\b(?:not|never|avoid|no)\b/i.test(line), line)
      continue
    }
    const cells = cellsOf(line)
    const written = line.trim().replace(/^\||\|$/g, '').split('|')
    if (cells.every(cell => /^:?-+:?$/.test(cell) || cell === '')) continue
    const id = /^T\d+$/.exec(cells[0] ?? '')?.[0]
    if (id === undefined) {
      // A header row: remember which column holds what.
      columns = new Map()
      const uniqueRouting = cells.filter(cell => /^routing$/i.test(cell)).length === 1
      for (const [index, cell] of cells.entries()) {
        // The first column is the id, whatever its heading says.
        if (index === 0) continue
        const column = COLUMNS.find(entry => entry.name.test(cell))
        if (column?.key === 'routing' && !uniqueRouting) continue
        if (column !== undefined && ![...columns.values()].includes(column.key)) columns.set(index, column.key)
      }
      continue
    }
    let routine = false
    for (const [column, key] of columns ?? []) {
      if (key === 'wave') wave(id, cells[column])
      else if (key === 'routing') routine = /^routine$/i.test(written[column]?.trim() ?? '')
      else put(id, key, key === 'scope' && written[column] !== undefined ? paths(written[column]!) : cells[column])
    }
    if (here) mark(id, routine && !/\brouting\s*:/i.test(line), line)
  }
  return ids.map(id => {
    const row = found.get(id) ?? {}
    const described = `${row.title ?? ''} ${row.scope ?? ''}`.trim()
    // A row that describes no work cannot show its label is unsafe; the approved
    // label stands, as it does for any fragment without title or scope.
    const routine = labels.get(id) === 'routine' && (described === '' || routineSafe(described))
    return { id, ...row, ...(routine ? { routing: 'routine' as const } : {}) }
  })
}

/** The role a task's owner cell names: the cell is a role, often with its route after it. */
export const ownerRole = (task: PlanTask): string => /[a-z]+/.exec((task.owner ?? '').toLowerCase())?.[0] ?? ''

export interface PlanShape {
  readonly tasks: number
  readonly waves: number
  /** The most tasks one wave runs side by side. */
  readonly widest: number
}

/** How the plan's waves run, when every task says its wave. */
export function planShape(rows: readonly PlanTask[]): PlanShape | undefined {
  if (rows.length === 0 || rows.some(row => row.wave === undefined)) return undefined
  const sizes = new Map<number, number>()
  for (const row of rows) sizes.set(row.wave!, (sizes.get(row.wave!) ?? 0) + 1)
  return { tasks: rows.length, waves: sizes.size, widest: Math.max(...sizes.values()) }
}

/** `5 tasks in 3 waves, up to 2 at once`: the line the user reads on the review card. */
export function shapeLine(shape: PlanShape): string {
  const waves = `${shape.waves} ${shape.waves === 1 ? 'wave' : 'waves'}`
  if (shape.tasks === 1) return '1 task'
  return shape.widest === 1 ? `${shape.tasks} tasks in ${waves}, one at a time` : `${shape.tasks} tasks in ${waves}, up to ${shape.widest} at once`
}

/**
 * Worker tasks that sit in a later wave than the first worker task and do not
 * say what they wait for. A 2026-12-02 run put the backend in a wave of its
 * own and the UI and the tool server behind it, although all three met only at
 * a schema and an API shape the plan had already pinned: the two waited for
 * the largest task of the run. A task that names what it waits for can be
 * judged by the advisor and the user; one that names nothing just waits.
 * Review and test tasks come after what they check and are not asked.
 */
export function unexplainedWaits(rows: readonly PlanTask[]): PlanTask[] {
  const workers = rows.filter(row => ownerRole(row) === 'worker' && row.wave !== undefined)
  if (workers.length < 2) return []
  const first = Math.min(...workers.map(row => row.wave!))
  return workers.filter(row => row.wave! > first && row.needs === undefined)
}

/** What the lead is told about a plan whose worker tasks wait without a reason. */
export function waitsText(waiting: readonly PlanTask[]): string {
  const ids = waiting.map(row => row.id).join(', ')
  return [
    `${ids} ${waiting.length === 1 ? 'is a worker task in a later wave, and its row does' : 'are worker tasks in a later wave, and their rows do'} not say what ${waiting.length === 1 ? 'it waits' : 'they wait'} for.`,
    'A task waits only for another task\'s product (generated code, an applied migration, data it reads): name it in a `Needs` column of the Tasks table, e.g. `T1: generated client`.',
    'A task that only meets another at an interface (an API shape, a schema, a type, a file format) runs in the same wave: pin that interface under `## Contract points` and move the task up. When it needs only a small part of an earlier task, make that part its own small task and run the rest side by side.',
  ].join('\n')
}

const DELIVERY_CHARS = 160

/**
 * Where the result stands for the user when the run ends, in the plan's own
 * words. A 2026-12-02 plan left "apply the schema, build, restart" to an
 * administrator in the middle of a long Scope paragraph; the user had named
 * the running site, approved the plan, and then found nothing there. The line
 * has to open with `Live:` or `Not live:` so that the card can show it and
 * nobody has to find it.
 */
export function deliveryLine(markdown: string): string | undefined {
  const lines = markdown.split('\n')
  const start = lines.findIndex(line => heading('Delivery').test(line))
  if (start === -1) return undefined
  for (const line of lines.slice(start + 1)) {
    if (/^#{1,6}[ \t]/.test(line)) return undefined
    const text = line.replace(/^[\s>*-]+/, '').replace(/[*_`]+/g, '').replace(/\s+/g, ' ').trim()
    if (text === '') continue
    if (!/^(?:not live|live)\b/i.test(text)) return undefined
    return text.length <= DELIVERY_CHARS ? text : `${text.slice(0, DELIVERY_CHARS - 1).trimEnd()}…`
  }
  return undefined
}

const CRITERION_CHARS = 800
/** A list item's marker, with the indent before it. */
const ITEM = /^([ \t]*)(?:[-*+]|\d+[.)])[ \t]+(.*)$/
/** A criterion id opening an item: `A1: …`, `**A2** — …`, `A3. …`. A cell range (`A1:BM2`) is not one. */
const CRITERION_ID = /^(?:\*\*|__|`)?(A\d+)(?:\*\*|__|`)?[ \t]*(?::(?=[\s*_]|$)|\.(?=\s)|[—–·-](?=\s)|$)(?:\*\*|__)?[ \t]*(.*)$/

/**
 * The checks under `## Acceptance`, one per top-level list item or table row.
 * An item that opens with an id (`A2: …`) keeps it; the others are numbered in
 * the plan's order, because the plans leads write list their checks as plain
 * bullets and a plan is not sent back for that. A tester gives one verdict per
 * id: a 2026-12-02 tester wrote that a table was clipped at its right edge as
 * a remark beside its passes, and nobody had to decide whether that was a fail.
 */
export function acceptanceCriteria(markdown: string): PlanCriterion[] {
  const lines = markdown.split('\n')
  const start = lines.findIndex(line => heading('Acceptance').test(line))
  if (start === -1) return []
  const items: { id?: string; text: string; kind: 'item' | 'row' | 'text' }[] = []
  const add = (raw: string, kind: 'item' | 'row' | 'text'): void => {
    const match = CRITERION_ID.exec(raw.trim())
    items.push(match === null ? { text: raw.trim(), kind } : { id: match[1]!, text: (match[2] ?? '').trim(), kind })
  }
  let base: number | undefined
  let open = false
  for (const line of lines.slice(start + 1)) {
    if (/^#{1,6}[ \t]/.test(line)) break
    if (line.trim() === '') {
      open = false
      continue
    }
    if (line.trim().startsWith('|')) {
      const cells = line.trim().replace(/^\||\|$/g, '').split('|').map(cell => cell.trim())
      // The row above a separator is the table's header, not a check.
      if (cells.every(cell => /^:?-+:?$/.test(cell) || cell === '')) {
        if (items[items.length - 1]?.kind === 'row') items.pop()
      } else add(cells.filter(cell => cell !== '').join(' · '), 'row')
      open = false
      continue
    }
    const item = ITEM.exec(line)
    const indent = item === null ? undefined : item[1]!.replace(/\t/g, '  ').length
    if (item !== null && (base === undefined || indent! <= base)) {
      base ??= indent
      add(item[2]!, 'item')
      open = true
      continue
    }
    const text = (item?.[2] ?? line).trim()
    // A line that opens with an id is a check wherever it stands: the first live plan (2026-12-07) wrote
    // `A1 — …`, `A2 — …` as four lines with no list marker, and they were read as one wrapped paragraph.
    if (CRITERION_ID.test(text)) {
      add(text, 'item')
      open = true
      continue
    }
    // A nested item or a wrapped line belongs to the check above it.
    const last = items[items.length - 1]
    if (open && last !== undefined) last.text = `${last.text} ${text}`.trim()
    else {
      add(text, 'text')
      open = true
    }
  }
  // Prose around a list introduces it; without a list or a table, each paragraph is a check.
  const listed = items.some(item => item.kind !== 'text') ? items.filter(item => item.kind !== 'text') : items
  const checks = listed.filter(item => item.text !== '' || item.id !== undefined)
  const taken = new Set<string>()
  for (const item of checks) {
    if (item.id !== undefined && taken.has(item.id)) delete item.id
    else if (item.id !== undefined) taken.add(item.id)
  }
  let next = 0
  return checks.map(item => {
    let id = item.id
    if (id === undefined) {
      do next += 1
      while (taken.has(`A${next}`))
      id = `A${next}`
      taken.add(id)
    }
    const text = item.text.replace(/\s+/g, ' ')
    return { id, text: text.length <= CRITERION_CHARS ? text : `${text.slice(0, CRITERION_CHARS - 1).trimEnd()}…` }
  })
}

/** The plan's last step for a tester: the tester rows of its highest wave. */
export function lastTesters(rows: readonly PlanTask[]): string[] {
  const waves = rows.flatMap(row => (row.wave === undefined ? [] : [row.wave]))
  if (waves.length === 0) return []
  const last = Math.max(...waves)
  return rows.filter(row => row.wave === last && ownerRole(row) === 'tester').map(row => row.id)
}

export function readPlan(markdown: string): LeadPlan {
  const title = /^#[ \t]+(.+)$/m.exec(markdown)?.[1]?.trim() ?? ''
  const tasks = [...new Set([...markdown.matchAll(TASK_ID)].map(match => match[1]!))]
  const delivery = deliveryLine(markdown)
  // Where the user will meet the result is a check too, when the plan says the run ends there.
  const criteria = [...acceptanceCriteria(markdown), ...(delivery !== undefined && /^live\b/i.test(delivery) ? [{ id: 'LIVE', text: delivery }] : [])]
  const missing: string[] = [
    ...(title === '' ? ['a `# title`'] : []),
    ...PLAN_SECTIONS.filter(name => !heading(name).test(markdown)).map(name => `\`## ${name}\``),
    ...(tasks.length === 0 ? ['task ids (T1, T2, …) under `## Tasks`'] : []),
    ...(heading('Delivery').test(markdown) && delivery === undefined ? ['a first line `Live: …` or `Not live: …` under `## Delivery`'] : []),
  ]
  return { title: title === '' ? 'Plan' : title, tasks, rows: planTasks(markdown, tasks), criteria, ...(delivery === undefined ? {} : { delivery }), missing, hash: createHash('sha256').update(markdown).digest('hex') }
}

/** What the lead is told when it has no plan, or a plan that is not a plan yet. */
export const PLAN_SHAPE = [
  'Write the plan to .dsh/plans/<YYYY-MM-DD>-<task>.md (today\'s date first) with these headings:',
  '# <title>',
  '## Goal — the outcome and its success criteria',
  '## Scope — what changes, by subsystem; what is out of scope',
  '## Tasks — one row per task: id (T1, T2, …), owner role, write scope, the check that proves it done, its wave, what it needs from an earlier task ("—" when nothing)',
  '## Contract points — only when tasks meet at an interface: C1, C2, … with exact names, types, one example, who provides it and who consumes it',
  '## Acceptance — the checks for the whole result, one per line with an id (A1, A2, …): what the user can observe and how it is checked',
  '## Delivery — first line `Live: <where the user will see the result when the run ends>` or `Not live: <what is left, and who does it>`; then the steps that get it there',
  '## Assumptions — everything you inferred and did not ask the user; "none" if there is nothing',
].join('\n')
