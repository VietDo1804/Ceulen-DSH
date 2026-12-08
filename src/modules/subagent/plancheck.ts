/**
 * Two checks of a plan's task table that read its write scopes as paths.
 *
 * Both come from one session (2026-12-08, three requests, 27, 52 and over 50
 * minutes):
 * - One screen was split over three workers, markup, styles and behaviour,
 *   so that they could run side by side. The worker that wrote the styles
 *   never saw the page: it checked them against a fixture, the hover it wrote
 *   was overridden on the real page, and the drawing the user had asked for
 *   came out as a box.
 * - The user then asked for two lines of text to go and two buttons to change
 *   in that screen. The lead wrote a new plan for it: four tasks, a contract,
 *   two advisor rounds, two review cards, a reviewer and a tester.
 *
 * Pure text in, text out; ./orchestrator.ts decides what to do with it.
 */
import { ownerRole, type PlanTask } from './leadplan.js'
import { firm, inScope, normalizePath, parseScope } from './scope.js'

const MARKUP = /\.(?:tsx|jsx|vue|svelte|astro|html?)$/i
const STYLE = /\.(?:css|scss|sass|less)$/i
const SCRIPT = /\.(?:js|mjs|cjs)$/i
const PAGE = /\.html?$/i
const DOC = /\.(?:md|mdx|txt)$/i

const dirOf = (path: string): string => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '')

/** The files a task row may write, as far as its scope cell names them beyond doubt. */
function rowFiles(row: PlanTask, cwd?: string): string[] {
  const rule = row.scope === undefined ? undefined : parseScope(`Scope: ${row.scope}`)
  if (rule === undefined || rule.readOnly) return []
  return firm(rule, cwd).allow.filter(path => !path.includes('*')).map(path => normalizePath(path.replace(/\/+$/, ''), cwd))
}

/** One view whose parts the plan gives to different workers. */
export interface SplitView {
  /** The directory the view lives in; empty for the project root. */
  readonly dir: string
  /** The worker tasks that share it, in the plan's order. */
  readonly tasks: readonly string[]
}

/**
 * Views built by more than one worker: a row that writes only stylesheets in a
 * directory where another worker row writes the markup, or only scripts beside
 * another row's HTML page. A component file split from a server file in the
 * same directory (`page.tsx` and `actions.ts`) is two layers, not one view,
 * and is not named.
 */
export function splitViews(rows: readonly PlanTask[], cwd?: string): SplitView[] {
  const workers = rows.filter(row => ownerRole(row) === 'worker').map(row => ({ id: row.id, files: rowFiles(row, cwd) }))
  const dirs = new Set(workers.flatMap(worker => worker.files.map(dirOf)))
  const found: SplitView[] = []
  for (const dir of dirs) {
    const here = workers.map(worker => ({ id: worker.id, files: worker.files.filter(path => dirOf(path) === dir) })).filter(worker => worker.files.length > 0)
    const markup = here.filter(worker => worker.files.some(path => MARKUP.test(path)))
    if (markup.length === 0) continue
    const page = markup.some(worker => worker.files.some(path => PAGE.test(path)))
    const apart = here.filter(worker => !worker.files.some(path => MARKUP.test(path)) && worker.files.every(path => STYLE.test(path) || (page && SCRIPT.test(path))))
    if (apart.length === 0) continue
    const tasks = new Set([...markup, ...apart].map(worker => worker.id))
    found.push({ dir, tasks: workers.map(worker => worker.id).filter(id => tasks.has(id)) })
  }
  return found
}

/** What the lead is told about a plan that splits a view. */
export function splitText(views: readonly SplitView[]): string {
  return [
    ...views.map(view => `${view.tasks.join(', ')} are worker tasks on one view (${view.dir === '' ? 'the project root' : `${view.dir}/`}): one writes its markup, another its styles or its script.`),
    'A page, screen or component is one task for one worker: it builds the markup, the styles and the behaviour together on the running page and looks at what it made. Split, the worker that writes the styles checks them against a fixture and never sees the page. Merge those rows into one task and drop the contract point between them; put views, layers (backend, frontend, data) and subsystems side by side instead.',
    'If these really are separate views that only share a directory, submit the plan again as it is.',
  ].join('\n')
}

/** A task of the approved plan that a new plan writes into again. */
export interface Rework {
  /** The approved task. */
  readonly task: string
  readonly scope: string
  /** The files of the new plan that fall inside it. */
  readonly files: readonly string[]
}

/**
 * Approved worker tasks whose files a new plan's worker tasks write again.
 * Notes and docs are left out: `DESIGN.md` is in the scope of nearly every
 * task that touches a page.
 */
export function reworks(fresh: readonly PlanTask[], approved: readonly PlanTask[], cwd?: string): Rework[] {
  const files = [...new Set(fresh.filter(row => ownerRole(row) === 'worker').flatMap(row => rowFiles(row, cwd)).filter(path => !DOC.test(path)))]
  if (files.length === 0) return []
  const found: Rework[] = []
  for (const row of approved) {
    if (ownerRole(row) !== 'worker' || row.scope === undefined) continue
    const parsed = parseScope(`Scope: ${row.scope}`)
    if (parsed === undefined || parsed.readOnly) continue
    const sure = firm(parsed, cwd)
    const rule = { readOnly: false, allow: sure.allow.filter(path => !DOC.test(path)).map(path => normalizePath(path, cwd)), deny: sure.deny.map(path => normalizePath(path, cwd)) }
    const inside = files.filter(path => inScope(path, rule))
    if (inside.length > 0) found.push({ task: row.id, scope: row.scope, files: inside })
  }
  return found
}
