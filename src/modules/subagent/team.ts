/**
 * The team ledger of orchestrator mode: who the lead dispatched, in which
 * wave, with which brief, and what the lead decided at each checkpoint. One
 * ledger serves the mode itself (checkpoints, `/orchestrator status`) and the
 * Team side panel, so the panel never shows a second opinion. Pure: no host,
 * no timers.
 */
import { parseTodos, type TodoItem } from '../todoview/index.js'
import { ASIDE, HEADED, changedWords, inScope, parseChanged, parseScope, type ScopeRule } from './scope.js'
import type { TeamCopy } from './isolate.js'
import { briefCriteria, parseAcceptance, type CriterionLine } from './acceptance.js'
import { parseTuple } from './adaptive.js'
import { runKey, type RunSample } from './routing-history.js'

/**
 * What the lead decided about one run after its wave's checkpoint. `followed up`:
 * the same agent got a follow-up task (T3.f1) on this work.
 */
export type Decision = 'accepted' | 'corrected' | 'taken over' | 'followed up'

/** Adaptive-routing record of one run: which tuple started it, and the usage the run reported. */
export interface TeamRouting {
  /** `provider/model:effort` the child was started on. */
  readonly route: string
  readonly defaultRoute?: string
  readonly mode: string
  readonly reason: string
  readonly eligible: boolean
  readonly fresh: boolean
  readonly routine: boolean
  readonly preset?: string
  readonly workspace?: string
  readonly pinned?: boolean
  readonly queueMs?: number
  // Only a committed, explicit request header plus matching model response can verify a tuple.
  actual?: string
  verified?: boolean
  mismatch?: boolean
  failure?: 'timeout' | 'rate-limit' | 'transport' | 'error'
  interrupted?: boolean
  checkPassed?: boolean
  reportedPass?: boolean
  checkFailed?: boolean
  scopeFailed?: boolean
  partial?: boolean
  durationMs?: number
  usage?: { inputTokens?: number; outputTokens?: number; cacheReadTokens?: number }
}

/** What a child said about one run, read from its handoff report. */
export interface TeamReport {
  status?: 'done' | 'partial' | 'blocked'
  blocker?: string
  changed?: readonly string[]
  changedWords?: readonly string[]
  /** The report has a CHECKS line. */
  checks?: boolean
  /** The report names a look at the rendered page (the runtime audit or a screenshot). */
  looked?: boolean
  /** A tester's verdicts on the plan's acceptance criteria. */
  acceptance?: readonly CriterionLine[]
}

/** One run of an agent inside a wave: a brief, or a correction. */
export interface TeamEntry {
  readonly childId: string
  kind: 'brief' | 'fix'
  /** `running`, `paused` (interrupted for another task, to be resumed), or the stop reason of this run. */
  state: string
  readonly startedAt: number
  endedAt?: number
  decision?: Decision
  /**
   * The lead moved on without deciding on this run. It is neither accepted nor
   * waiting for review any more: it reads `not reviewed` until the board marks
   * its task done.
   */
  passed?: boolean
  /** The brief and label of this run; an agent can have several. */
  brief?: TeamBrief
  label?: string
  /** Adaptive-routing record of this run, when the harness chose or recorded its route. */
  routing?: TeamRouting
  /** What the agent reported for this run, kept when its next task starts. */
  report?: TeamReport
}

/** Work that waits: for its agent to finish, for a free slot, or for a writer in the same files. */
export interface TeamQueued {
  readonly id: string
  /** The agent it is for; undefined for an agent that does not exist yet. */
  readonly childId?: string
  readonly name: string
  readonly role: string
  readonly label: string
  readonly task?: string
  readonly priority: Priority
  readonly queuedAt: number
  readonly reason: 'busy' | 'pool' | 'overlap'
  /** The agent whose running work it waits behind, when that is another one. */
  readonly behind?: string
}

export type Priority = 'high' | 'normal' | 'low'

/** A message the harness delivered to an agent, and how far it got. */
export interface TeamMessage {
  readonly id: string
  readonly childId: string
  readonly task?: string
  readonly kind: 'task' | 'fix' | 'answer' | 'resume' | 'notice'
  readonly text: string
  readonly at: number
  /** `accepted` by the agent's inbox, `delivered` into a step, `acted` once the agent did something after it. */
  state: 'accepted' | 'delivered' | 'acted'
  deliveredAt?: number
}

/** Children dispatched or resumed between two checkpoints. */
export interface TeamWave {
  readonly index: number
  /** The plan it was opened under (TeamState.planRound); scouts sent before any plan count toward the first one. */
  readonly plan: number
  readonly startedAt: number
  readonly entries: TeamEntry[]
  /** When its checkpoint fired; the lead reviews from then on. */
  settledAt?: number
}

/** The lead's plan file and where it stands with the user. */
export interface TeamPlan {
  /** Relative to the lead's working directory. */
  readonly path: string
  readonly title: string
  /** Task ids the plan lists (T1, T2, …). */
  readonly tasks: readonly string[]
  /** What the plan says per task (owner, wave, title), for the team map. */
  readonly rows?: readonly TeamTask[]
  /** `draft` until the user approves it; `advisor` while the advisor reads it; `review` while the approval card is open. */
  readonly state: 'draft' | 'advisor' | 'review' | 'approved'
}

export interface TeamTask {
  readonly id: string
  readonly title?: string
  readonly owner?: string
  readonly scope?: string
  readonly wave?: number
  readonly routing?: 'routine'
}

export interface TeamBrief {
  /** The plan task(s) this child carries out. */
  readonly task?: string
  readonly goal?: string
  readonly scope?: string
  readonly acceptance?: string
  /** Acceptance criteria of the plan the brief names (A1, LIVE). */
  readonly criteria?: readonly string[]
}

export interface TeamChild {
  readonly id: string
  readonly role: string
  /** Its name in the team (`worker-1`): what the lead addresses it by. */
  readonly name?: string
  /** Label and brief of the task it has now, or had last. */
  label: string
  brief: TeamBrief
  /** How many briefs it has had. */
  tasks: number
  corrections: number
  /** The lead's last message to it: a correction to settled work, or an answer mid-run. */
  note?: { readonly kind: 'fix' | 'answer'; readonly text: string }
  /** From the handoff report the child sent back. */
  status?: 'done' | 'partial' | 'blocked'
  blocker?: string
  /** The write scope its brief named, when it names paths or says read-only. */
  scopeRule?: ScopeRule
  /** The files its last report lists under CHANGED; undefined while no report has that line. */
  changed?: readonly string[]
  /** Every word of that CHANGED line, for files with a bare name. */
  changedWords?: readonly string[]
  /** Its last report has a CHECKS line. */
  checks?: boolean
  /** The report names a look at the rendered page (the runtime audit or a screenshot). */
  looked?: boolean
  /** A tester's verdicts on the plan's acceptance criteria, from its last report. */
  acceptance?: readonly CriterionLine[]
  /** Prompt tokens of its last request, and its model's window. */
  context?: number
  contextWindow?: number
  /** When its session last showed an event. */
  activeAt?: number
  /** Tool calls in the run it is on. */
  calls: number
  /** The lead was told that this run has taken many calls. Nothing is said to the agent: no task has a call budget. */
  longTold?: boolean
  /** The lead was told that it has gone quiet, for the run it is on. */
  stallTold?: boolean
  /** Times its history was compacted before a new task. */
  compactions: number
  lastRoutingSeq?: number
  /** The route tuple this child was last started on, when the harness recorded one. */
  route?: string
  /** It works in a copy of the project of its own; its changes are merged in at each handoff. */
  copy?: TeamCopy
}

export interface TeamState {
  failedStarts?: RunSample[]
  readonly leadId: string
  route?: string
  /** The lead's reasoning effort, when the host says. */
  effort?: string
  /** Each role's route right now (`provider/model:effort`), for a role nobody was dispatched on yet. */
  routes?: Readonly<Record<string, string>>
  readonly startedAt: number
  /** The lead's own turn is running. */
  busy: boolean
  /**
   * A checkpoint the lead still owes a review: `queued` while its notice waits
   * for the lead's next turn, `seen` once a turn has it. The lead can sit idle
   * for a while in between (an advisor pass, a queued message).
   */
  review: 'none' | 'queued' | 'seen'
  plan?: TeamPlan
  /** How many plan files the lead has written so far: a new path is a new plan. */
  planRound: number
  /** When the lead's latest turn began, and when the advisor last read its plan at the plan gate. */
  turnAt?: number
  advisedAt?: number
  board?: readonly TodoItem[]
  /** The contract file, relative to the lead's working directory. */
  contract?: string
  readonly children: Map<string, TeamChild>
  readonly waves: TeamWave[]
  checkpoints: number
  corrections: number
  takeovers: number
  /** Files the lead took over, as it named them. */
  readonly takenOver: string[]
  /** Work waiting for an agent, a slot or a file area, in delivery order. */
  readonly queue: TeamQueued[]
  /** The last messages the harness delivered for the lead. */
  readonly messages: TeamMessage[]
}

/** One child of a settled wave, as the checkpoint notice needs it. */
export interface CheckpointRow {
  readonly role: string
  readonly label: string
  readonly state: string
  readonly id: string
  readonly wave: number
  readonly scope?: ScopeRule
  readonly changed?: readonly string[]
  readonly words?: readonly string[]
  /** The agent's team name, and the plan task of this run. */
  readonly name?: string
  readonly task?: string
  /** The handoff status of this run, and whether its report had a CHECKS line. */
  readonly status?: TeamReport['status']
  readonly checks?: boolean
  /** Its report names a look at the rendered page. */
  readonly looked?: boolean
  /** The acceptance criteria its brief named, and the verdicts its report gave. */
  readonly criteria?: readonly string[]
  readonly acceptance?: readonly CriterionLine[]
}

export type TeamPhase = 'plan' | 'contract' | 'dispatch' | 'review' | 'done'

const FIELD = (name: string): RegExp => new RegExp(`^[\\s>*#-]*(?:\\*\\*|__)?${name}(?:\\*\\*|__)?\\s*:(?:\\*\\*|__)?[ \\t]*(.*)$`, 'im')
const PLAN = FIELD('Plan')
const GOAL = FIELD('Goal')
const SCOPE = FIELD('Scope')
const ACCEPTANCE = FIELD('Acceptance')
const STATUS = /^[\s>*#-]*(?:\*\*|__)?STATUS(?:\*\*|__)?\s*:(?:\*\*|__)?\s*(done|partial|blocked)\b/gim
const BLOCKERS = FIELD('BLOCKERS')
/** A correction usually opens with a courtesy line; the gap it names is what the panel should show. */
const GAP = FIELD('(?:Gap|Fix|Problem|Issue)')
const LINE_CELLS = 160

function firstLine(text: string): string | undefined {
  const line = text.split('\n').map(part => part.replace(/[*_`]+/g, '').trim()).find(part => part !== '')
  return line === undefined ? undefined : line.slice(0, LINE_CELLS)
}

/** A labelled field's text: the rest of its line, or the next non-empty line. */
function field(pattern: RegExp, text: string): string | undefined {
  const match = pattern.exec(text)
  if (match === null) return undefined
  return firstLine(match[1] ?? '') ?? firstLine(text.slice(match.index + match[0].length))
}

/** A plan task id, or a follow-up on one: T3, T3.f1. */
const TASK_ID = /\bT\d+(?:\.f\d+)?\b/g

/** The plan task a follow-up belongs to: T3 for T3.f1. */
export const baseTask = (id: string): string => id.replace(/\.f\d+$/, '')

export const isFollowUp = (id: string): boolean => /\.f\d+$/.test(id)

/** Plan task ids named on a brief's `Plan:` line; a follow-up keeps its own id (T3.f1). */
export function briefTasks(task: string): string[] {
  const match = PLAN.exec(task)
  return match === null ? [] : [...new Set((match[1] ?? '').match(TASK_ID) ?? [])]
}

export function parseBrief(task: string): TeamBrief {
  const tasks = briefTasks(task)
  const goal = field(GOAL, task)
  const scope = field(SCOPE, task)
  const acceptance = field(ACCEPTANCE, task)
  const criteria = briefCriteria(task)
  return {
    ...(tasks.length === 0 ? {} : { task: tasks.join(' ') }),
    ...(goal === undefined ? {} : { goal }),
    ...(scope === undefined ? {} : { scope }),
    ...(acceptance === undefined ? {} : { acceptance }),
    ...(criteria.length === 0 ? {} : { criteria }),
  }
}

const JSON_STATUS = /"status"\s*:\s*"(done|partial|blocked)"/gi
const JSON_BLOCKERS = /"blockers?"\s*:\s*"((?:[^"\\]|\\.)*)"/i
const JSON_CHANGED = /"changed"\s*:\s*\[([^\]]*)\]/gi
/** `CHECKS:`, also with an aside or as a heading: a worker that wrote `CHECKS (all run by me):`, then `**CHECKS**`, was told it had named no check (2026-12-02). */
const CHECKS = new RegExp(`^[\\s>*#-]*(?:\\*\\*|__)?CHECKS(?:\\*\\*|__)?${ASIDE}\\s*:|${HEADED('CHECKS')}|"checks"\\s*:`, 'im')
/** A look at the rendered page: the runtime audit, a screenshot, or a tester's `look <url> · <state>: …` line. Driving the page through the browser tool is not one. */
const LOOK = /\bux_audit\b|\bscreenshots?\b|^[\s>*-]*look\b/i
const NOT_DONE = /\bnot run\b|\bnot available\b|\bunavailable\b|\bskipped\b|\bcould not\b|\bcannot\b|\bno server\b|\bkhông\b|\bchưa\b/i

/** The report names a look at the rendered page that was really taken; "ux_audit: not run" is not one. */
export function lookedAtPage(text: string): boolean {
  return text.split('\n').some(line => LOOK.test(line) && !NOT_DONE.test(line))
}

const NO_BLOCKER = /^(?:none\b|no\b|n\/a|[-—]\s*$)/i

/**
 * STATUS and BLOCKERS of a handoff report; the last STATUS line wins. A typed
 * reply (one JSON object) carries the same under `status` and `blockers`.
 */
export function parseReport(text: string): { status?: TeamChild['status']; blocker?: string } {
  let status: TeamChild['status']
  for (const match of text.matchAll(STATUS)) status = match[1]!.toLowerCase() as TeamChild['status']
  if (status === undefined) for (const match of text.matchAll(JSON_STATUS)) status = match[1]!.toLowerCase() as TeamChild['status']
  const typed = JSON_BLOCKERS.exec(text)?.[1]?.replace(/\\(.)/g, '$1').trim()
  const raw = field(BLOCKERS, text) ?? (typed === undefined || typed === '' ? undefined : firstLine(typed))
  const blocker = raw === undefined || NO_BLOCKER.test(raw) ? undefined : raw
  return { ...(status === undefined ? {} : { status }), ...(blocker === undefined ? {} : { blocker }) }
}

/** The files a typed reply lists under `"changed"`; undefined when it has no such key. */
export function typedChanged(text: string): string[] | undefined {
  let last: RegExpExecArray | undefined
  for (const match of text.matchAll(JSON_CHANGED)) last = match
  if (last === undefined) return undefined
  return [...new Set([...(last[1] ?? '').matchAll(/"((?:[^"\\]|\\.)*)"/g)].map(match => match[1]!.trim()).filter(path => path !== ''))]
}

const openWave = (state: TeamState): TeamWave | undefined => {
  const last = state.waves[state.waves.length - 1]
  return last === undefined || last.settledAt !== undefined ? undefined : last
}

/**
 * The run an agent is on: its running one, else its newest. An agent that was
 * interrupted for another task has a paused run behind the running one.
 */
const lastEntry = (state: TeamState, childId: string): TeamEntry | undefined => {
  let newest: TeamEntry | undefined
  for (let wave = state.waves.length - 1; wave >= 0; wave--) {
    const entries = state.waves[wave]!.entries
    for (let index = entries.length - 1; index >= 0; index--) {
      const entry = entries[index]!
      if (entry.childId !== childId) continue
      if (entry.state === 'running') return entry
      newest ??= entry
    }
  }
  return newest
}

const pausedEntry = (state: TeamState, childId: string): TeamEntry | undefined => {
  for (let wave = state.waves.length - 1; wave >= 0; wave--) {
    const entries = state.waves[wave]!.entries
    for (let index = entries.length - 1; index >= 0; index--) if (entries[index]!.childId === childId && entries[index]!.state === 'paused') return entries[index]
  }
  return undefined
}

/** The run an agent is on, or was on last. */
export const currentRun = (state: TeamState, childId: string): TeamEntry | undefined => lastEntry(state, childId)

/** An agent has a run parked behind the one it is on. */
export const hasParked = (state: TeamState, childId: string): boolean => pausedEntry(state, childId) !== undefined

/** `running`, or the stop reason of the child's latest activation. */
export const childState = (state: TeamState, childId: string): string => lastEntry(state, childId)?.state ?? 'running'

/**
 * The advisor read this lead's plan at the plan gate during the lead's latest
 * turn. What it had to say went to the lead or onto the user's card then; a
 * second reading of the same turn at its end raised a point again that the
 * user had just approved the plan with (2026-12-08).
 */
export const advisedThisTurn = (state: TeamState): boolean => state.advisedAt !== undefined && state.turnAt !== undefined && state.advisedAt >= state.turnAt

export const runningEntries = (state: TeamState): TeamEntry[] => state.waves.flatMap(wave => wave.entries.filter(entry => entry.state === 'running'))

/** One fresh attempt per sample. Later corrections add active time, never another first pass. */
export function routingSamples(state: TeamState): RunSample[] {
  const out = [...(state.failedStarts ?? [])]
  const chains = new Map<string, TeamEntry[]>()
  const first = new Map<string, TeamEntry[]>()
  for (const wave of state.waves) {
    for (const entry of wave.entries) {
      if (entry.kind === 'fix') chains.get(entry.childId)?.push(entry)
      else {
        const runs = [entry]
        chains.set(entry.childId, runs)
        if (entry.routing?.fresh) first.set(entry.childId, runs)
      }
    }
  }
  // An agent can have several briefs; only its first one can be a fresh run.
  for (const runs of first.values()) {
    const entry = runs[0]!
    const r = entry.routing
    if (!r?.fresh || !r.routine || !r.eligible || !r.workspace || !r.preset || !parseTuple(r.route) ||
        (r.mode !== 'observe' && r.mode !== 'auto') || state.children.get(entry.childId)?.role !== 'worker') continue
    const last = runs[runs.length - 1]!
    if (entry.state === 'running' || entry.state === 'paused' || entry.routing?.interrupted || /cancel|interrupt|abort/i.test(entry.state)) continue
    const failure = runs.find(run => run.routing?.failure)?.routing?.failure
    const availabilityFail = failure !== undefined || runs.some(run => /^(?:error|timeout|rate[-_ ]?limit|transport|failed)$/i.test(run.state))
    const qualityFail = runs.length > 1 || runs.some(run => {
      const report = reportOf(state, run)
      return run.decision === 'corrected' || run.decision === 'taken over' || report.status === 'partial' || report.status === 'blocked' ||
        !!report.blocker || !!run.routing?.checkFailed || !!run.routing?.scopeFailed || report.acceptance?.some(line => line.verdict === 'fail')
    })
    const mismatch = runs.some(run => run.routing?.mismatch)
    const verified = r.verified === true && r.actual === r.route && !mismatch
    const attemptedFailure = !verified && (availabilityFail || (r.mode === 'auto' && !!r.defaultRoute && r.route !== r.defaultRoute && (mismatch || last.state === 'completed')))
    if (!verified && !attemptedFailure) continue
    const report = reportOf(state, last)
    const accepted = verified && last.state === 'completed' && last.decision === 'accepted' && report.status === 'done' &&
      !report.blocker && !last.routing?.scopeFailed && last.routing?.reportedPass === true && last.routing.checkPassed === true
    const firstPass = accepted && !qualityFail && !availabilityFail && entry.kind === 'brief'
    const timed = runs.every(run => run.routing?.verified && !run.routing.interrupted && run.routing.durationMs !== undefined && run.routing.durationMs > 0)
    const activeMs = timed ? runs.reduce((total, run) => total + run.routing!.durationMs!, 0) : undefined
    const tokens = (key: 'inputTokens' | 'outputTokens' | 'cacheReadTokens'): number | undefined => {
      const counts = runs.flatMap(run => run.routing?.usage?.[key] ?? [])
      return counts.length ? counts.reduce((sum, n) => sum + n, 0) : undefined
    }
    out.push({
      run: runKey(state.leadId, entry.childId, entry.startedAt), workspace: r.workspace, preset: r.preset, role: 'worker',
      route: r.route, fresh: true, routine: true, startedAt: entry.startedAt, verified, pinned: r.pinned === true,
      queueMs: r.queueMs, activeMs, durationMs: accepted ? activeMs : undefined, accepted,
      evaluated: firstPass || qualityFail || availabilityFail || attemptedFailure,
      ...(firstPass ? { firstPass } : {}), qualityFail, availabilityFail: availabilityFail || attemptedFailure,
      attemptedFailure, failure: mismatch ? 'mismatch' : failure,
      inputTokens: tokens('inputTokens'), outputTokens: tokens('outputTokens'), cacheReadTokens: tokens('cacheReadTokens'),
      partial: runs.some(run => run.routing?.partial || !run.routing?.usage),
    })
  }
  return out
}

/** What the agent said about this run: its own snapshot once the agent has moved on, else the agent's current report. */
export function reportOf(state: TeamState, entry: TeamEntry): TeamReport {
  if (entry.report !== undefined) return entry.report
  const child = state.children.get(entry.childId)
  return child === undefined ? {} : { status: child.status, blocker: child.blocker, changed: child.changed, changedWords: child.changedWords, checks: child.checks, looked: child.looked, acceptance: child.acceptance }
}

/** The plan task of one run, e.g. `T3` or `T3.f1`. */
export const taskOf = (state: TeamState, entry: TeamEntry): string | undefined => (entry.brief ?? state.children.get(entry.childId)?.brief)?.task

/** Reviewed work the lead has not decided on yet. */
export const pendingEntries = (state: TeamState, wave: TeamWave): TeamEntry[] => wave.entries
  .filter(entry => entry.decision === undefined && entry.passed !== true && entry.state === 'completed' && reportOf(state, entry).status !== 'blocked')

/** Finished work the lead went past without a decision. */
export const unreviewed = (entry: TeamEntry): boolean => entry.decision === undefined && entry.passed === true && entry.state === 'completed'

/** The agent a lead means by a team name or a session id. */
export function findChild(state: TeamState, ref: string): TeamChild | undefined {
  const direct = state.children.get(ref)
  if (direct !== undefined) return direct
  for (const child of state.children.values()) if (child.name === ref) return child
  return undefined
}

/** What the lead calls an agent: its team name, else its session id. */
export const agentName = (child: Pick<TeamChild, 'id' | 'name'>): string => child.name ?? child.id

const ORDER: Record<Priority, number> = { high: 0, normal: 1, low: 2 }

/** A wave is over when nothing in it runs, nothing is parked, and nothing waits to start. */
const waveBusy = (state: TeamState, wave: TeamWave): boolean => state.queue.length > 0 || wave.entries.some(entry => entry.state === 'running' || entry.state === 'paused')

/** A reviewed wave from an earlier plan: history, not where the lead is now. */
export const earlierWave = (state: TeamState, wave: TeamWave): boolean =>
  wave.plan < state.planRound && wave.settledAt !== undefined && pendingEntries(state, wave).length === 0

/** Where the lead is in its loop; `done` once everything settled, was reviewed, and its turn ended. */
export function phaseOf(state: TeamState): TeamPhase {
  // Scouts sent out before the plan is approved are part of planning.
  if (state.plan !== undefined && state.plan.state !== 'approved') return 'plan'
  if (runningEntries(state).length > 0) return 'dispatch'
  // A new plan starts at its own first step: the reviewed waves of earlier plans do not count.
  if (state.waves.some(wave => !earlierWave(state, wave))) return state.busy || state.review !== 'none' ? 'review' : 'done'
  if (state.plan === undefined) return 'plan'
  return state.contract === undefined ? 'contract' : 'dispatch'
}

/** The saved form of one lead's ledger: plain data, no maps. */
export interface TeamSnapshot {
  readonly version: 1
  readonly state: Omit<TeamState, 'children'> & { readonly children: readonly TeamChild[] }
}

const MESSAGE_CAP = 40

export class TeamStore {
  private readonly leads = new Map<string, TeamState>()
  private readonly owners = new Map<string, TeamState>()
  /** The path behind each lead's current plan round; a plan read as missing does not end the round. */
  private readonly planPaths = new Map<string, string>()
  private readonly listeners = new Set<() => void>()
  private latest: string | undefined
  private version = 0
  private serial = 0
  /** Called when a lead's next wave opens, before its first child is listed. */
  onWaveOpen: ((leadId: string, wave: number) => void) | undefined

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /** Changes on every mutation; `useSyncExternalStore` snapshot. */
  getVersion = (): number => this.version

  private emit(): void {
    this.version++
    for (const listener of [...this.listeners]) {
      try {
        listener()
      } catch {
        // A broken view must not stop the ledger.
      }
    }
  }

  get size(): number {
    return this.leads.size
  }

  get(leadId: string | undefined): TeamState | undefined {
    return leadId === undefined ? undefined : this.leads.get(leadId)
  }

  /** The team of the session the user is on, else the newest one. */
  current(focus?: string): TeamState | undefined {
    return this.get(focus) ?? this.get(this.latest)
  }

  leadOfChild(childId: string): TeamState | undefined {
    return this.owners.get(childId)
  }

  open(leadId: string, route: string | undefined, now: number): TeamState {
    let state = this.leads.get(leadId)
    if (state === undefined) {
      state = {
        leadId, ...(route === undefined ? {} : { route }), startedAt: now, busy: false, review: 'none', planRound: 0,
        children: new Map(), waves: [], checkpoints: 0, corrections: 0, takeovers: 0, takenOver: [], queue: [], messages: [],
      }
      this.leads.set(leadId, state)
    }
    this.latest = leadId
    this.emit()
    return state
  }

  /** Who the lead is right now: its route and effort, and the route of every role. */
  describe(leadId: string, lead: { route?: string; effort?: string; routes?: Readonly<Record<string, string>> }): void {
    const state = this.leads.get(leadId)
    if (state === undefined) return
    const routes = lead.routes ?? state.routes
    if (state.route === (lead.route ?? state.route) && state.effort === lead.effort && JSON.stringify(state.routes) === JSON.stringify(routes)) return
    state.route = lead.route ?? state.route
    state.effort = lead.effort
    state.routes = routes
    this.emit()
  }

  close(leadId: string): void {
    const state = this.leads.get(leadId)
    if (state === undefined) return
    this.leads.delete(leadId)
    this.planPaths.delete(leadId)
    for (const childId of state.children.keys()) this.owners.delete(childId)
    if (this.latest === leadId) this.latest = [...this.leads.keys()].pop()
    this.emit()
  }

  reset(): void {
    this.leads.clear()
    this.owners.clear()
    this.planPaths.clear()
    this.latest = undefined
    this.emit()
  }

  /** The ledger of one lead as plain data, for the board file. */
  snapshot(leadId: string): TeamSnapshot | undefined {
    const state = this.leads.get(leadId)
    if (state === undefined) return undefined
    return { version: 1, state: { ...state, children: [...state.children.values()] } }
  }

  /**
   * Bring a saved ledger back after a restart. Nothing of it is running any
   * more: a run that was under way reads `interrupted`, queued work is gone
   * (its names are returned), and an open wave is closed without a checkpoint.
   */
  restore(snapshot: TeamSnapshot, now: number): { state: TeamState; interrupted: string[]; dropped: string[] } | undefined {
    const saved = snapshot?.state
    if (snapshot?.version !== 1 || saved === undefined || typeof saved.leadId !== 'string' || !Array.isArray(saved.children) || !Array.isArray(saved.waves)) return undefined
    this.close(saved.leadId)
    const interrupted: string[] = []
    const children = new Map<string, TeamChild>()
    for (const child of saved.children) children.set(child.id, { ...child, calls: child.calls ?? 0, tasks: child.tasks ?? 1, compactions: child.compactions ?? 0, stallTold: false })
    const waves: TeamWave[] = saved.waves.map(wave => ({
      ...wave,
      settledAt: wave.settledAt ?? now,
      entries: wave.entries.map(entry => {
        if (entry.state !== 'running' && entry.state !== 'paused') return { ...entry }
        const child = children.get(entry.childId)
        if (child !== undefined) interrupted.push(agentName(child))
        return { ...entry, state: 'interrupted', endedAt: now }
      }),
    }))
    const state: TeamState = {
      ...saved, busy: false, review: 'none', children, waves,
      // Nothing is in flight after a restart.
      takenOver: [...(saved.takenOver ?? [])], queue: [], messages: (saved.messages ?? []).map(message => ({ ...message, state: 'acted' as const })),
    }
    this.leads.set(state.leadId, state)
    for (const id of children.keys()) this.owners.set(id, state)
    if (state.plan !== undefined) this.planPaths.set(state.leadId, state.plan.path)
    this.latest = state.leadId
    this.emit()
    return { state, interrupted: [...new Set(interrupted)], dropped: (saved.queue ?? []).map(item => `${item.name}${item.task === undefined ? '' : ` ${item.task}`}`) }
  }

  /**
   * The lead moved on from a checkpoint. Work that belongs to no plan task
   * (a scout sent before the plan) is accepted by that. Work on a plan task is
   * accepted only when the board marks the task done; until then it reads as
   * not reviewed, which is what happened.
   */
  private accept(state: TeamState): void {
    for (const wave of state.waves) {
      if (wave.settledAt === undefined) continue
      for (const entry of wave.entries) {
        if (entry.decision !== undefined || entry.state !== 'completed') continue
        // A blocker the lead never answered is not an accepted result.
        if (reportOf(state, entry).status === 'blocked') continue
        if (taskOf(state, entry) === undefined) entry.decision = 'accepted'
        else if (!this.boardDone(state, entry)) entry.passed = true
      }
    }
  }

  /** The board marks this run's task done: that is the lead's acceptance. */
  private boardDone(state: TeamState, entry: TeamEntry): boolean {
    const tasks = taskOf(state, entry)?.split(' ') ?? []
    if (tasks.length === 0 || state.board === undefined) return false
    const done = tasks.every(task => state.board!.some(item => item.status === 'completed' && new RegExp(`\\b${task.replace('.', '\\.')}(?![.\\w])`).test(item.content)))
    if (done) {
      entry.decision = 'accepted'
      delete entry.passed
    }
    return done
  }

  private enter(state: TeamState, childId: string, kind: TeamEntry['kind'], now: number, fresh = false): TeamEntry {
    let wave = openWave(state)
    if (wave === undefined) {
      // Dispatching again is moving on from the last checkpoint.
      this.accept(state)
      state.review = 'none'
      wave = { index: state.waves.length + 1, plan: Math.max(1, state.planRound), startedAt: now, entries: [] }
      state.waves.push(wave)
      try {
        this.onWaveOpen?.(state.leadId, wave.index)
      } catch {
        // A listener's failure is not the wave's.
      }
    }
    const child = state.children.get(childId)
    let entry = fresh ? undefined : [...wave.entries].reverse().find(item => item.childId === childId)
    if (entry === undefined) {
      entry = { childId, kind, state: 'running', startedAt: now, ...(child === undefined ? {} : { brief: child.brief, label: child.label }) }
      wave.entries.push(entry)
    } else if (entry.state !== 'running') {
      // Resumed before its wave's checkpoint: the same row, now a fix.
      entry.kind = kind
      entry.state = 'running'
      entry.endedAt = undefined
      entry.decision = undefined
      delete entry.passed
      delete entry.report
    }
    return entry
  }

  /** A new child joins the open wave. `ended` is set when it stopped before its id came back. */
  dispatch(leadId: string, childId: string, role: string, label: string, task: string, now: number, ended?: string, extra: { name?: string; copy?: TeamCopy; routing?: TeamRouting } = {}): void {
    const state = this.leads.get(leadId)
    if (state === undefined) return
    const scopeRule = parseScope(task)
    state.children.set(childId, {
      id: childId, role, label, brief: parseBrief(task), tasks: 1, corrections: 0, calls: 0, compactions: 0, activeAt: now,
      ...(extra.name === undefined ? {} : { name: extra.name }),
      ...(extra.routing === undefined ? {} : { route: extra.routing.route }),
      ...(scopeRule === undefined ? {} : { scopeRule }), ...(extra.copy === undefined ? {} : { copy: extra.copy }),
    })
    this.owners.set(childId, state)
    const entry = this.enter(state, childId, 'brief', now)
    if (extra.routing !== undefined) entry.routing = { ...extra.routing }
    if (ended !== undefined) this.settle(childId, ended, now)
    else this.emit()
  }

  /**
   * An agent of the team gets its next task: a new run, with its own brief.
   * Call it before the brief is delivered, and `retract` if delivery fails.
   */
  assign(leadId: string, childId: string, label: string, task: string, now: number): boolean {
    const state = this.leads.get(leadId)
    const child = state?.children.get(childId)
    if (state === undefined || child === undefined) return false
    const last = lastEntry(state, childId)
    const brief = parseBrief(task)
    if (last !== undefined) {
      last.report ??= reportOf(state, last)
      // A follow-up on work the lead has not decided on is that decision.
      if (last.decision === undefined && last.state === 'completed' && brief.task !== undefined && isFollowUp(brief.task) && baseTask(brief.task) === baseTask(taskOf(state, last) ?? '')) {
        last.decision = 'followed up'
        delete last.passed
      }
    }
    child.label = label
    child.brief = brief
    child.scopeRule = parseScope(task)
    child.tasks += 1
    child.calls = 0
    child.longTold = false
    child.stallTold = false
    child.activeAt = now
    child.status = undefined
    child.blocker = undefined
    child.note = undefined
    delete child.changed
    delete child.changedWords
    delete child.checks
    delete child.looked
    delete child.acceptance
    const entry = this.enter(state, childId, 'brief', now, true)
    // A reused agent keeps its route and context: its run is evidence of the agent, never of a fresh route.
    entry.routing = {
      route: child.route ?? '', defaultRoute: last?.routing?.defaultRoute, preset: last?.routing?.preset,
      mode: 'reuse',
      reason: 'reused agent keeps its route',
      eligible: false,
      fresh: false,
      routine: false,
    }
    this.emit()
    return true
  }

  /** The brief `assign` announced was not delivered: the agent is back on its last run. */
  retract(childId: string): void {
    const state = this.owners.get(childId)
    const child = state?.children.get(childId)
    const wave = state === undefined ? undefined : state.waves[state.waves.length - 1]
    if (state === undefined || child === undefined || wave === undefined) return
    const index = wave.entries.map(entry => entry.childId === childId && entry.state === 'running').lastIndexOf(true)
    if (index < 0) return
    wave.entries.splice(index, 1)
    if (wave.entries.length === 0 && wave.settledAt === undefined) state.waves.pop()
    const last = lastEntry(state, childId)
    if (last !== undefined) {
      child.label = last.label ?? child.label
      child.brief = last.brief ?? child.brief
      child.status = last.report?.status
      child.blocker = last.report?.blocker
      child.changed = last.report?.changed
      child.changedWords = last.report?.changedWords
      child.checks = last.report?.checks
      child.looked = last.report?.looked
      child.acceptance = last.report?.acceptance
    }
    child.tasks = Math.max(1, child.tasks - 1)
    this.emit()
  }

  /** A settled child runs again (a `send_message` reached it). */
  resume(childId: string, now: number): boolean {
    const state = this.owners.get(childId)
    if (state === undefined) return false
    const child = state.children.get(childId)
    // A new task or a parked one announced itself before the host started the run.
    if (lastEntry(state, childId)?.state === 'running') {
      if (child !== undefined) child.activeAt = now
      return true
    }
    // The run that starts now writes its own report: the last one's CHANGED list is not this wave's.
    if (child !== undefined) {
      child.status = undefined
      child.blocker = undefined
      delete child.changed
      delete child.changedWords
      delete child.checks
      delete child.looked
      delete child.acceptance
      child.calls = 0
      child.longTold = false
      child.stallTold = false
      child.activeAt = now
    }
    const previous = lastEntry(state, childId)?.routing
    const fix = this.enter(state, childId, 'fix', now, previous?.eligible === true)
    if (previous) fix.routing = {
      route: previous.route, preset: previous.preset, workspace: previous.workspace, defaultRoute: previous.defaultRoute,
      mode: previous.mode, eligible: previous.eligible, fresh: false, routine: false, reason: 'correction keeps the existing route',
      actual: previous.actual,
    }
    this.emit()
    return true
  }

  settle(childId: string, stop: string, now: number): TeamState | undefined {
    const state = this.owners.get(childId)
    const entry = state === undefined ? undefined : lastEntry(state, childId)
    if (state === undefined || entry === undefined) return undefined
    entry.state = stop
    entry.endedAt = now
    entry.report = reportOf(state, { ...entry, report: undefined })
    if (entry.routing !== undefined && now >= entry.startedAt) entry.routing.durationMs = now - entry.startedAt
    // The run is over: whatever was on its way to the agent was taken in, or no longer matters.
    for (const message of state.messages) if (message.childId === childId && message.state !== 'acted') message.state = 'acted'
    this.emit()
    return state
  }

  /** An agent was interrupted for another task: its run is parked, not over. */
  pause(childId: string, now: number): boolean {
    const state = this.owners.get(childId)
    const entry = state === undefined ? undefined : lastEntry(state, childId)
    if (state === undefined || entry === undefined || entry.state !== 'running') return false
    if (entry.routing) entry.routing.interrupted = true
    entry.state = 'paused'
    entry.endedAt = now
    entry.report = reportOf(state, { ...entry, report: undefined })
    this.emit()
    return true
  }

  /** The parked run of an agent goes on; returns it so the agent can be told which one. */
  unpause(childId: string, now: number): TeamEntry | undefined {
    const state = this.owners.get(childId)
    const child = state?.children.get(childId)
    const entry = state === undefined ? undefined : pausedEntry(state, childId)
    if (state === undefined || child === undefined || entry === undefined) return undefined
    const last = lastEntry(state, childId)
    if (last !== undefined && last !== entry) last.report ??= reportOf(state, last)
    entry.state = 'running'
    entry.endedAt = undefined
    delete entry.report
    child.label = entry.label ?? child.label
    child.brief = entry.brief ?? child.brief
    child.status = undefined
    child.blocker = undefined
    delete child.changed
    delete child.changedWords
    delete child.checks
    delete child.looked
    delete child.acceptance
    child.stallTold = false
    child.activeAt = now
    this.emit()
    return entry
  }

  /** Close the open wave once nothing in it runs or waits; returns its roster for the notice. */
  checkpoint(leadId: string, now: number): CheckpointRow[] | undefined {
    const state = this.leads.get(leadId)
    const wave = state === undefined ? undefined : openWave(state)
    if (state === undefined || wave === undefined || wave.entries.length === 0) return undefined
    if (waveBusy(state, wave)) return undefined
    wave.settledAt = now
    state.checkpoints += 1
    state.review = state.busy ? 'seen' : 'queued'
    this.emit()
    return wave.entries.map(entry => {
      const child = state.children.get(entry.childId)!
      const report = reportOf(state, entry)
      const task = taskOf(state, entry)
      const brief = entry.brief ?? child.brief
      return {
        role: child.role, label: entry.label ?? child.label, state: entry.state, id: entry.childId, wave: wave.index,
        ...(child.name === undefined ? {} : { name: child.name }), ...(task === undefined ? {} : { task }),
        ...(child.scopeRule === undefined ? {} : { scope: child.scopeRule }),
        ...(report.changed === undefined ? {} : { changed: report.changed }), ...(report.changedWords === undefined ? {} : { words: report.changedWords }),
        ...(report.status === undefined ? {} : { status: report.status }), ...(report.checks === undefined ? {} : { checks: report.checks }),
        ...(report.looked === true ? { looked: true } : {}),
        ...(brief?.criteria === undefined ? {} : { criteria: brief.criteria }), ...(report.acceptance === undefined ? {} : { acceptance: report.acceptance }),
      }
    })
  }

  /** The plan file as it stands: a draft, under the user's review, or approved. */
  setPlan(leadId: string, plan: TeamPlan | undefined): void {
    const state = this.leads.get(leadId)
    if (state === undefined) return
    const old = state.plan
    if (old?.path === plan?.path && old?.title === plan?.title && old?.state === plan?.state && old?.tasks.join() === plan?.tasks.join()
      && JSON.stringify(old?.rows) === JSON.stringify(plan?.rows)) return
    // Leads write each new plan to a new dated file; an edit to the same file is the same plan.
    if (plan !== undefined && plan.path !== this.planPaths.get(leadId)) {
      this.planPaths.set(leadId, plan.path)
      state.planRound += 1
    }
    state.plan = plan
    this.emit()
  }

  board(leadId: string, raw: unknown): void {
    const state = this.leads.get(leadId)
    const todos = parseTodos(raw)
    if (state === undefined || todos === undefined) return
    state.board = todos
    // A row marked done is the lead accepting the work on that task.
    for (const wave of state.waves) {
      if (wave.settledAt === undefined) continue
      for (const entry of wave.entries) {
        // A follow-up was a step on the way: the row marked done is the lead's last word on the task.
        if ((entry.decision === undefined || entry.decision === 'followed up') && entry.state === 'completed' && reportOf(state, entry).status !== 'blocked') this.boardDone(state, entry)
      }
    }
    this.emit()
  }

  contract(leadId: string, path: string): void {
    const state = this.leads.get(leadId)
    if (state === undefined || state.contract === path) return
    state.contract = path
    this.emit()
  }

  setBusy(leadId: string, busy: boolean): void {
    const state = this.leads.get(leadId)
    if (state === undefined || state.busy === busy) return
    state.busy = busy
    if (busy) state.turnAt = Date.now()
    if (busy && state.review === 'queued') state.review = 'seen'
    else if (!busy && state.review === 'seen') {
      // The turn that had the checkpoint is over: what it left alone was not decided.
      this.accept(state)
      state.review = 'none'
    }
    this.emit()
  }

  /** The lead wrote to a child: a correction when its work had settled, an answer while it runs. */
  message(leadId: string, childId: string, text: string): 'fix' | 'answer' | undefined {
    const state = this.leads.get(leadId)
    const child = state?.children.get(childId)
    const entry = state === undefined ? undefined : lastEntry(state, childId)
    if (state === undefined || child === undefined || entry === undefined) return undefined
    const line = field(GAP, text) ?? firstLine(text.replace(/^\s*\[[^\]\n]*\]\s*/, '')) ?? ''
    if (entry.state === 'running') {
      child.note = { kind: 'answer', text: line }
      this.emit()
      return 'answer'
    }
    child.note = { kind: 'fix', text: line }
    child.corrections += 1
    state.corrections += 1
    entry.decision = 'corrected'
    delete entry.passed
    // The old report described the work that is now being redone.
    entry.report ??= reportOf(state, entry)
    child.status = undefined
    child.blocker = undefined
    this.emit()
    return 'fix'
  }

  /** A message the lead's tool call announced never reached its agent: take the record back. */
  revoke(leadId: string, childId: string, messageId: string | undefined, kind: 'fix' | 'answer'): void {
    const state = this.leads.get(leadId)
    const child = state?.children.get(childId)
    if (state === undefined || child === undefined) return
    const index = messageId === undefined ? -1 : state.messages.findIndex(message => message.id === messageId)
    if (index >= 0) state.messages.splice(index, 1)
    child.note = undefined
    if (kind === 'fix') {
      child.corrections = Math.max(0, child.corrections - 1)
      state.corrections = Math.max(0, state.corrections - 1)
      const entry = lastEntry(state, childId)
      if (entry?.decision === 'corrected') entry.decision = undefined
    }
    this.emit()
  }

  /** The result a child sent back. */
  report(childId: string, text: string): void {
    const child = this.owners.get(childId)?.children.get(childId)
    if (child === undefined) return
    const { status, blocker } = parseReport(text)
    const changed = parseChanged(text) ?? typedChanged(text)
    if (changed !== undefined) {
      child.changed = changed
      child.changedWords = parseChanged(text) === undefined ? changed : changedWords(text)
    }
    if (CHECKS.test(text)) child.checks = true
    const state = this.owners.get(childId)!
    const routing = lastEntry(state, childId)?.routing
    if (routing?.eligible) {
      const checks = text.split('\n').filter(line => CHECKS.test(line)).join(' ')
      if (status || checks) {
        const negative = NOT_DONE.test(text) || /\b(?:not reviewed|not passed|pending|unknown|incomplete|not tested)\b/i.test(checks)
        const failed = /\b(?:fail(?:ed|ure)?|exit(?: code)?[:= ]+[1-9]\d*)\b/i.test(checks)
        routing.reportedPass = status === 'done' && !blocker && !negative && !failed && /\b(?:pass(?:ed)?|exit(?: code)?[:= ]+0)\b/i.test(checks)
        if (!negative && failed) routing.checkFailed = true
      }
      if (child.scopeRule && changed?.some(path => !inScope(path, child.scopeRule!))) routing.scopeFailed = true
    }
    if (lookedAtPage(text)) child.looked = true
    // Only a tester's verdicts count: a worker's `A1: pass` is the builder's own word.
    const verdicts = child.role === 'tester' ? parseAcceptance(text) : []
    if (verdicts.length > 0) child.acceptance = [...(child.acceptance ?? []).filter(old => !verdicts.some(line => line.id === old.id)), ...verdicts]
    if (status === undefined && blocker === undefined) return
    child.status = status ?? child.status
    child.blocker = blocker
    this.emit()
  }

  /** The agent's session showed life: a request, a tool call, a message. Silent: the panel has its own clock. */
  activity(childId: string, now: number, usage: { context?: number; contextWindow?: number; toolCall?: boolean; inputTokens?: number; outputTokens?: number; cacheReadTokens?: number } = {}): TeamChild | undefined {
    const state = this.owners.get(childId)
    const child = state?.children.get(childId)
    if (child === undefined) return undefined
    child.activeAt = now
    if (usage.context !== undefined) child.context = usage.context
    if (usage.contextWindow !== undefined) child.contextWindow = usage.contextWindow
    if (usage.toolCall === true) child.calls += 1
    // Token usage belongs to the run on the ledger, so a later route comparison reads the same run.
    const hasTokens = usage.inputTokens !== undefined || usage.outputTokens !== undefined || usage.cacheReadTokens !== undefined
    if (hasTokens && state !== undefined) {
      const entry = lastEntry(state, childId)
      if (entry !== undefined && entry.routing !== undefined) {
        entry.routing.usage ??= {}
        const into = entry.routing.usage
        if (usage.inputTokens !== undefined) into.inputTokens = (into.inputTokens ?? 0) + usage.inputTokens
        if (usage.outputTokens !== undefined) into.outputTokens = (into.outputTokens ?? 0) + usage.outputTokens
        if (usage.cacheReadTokens !== undefined) into.cacheReadTokens = (into.cacheReadTokens ?? 0) + usage.cacheReadTokens
      }
    }
    return child
  }

  /** Its history was compacted before a new task: the next request says how full it is now. */
  compacted(childId: string): void {
    const child = this.owners.get(childId)?.children.get(childId)
    if (child === undefined) return
    child.compactions += 1
    child.context = undefined
    this.emit()
  }

  /** A merge or a refresh changed what the ledger says of an agent's copy. */
  copied(childId: string): void {
    if (this.owners.get(childId)?.children.get(childId)?.copy !== undefined) this.emit()
  }

  /** Work that has to wait joins the queue: by priority, then in the order it came. */
  enqueue(leadId: string, item: Omit<TeamQueued, 'id'>): TeamQueued | undefined {
    const state = this.leads.get(leadId)
    if (state === undefined) return undefined
    const queued: TeamQueued = { ...item, id: `q${++this.serial}` }
    const at = state.queue.findIndex(other => ORDER[other.priority] > ORDER[queued.priority])
    if (at < 0) state.queue.push(queued)
    else state.queue.splice(at, 0, queued)
    this.emit()
    return queued
  }

  dequeue(leadId: string, id: string): TeamQueued | undefined {
    const state = this.leads.get(leadId)
    const index = state?.queue.findIndex(item => item.id === id) ?? -1
    if (state === undefined || index < 0) return undefined
    const [item] = state.queue.splice(index, 1)
    this.emit()
    return item
  }

  /** A message the harness handed to an agent's inbox. */
  sent(leadId: string, message: Omit<TeamMessage, 'state'>): void {
    const state = this.leads.get(leadId)
    if (state === undefined) return
    state.messages.push({ ...message, state: 'accepted' })
    if (state.messages.length > MESSAGE_CAP) state.messages.splice(0, state.messages.length - MESSAGE_CAP)
    this.emit()
  }

  /** A message announced before it was handed over did not get through: it never existed. */
  unsent(leadId: string, messageId: string): void {
    const state = this.leads.get(leadId)
    const index = state?.messages.findIndex(message => message.id === messageId) ?? -1
    if (state === undefined || index < 0) return
    state.messages.splice(index, 1)
    this.emit()
  }

  /** The agent's inbox went into a step: what was accepted is delivered. */
  delivered(childId: string, now: number): void {
    const state = this.owners.get(childId)
    let changed = false
    for (const message of state?.messages ?? []) {
      if (message.childId !== childId || message.state !== 'accepted') continue
      message.state = 'delivered'
      message.deliveredAt = now
      changed = true
    }
    if (changed) this.emit()
  }

  /** The agent did something after its messages were delivered. */
  acted(childId: string): void {
    const state = this.owners.get(childId)
    let changed = false
    for (const message of state?.messages ?? []) {
      if (message.childId !== childId || message.state !== 'delivered') continue
      message.state = 'acted'
      changed = true
    }
    if (changed) this.emit()
  }

  /** The advisor read the lead's plan at the plan gate. */
  advised(leadId: string, now: number): void {
    const state = this.leads.get(leadId)
    if (state !== undefined) state.advisedAt = now
  }

  /** Mark something told once (a stall, a long run) so it is not told again. */
  told(childId: string, what: 'stall' | 'long'): void {
    const child = this.owners.get(childId)?.children.get(childId)
    if (child === undefined) return
    if (what === 'stall') child.stallTold = true
    else child.longTold = true
    this.emit()
  }

  /** The lead declared a takeover; a child whose Scope names one of the files is marked. */
  takeover(leadId: string, files: readonly string[]): void {
    const state = this.leads.get(leadId)
    if (state === undefined) return
    state.takeovers += 1
    for (const file of files) if (!state.takenOver.includes(file)) state.takenOver.push(file)
    for (const child of state.children.values()) {
      const scope = child.brief.scope
      if (scope === undefined || !files.some(file => scope.includes(file))) continue
      const entry = lastEntry(state, child.id)
      if (entry !== undefined && entry.state !== 'running') {
        entry.decision = 'taken over'
        delete entry.passed
      }
    }
    this.emit()
  }
}

export interface TeamLimits {
  /** A running agent silent for this long has stalled. */
  readonly stallMs: number
  /** An accepted message not delivered after this long is a problem. */
  readonly deliverMs: number
  /** A scout, reviewer or tester run past this many tool calls is shown, and the lead hears of it once; 0 or absent turns that off. */
  readonly longCalls?: number
}

export interface TeamProblem {
  readonly kind: 'stalled' | 'undelivered' | 'long' | 'conflict'
  readonly childId: string
  readonly text: string
}

/** What stands in the team's way right now, for the panel and the board. Pure. */
export function teamProblems(state: TeamState, now: number, limits: TeamLimits): TeamProblem[] {
  const problems: TeamProblem[] = []
  const minutes = (ms: number): string => `${Math.max(1, Math.round(ms / 60_000))} min`
  for (const entry of runningEntries(state)) {
    const child = state.children.get(entry.childId)
    if (child === undefined) continue
    const quiet = now - (child.activeAt ?? entry.startedAt)
    const task = taskOf(state, entry)
    if (limits.stallMs > 0 && quiet >= limits.stallMs) problems.push({ kind: 'stalled', childId: child.id, text: `${agentName(child)} has shown no activity for ${minutes(quiet)}${task === undefined ? '' : ` on ${task}`}` })
    // A worker is left to work until its task is done; the other roles run on routes that are slower and paid by the step.
    const long = limits.longCalls ?? 0
    if (long > 0 && child.role !== 'worker' && child.calls > long) problems.push({ kind: 'long', childId: child.id, text: `${agentName(child)} has made ${child.calls} tool calls${task === undefined ? '' : ` on ${task}`} and is still working` })
  }
  for (const child of state.children.values()) {
    const open = child.copy?.conflicts ?? []
    if (open.length > 0) problems.push({ kind: 'conflict', childId: child.id, text: `${agentName(child)} has ${open.length} ${open.length === 1 ? 'file' : 'files'} not merged into the project (${open.slice(0, 3).join(', ')}${open.length > 3 ? ', …' : ''})` })
  }
  for (const message of state.messages) {
    if (message.state !== 'accepted' || limits.deliverMs <= 0 || now - message.at < limits.deliverMs) continue
    const child = state.children.get(message.childId)
    problems.push({ kind: 'undelivered', childId: message.childId, text: `a ${message.kind} message to ${child === undefined ? message.childId : agentName(child)}${message.task === undefined ? '' : ` (${message.task})`} was accepted ${minutes(now - message.at)} ago and has not been delivered` })
  }
  return problems
}

/** Shared by the mode (writer) and the Team panel (reader); both live in this bundle. */
export const team = new TeamStore()
