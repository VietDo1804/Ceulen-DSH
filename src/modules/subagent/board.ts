/**
 * The team board of orchestrator mode: the ledger as a table the lead can
 * read (`team_board`, `/orchestrator status`), and the same ledger on disk so
 * a restart does not lose who did what.
 *
 * DSH has a team-task board of its own (dsh-tool-agent-team). Its rows have a
 * fixed shape (owner, blockedBy, write scopes) and nowhere to put a report, a
 * decision or a queue, so the ledger keeps its own file, one per lead session.
 */
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ceulenHome } from '../../core/paths.js'
import { agentName, childState, reportOf, routingSamples, taskOf, teamProblems, unreviewed, type TeamLimits, type TeamSnapshot, type TeamState } from './team.js'
import type { RoutingHistory } from './routing-history.js'
import { adaptiveSummary } from './adaptive.js'

/** What the mode itself has to remember about a lead, beside the ledger. */
export interface LeadRecord {
  readonly planPath?: string
  readonly approved?: string
  readonly approvedTasks?: readonly string[]
  readonly approvedText?: string
  readonly approvedPath?: string
  readonly contractDirs: readonly string[]
  readonly takenOver: readonly string[]
}

export interface BoardFile {
  readonly version: 1
  readonly savedAt: number
  readonly team: TeamSnapshot
  readonly lead: LeadRecord
}

/** A board nobody touched for this long belongs to a session that is not coming back. */
const STALE_BOARD_MS = 14 * 24 * 60 * 60 * 1_000

const boardDir = (): string => join(ceulenHome(), 'team')
export const boardPath = (leadId: string): string => join(boardDir(), `${leadId.replace(/[^\w.-]/g, '_')}.json`)

/** Write the board atomically; a failure is the caller's to log. */
export function saveBoard(leadId: string, file: BoardFile): void {
  mkdirSync(boardDir(), { recursive: true })
  const path = boardPath(leadId)
  // The plan text and the briefs are the project's own: readable by the user only, like the settings.
  writeFileSync(`${path}.tmp`, JSON.stringify(file), { mode: 0o600 })
  renameSync(`${path}.tmp`, path)
}

export function loadBoard(leadId: string): BoardFile | undefined {
  try {
    const file = JSON.parse(readFileSync(boardPath(leadId), 'utf8')) as BoardFile
    return file?.version === 1 && file.team?.state?.leadId === leadId ? file : undefined
  } catch {
    return undefined
  }
}

export function dropBoard(leadId: string): void {
  rmSync(boardPath(leadId), { force: true })
}

export function pruneBoards(now = Date.now()): void {
  let names: string[]
  try {
    names = readdirSync(boardDir())
  } catch {
    return
  }
  for (const name of names) {
    try {
      const path = join(boardDir(), name)
      if (now - statSync(path).mtimeMs > STALE_BOARD_MS) rmSync(path, { force: true })
    } catch {
      // Another process may have removed it.
    }
  }
}

const ago = (ms: number): string => {
  const seconds = Math.max(0, Math.round(ms / 1000))
  return seconds < 90 ? `${seconds}s` : `${Math.round(seconds / 60)}m`
}

const share = (context: number | undefined, window: number | undefined): string | undefined =>
  context === undefined || window === undefined || window <= 0 ? undefined : `${Math.round(context / window * 100)}%`

/** How full an agent's context is, 0–1; undefined before its first request. */
export function contextShare(child: { context?: number; contextWindow?: number }): number | undefined {
  return child.context === undefined || child.contextWindow === undefined || child.contextWindow <= 0 ? undefined : child.context / child.contextWindow
}

function table(rows: readonly (readonly string[])[]): string[] {
  const widths: number[] = []
  for (const row of rows) for (const [index, cell] of row.entries()) widths[index] = Math.max(widths[index] ?? 0, cell.length)
  return rows.map(row => `  ${row.map((cell, index) => index === row.length - 1 ? cell : cell.padEnd(widths[index]!)).join('  ').trimEnd()}`)
}

/**
 * The board as text: who is on the team and what each is doing, every task
 * that was handed out and what became of it, what waits, and what is wrong.
 */
export function boardText(state: TeamState, now: number, limits: TeamLimits, history?: RoutingHistory): string {
  const lines: string[] = []
  const open = state.waves.find(wave => wave.settledAt === undefined)
  const plan = state.plan === undefined ? 'no plan yet' : `plan ${state.plan.path} (${state.plan.state})`
  lines.push(`Team board · ${plan} · ${open === undefined ? 'no wave running' : `wave ${open.index} running`} · ${state.checkpoints} checkpoints · ${state.corrections} corrections`)
  const children = [...state.children.values()]
  if (children.length === 0) lines.push('No agent yet.')
  else {
    lines.push('Agents')
    lines.push(...table(children.map(child => {
      const status = childState(state, child.id)
      const waiting = state.queue.filter(item => item.childId === child.id).length
      const parked = state.waves.some(wave => wave.entries.some(entry => entry.childId === child.id && entry.state === 'paused'))
      const full = share(child.context, child.contextWindow)
      return [
        agentName(child),
        child.role,
        status === 'running' ? 'running' : status === 'completed' ? 'idle' : status,
        `${child.brief.task === undefined ? '' : `${child.brief.task} · `}${child.label}`,
        [full === undefined ? undefined : `ctx ${full}`, child.tasks > 1 ? `${child.tasks} tasks` : undefined, parked ? '1 parked' : undefined, waiting > 0 ? `${waiting} queued` : undefined,
          status === 'running' && child.calls > 0 ? `${child.calls} calls` : undefined, child.compactions > 0 ? `compacted ${child.compactions}×` : undefined,
          child.copy === undefined ? undefined : child.copy.conflicts.length > 0 ? `own copy · ${child.copy.conflicts.length} not merged` : 'own copy'].filter(part => part !== undefined).join(' · '),
      ]
    })))
  }
  const runs = state.waves.flatMap(wave => wave.entries.map(entry => ({ wave, entry })))
  if (runs.length > 0) {
    lines.push('Runs')
    lines.push(...table(runs.map(({ wave, entry }) => {
      const child = state.children.get(entry.childId)
      const report = reportOf(state, entry)
      const outcome = entry.state === 'running' ? 'running'
        : entry.state === 'paused' ? 'paused'
          : entry.decision ?? (entry.state !== 'completed' ? entry.state : report.status === 'blocked' ? 'blocked' : unreviewed(entry) ? 'not reviewed' : wave.settledAt === undefined ? 'handed off' : 'in review')
      return [
        `w${wave.index}`,
        taskOf(state, entry) ?? '-',
        child === undefined ? entry.childId : agentName(child),
        entry.kind === 'fix' ? 'fix' : 'task',
        outcome,
        [report.status === undefined || report.status === 'done' ? undefined : `reported ${report.status}`, report.blocker].filter(part => part !== undefined).join(' · '),
      ]
    })))
  }
  if (state.queue.length > 0) {
    lines.push('Queue (delivered in this order)')
    lines.push(...table(state.queue.map(item => [
      item.id,
      item.name,
      `${item.task === undefined ? '' : `${item.task} · `}${item.label}`,
      item.priority,
      `waiting ${ago(now - item.queuedAt)} · ${item.reason === 'busy' ? 'its agent is busy' : item.reason === 'pool' ? 'no free agent slot' : `same files as ${item.behind ?? 'a running agent'}`}`,
    ])))
  }
  lines.push(...routingLines(state, now, history))
  const problems = teamProblems(state, now, limits)
  if (problems.length > 0) {
    lines.push('Problems')
    for (const problem of problems) lines.push(`  ! ${problem.text}`)
  }
  return lines.join('\n')
}

/** Show the latest decision even on a cold start, when statistics are unavailable. */
export function routingLines(state: TeamState, now: number, history?: RoutingHistory): string[] {
  const runs = state.waves.flatMap(wave => wave.entries).reverse()
  const last = runs.find(entry => entry.routing)?.routing
  const worker = runs.find(entry => entry.routing?.fresh && state.children.get(entry.childId)?.role === 'worker')?.routing
  if (!last || last.mode === 'off' || (last.mode === 'reuse' && (!worker || worker.mode === 'off'))) return []
  const live = routingSamples(state)
  const samples = (history?.samples(live) ?? live).filter(row => row.workspace === worker?.workspace && row.preset === worker?.preset)
  const summary = adaptiveSummary(samples, 'worker', now)
  return [
    `Adaptive routing: ${last.mode} · ${last.fresh ? 'fresh' : 'reuse'} · default ${last.defaultRoute ?? 'unknown'} · selected ${last.route || 'parent'} · runtime ${last.verified ? last.actual : 'unknown'} · ${last.reason}`,
    ...(summary ? summary.split('\n').map(line => `  ${line}`) : []),
  ]
}
