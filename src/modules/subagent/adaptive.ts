/**
 * Adaptive routing for orchestrator workers: pure selection from observed evidence.
 *
 * A route may replace a role's configured default only for fresh `routine`
 * worker tasks, only when it is on the configured allowlist, and only after
 * it has proved itself on the same kind of work: at least 20 evaluated fresh
 * routine runs, at least 90% of recent runs evaluated, a first-pass rate of
 * at least 95% that is no worse than the default's, and no quality or
 * availability failure in its last five runs. Evidence only compares inside
 * one workspace and one preset, and only when the runtime verified the tuple
 * it started; after an observed failure the route needs five clean deliberate
 * pin runs before it may be chosen again. Quality is the gate; only then do
 * latency (p75) and, when genuinely measured, cost (p75) choose.
 *
 * Subscription/free/partial usage is `unknown`, never zero dollars. Nothing
 * here calls a provider, probes a catalog or spawns anything: the caller
 * passes the samples the team ledger already holds.
 */
import { parseRoute } from '../../core/llm.js'
import { adaptiveRouteList, type ReasoningEffort } from '../../core/settings.js'

export type AdaptiveMode = 'off' | 'observe' | 'auto'

export interface RouteTuple {
  readonly provider: string
  readonly model: string
  readonly effort: ReasoningEffort
  /** `provider/model:effort` */
  readonly route: string
}

/** One finished run as evidence, stripped of briefs, prompts and file names. */
export interface RoutingSample {
  /** `provider/model:effort` actually started. */
  readonly route: string
  readonly role: string
  readonly preset?: string
  /** Hash of the workspace the task ran in; evidence never crosses workspaces. */
  readonly workspace?: string
  readonly fresh: boolean
  readonly routine: boolean
  readonly startedAt: number
  readonly durationMs?: number
  /** The outcome is known (accepted first-pass, a quality failure, or an availability failure). */
  readonly evaluated: boolean
  readonly firstPass?: boolean
  readonly qualityFail?: boolean
  readonly availabilityFail?: boolean
  /** A correction was accepted after this run: its duration is work time, but it is never a first pass. */
  readonly accepted?: boolean
  /** Only a provider-reported figure with a known unit; undefined means unknown, never free. */
  readonly costUsd?: number
  readonly costPartial?: boolean
  /** Where `costUsd` came from; only provider-reported USD is a comparable basis. */
  readonly costBasis?: 'provider-usd'
  /** The runtime confirmed the start honored `route`; an inherited route is not evidence. */
  readonly verified?: boolean
  /** A deliberate operator pin run: the only evidence that can clear a failure. */
  readonly pinned?: boolean
  /** An explicit launch that failed before any verdict: bad evidence, never a positive. */
  readonly attemptedFailure?: boolean
}

export interface RouteStats {
  readonly route: string
  readonly total: number
  readonly evaluated: number
  readonly evaluatedShare: number
  readonly firstPassRate?: number
  readonly p75DurationMs?: number
  readonly durations: number
  readonly p75CostUsd?: number
  readonly costs: number
  readonly costCoverage: number
  readonly recentBad: boolean
  /** A failure is in the window and the last five runs are not five clean pinned passes. */
  readonly needsCleanPins: boolean
}

export interface RouteChoice {
  /** The tuple to start, when the default itself is one; undefined keeps the role's normal resolution. */
  readonly chosen?: RouteTuple
  readonly defaultRoute?: string
  readonly reason: string
  /** In `observe`, the route `auto` would have picked, if any. */
  readonly hypothetical?: string
  readonly picked?: RouteTuple
  readonly stats: readonly RouteStats[]
}

export const ADAPTIVE_WINDOW_MS = 30 * 24 * 60 * 60 * 1_000
export const ADAPTIVE_MAX_SAMPLES = 30
export const ADAPTIVE_MIN_EVIDENCE = 20
export const ADAPTIVE_MIN_COMPARABLE = 15
export const ADAPTIVE_MIN_EVALUATED_SHARE = 0.9
export const ADAPTIVE_MIN_FIRST_PASS = 0.95
export const ADAPTIVE_RECENT_CLEAN = 5
export const ADAPTIVE_IMPROVEMENT = 0.1

/** A full `provider/model:effort` tuple; aliases, wildcards and implicit efforts are not tuples. */
export function parseTuple(entry: string): RouteTuple | undefined {
  if (!adaptiveRouteList([entry]).length) return undefined
  const parsed = parseRoute(entry.trim())
  if (parsed === undefined || parsed.reasoningEffort === undefined) return undefined
  return { provider: parsed.provider, model: parsed.model, effort: parsed.reasoningEffort, route: `${parsed.provider}/${parsed.model}:${parsed.reasoningEffort}` }
}

/** Nearest-rank p75 of a non-empty list. */
export function p75(values: readonly number[]): number | undefined {
  if (values.length === 0) return undefined
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.75) - 1)]
}

/** How far a sample reaches: `chooseRoute` scopes, `routeStats` trusts a pre-scoped caller. */
interface Scope {
  readonly workspace?: string
  readonly preset?: string
}

/** Availability, quality or an explicit failed launch: negative evidence. */
const isBad = (row: RoutingSample): boolean => row.qualityFail === true || row.availabilityFail === true || row.attemptedFailure === true

/**
 * Only a verified run says anything positive about a route. An explicit failed
 * launch is bad evidence, never a pass, but it is scoped like any other run:
 * a failure in another workspace or preset says nothing about this one.
 */
const usable = (row: RoutingSample, scope: Scope): boolean =>
  (row.verified === true || row.attemptedFailure === true) &&
  (scope.workspace === undefined || row.workspace === scope.workspace) &&
  (scope.preset === undefined || row.preset === scope.preset)

const collect = (samples: readonly RoutingSample[], route: string, role: string, now: number, scope: Scope): RoutingSample[] =>
  samples
    .filter(sample => sample.route === route && sample.role === role && sample.fresh && sample.routine && sample.startedAt <= now && now - sample.startedAt <= ADAPTIVE_WINDOW_MS && usable(sample, scope))
    .sort((a, b) => b.startedAt - a.startedAt)
    .slice(0, ADAPTIVE_MAX_SAMPLES)

/** A measurement worth comparing: a finite positive duration or cost, never zero. */
const positive = (value: number | undefined): value is number => value !== undefined && Number.isFinite(value) && value > 0

/** Five clean deliberate pin runs after the newest failure are what clear it. */
const recoveredAfter = (rows: readonly RoutingSample[]): boolean => {
  const failureIndex = rows.findIndex(isBad)
  if (failureIndex === -1) return true
  const newer = rows.slice(0, failureIndex)
  return newer.filter(row => row.pinned === true && row.evaluated && row.firstPass === true && !isBad(row)).length >= ADAPTIVE_RECENT_CLEAN
}

const statsOf = (rows: readonly RoutingSample[], route: string): RouteStats => {
  const evaluatedRows = rows.filter(row => row.evaluated === true || row.attemptedFailure === true)
  const passed = evaluatedRows.filter(row => row.firstPass === true && !isBad(row)).length
  // A duration is time-to-acceptance: a first pass, or an accepted correction even after a failure.
  const durations = evaluatedRows.flatMap(row => row.verified === true && row.evaluated === true && ((!isBad(row) && row.firstPass === true) || row.accepted === true) && positive(row.durationMs) ? [row.durationMs] : [])
  const costs = evaluatedRows.flatMap(row => !isBad(row) && row.costPartial !== true && row.costBasis === 'provider-usd' && positive(row.costUsd) ? [row.costUsd] : [])
  const recent = rows.slice(0, ADAPTIVE_RECENT_CLEAN)
  return {
    route,
    total: rows.length,
    evaluated: evaluatedRows.length,
    evaluatedShare: rows.length === 0 ? 0 : evaluatedRows.length / rows.length,
    ...(evaluatedRows.length === 0 ? {} : { firstPassRate: passed / evaluatedRows.length }),
    ...(durations.length === 0 ? {} : { p75DurationMs: p75(durations) }),
    durations: durations.length,
    ...(costs.length === 0 ? {} : { p75CostUsd: p75(costs) }),
    costs: costs.length,
    // Coverage is against every run in the window, so an unevaluated run also hides cost.
    costCoverage: rows.length === 0 ? 0 : costs.length / rows.length,
    recentBad: recent.some(isBad),
    // Fail closed: five clean deliberate pin runs newer than the failure clear it
    // for good, so later successful auto runs never relock the route.
    needsCleanPins: !recoveredAfter(rows),
  }
}

/** Stats for one route from evidence the caller already scoped to its workspace and preset. */
export function routeStats(samples: readonly RoutingSample[], route: string, role: string, now: number): RouteStats {
  return statsOf(collect(samples, route, role, now, {}), route)
}

const brief = (stats: RouteStats): string =>
  `${stats.route}: ${stats.evaluated} evaluated/${stats.total}, first-pass ${stats.firstPassRate === undefined ? 'unknown' : `${Math.round(stats.firstPassRate * 100)}%`}`

export interface ChooseOptions {
  readonly mode: AdaptiveMode
  readonly allow: readonly string[]
  readonly defaultRoute?: string
  readonly samples: readonly RoutingSample[]
  readonly role: string
  readonly eligible: boolean
  /** Hash of the workspace the task runs in; evidence from another workspace never applies. */
  readonly workspace?: string
  /** The role's preset; a route proved under another preset did different work. */
  readonly preset?: string
  readonly now?: number
}

interface Candidate {
  readonly tuple: RouteTuple
  readonly stats: RouteStats
}

/** Integer cross-multiply: `value` is at least 10% below `baseline`. */
const atLeastTenBelow = (value: number, baseline: number): boolean => value * 10 <= baseline * 9

/** Integer cross-multiply: `value` is strictly less than 10% above `baseline`. */
const withinTen = (value: number, baseline: number): boolean => value * 10 < baseline * 11

/**
 * Tie-break of the plan: the fastest route wins; only among routes within 10%
 * of the fastest, and only when every one of them has comparable cost
 * evidence, does the cheapest win. Otherwise duration order, then allowlist
 * order (the duration sort is stable).
 */
const rankFaster = (candidates: readonly Candidate[]): Candidate => {
  const byDuration = [...candidates].sort((a, b) => a.stats.p75DurationMs! - b.stats.p75DurationMs!)
  const best = byDuration[0]!
  const near = byDuration.filter(entry => withinTen(entry.stats.p75DurationMs!, best.stats.p75DurationMs!))
  const costComparable = near.length > 1 && near.every(entry =>
    entry.stats.p75CostUsd !== undefined && entry.stats.costCoverage >= ADAPTIVE_MIN_EVALUATED_SHARE && entry.stats.costs >= ADAPTIVE_MIN_COMPARABLE)
  if (!costComparable) return best
  return [...near].sort((a, b) => a.stats.p75CostUsd! - b.stats.p75CostUsd!)[0]!
}

/**
 * Choose the route for one fresh worker task. Never throws: every path that
 * lacks proof ends at the role's default with the reason named.
 */
export function chooseRoute(options: ChooseOptions): RouteChoice {
  const now = options.now ?? Date.now()
  const fallback = (reason: string, stats: readonly RouteStats[] = [], hypothetical?: string, picked?: RouteTuple): RouteChoice => ({
    ...(options.defaultRoute === undefined ? {} : { defaultRoute: options.defaultRoute }),
    reason,
    ...(hypothetical === undefined ? {} : { hypothetical }),
    ...(picked === undefined ? {} : { picked }),
    stats,
  })
  if (!options.eligible) return fallback('not a fresh routine worker task')
  if (options.mode === 'off') return fallback('adaptive routing is off')
  if (options.role.trim() !== 'worker') return fallback('adaptive routing only applies to fresh worker tasks')
  const workspace = options.workspace?.trim() ?? ''
  if (workspace === '') return fallback('adaptive routing needs the workspace, so evidence never crosses workspaces')
  const preset = options.preset?.trim() ?? ''
  if (preset === '') return fallback('adaptive routing needs the role preset, so evidence never crosses presets')
  const fallbackTuple = options.defaultRoute === undefined ? undefined : parseTuple(options.defaultRoute)
  if (fallbackTuple === undefined) return fallback('default route is not a full provider/model:effort tuple')
  const allowed: RouteTuple[] = []
  for (const entry of options.allow) {
    const tuple = parseTuple(entry)
    if (tuple !== undefined && tuple.route !== fallbackTuple.route && !allowed.some(other => other.route === tuple.route)) allowed.push(tuple)
  }
  if (allowed.length === 0) return fallback('no allowable alternative route is configured')

  const scope: Scope = { workspace, preset }
  const byRoute = (tuple: RouteTuple): RouteStats => statsOf(collect(options.samples, tuple.route, options.role, now, scope), tuple.route)
  const defaultStats = byRoute(fallbackTuple)
  const stats = [defaultStats, ...allowed.map(byRoute)]

  const disqualified = (candidate: RouteStats): string | undefined => {
    if (candidate.evaluated < ADAPTIVE_MIN_EVIDENCE) return `${candidate.route} has ${candidate.evaluated} evaluated runs (< ${ADAPTIVE_MIN_EVIDENCE}) on verified same-workspace, same-preset samples`
    if (candidate.evaluatedShare < ADAPTIVE_MIN_EVALUATED_SHARE) return `${candidate.route} is only ${Math.round(candidate.evaluatedShare * 100)}% evaluated`
    if (candidate.recentBad) return `${candidate.route} failed (quality or availability) in its last ${ADAPTIVE_RECENT_CLEAN} runs`
    if (candidate.needsCleanPins) return `${candidate.route} needs ${ADAPTIVE_RECENT_CLEAN} clean pinned runs after an observed failure`
    if (candidate.firstPassRate === undefined || candidate.firstPassRate < ADAPTIVE_MIN_FIRST_PASS) return `${candidate.route} first-pass rate is below ${Math.round(ADAPTIVE_MIN_FIRST_PASS * 100)}%`
    return undefined
  }

  if (defaultStats.evaluated < ADAPTIVE_MIN_EVIDENCE || defaultStats.firstPassRate === undefined) {
    return fallback(`default ${fallbackTuple.route} has no proven baseline yet (${defaultStats.evaluated} evaluated)`, stats)
  }
  if (defaultStats.evaluatedShare < ADAPTIVE_MIN_EVALUATED_SHARE) {
    return fallback(`default ${fallbackTuple.route} has no proven baseline yet (only ${Math.round(defaultStats.evaluatedShare * 100)}% of its runs evaluated)`, stats)
  }
  const qualified = allowed
    .map(tuple => ({ tuple, stats: byRoute(tuple) }))
    .filter(entry => disqualified(entry.stats) === undefined && entry.stats.firstPassRate !== undefined && entry.stats.firstPassRate >= defaultStats.firstPassRate!)
  if (qualified.length === 0) {
    const why = allowed.map(tuple => disqualified(byRoute(tuple)) ?? `${tuple.route} first-pass is below the default's`).join('; ')
    return fallback(`no allowlisted route is proven yet: ${why}`, stats)
  }

  const defaultDuration = defaultStats.p75DurationMs
  const comparable = qualified.filter(entry => defaultDuration !== undefined && entry.stats.p75DurationMs !== undefined && entry.stats.durations >= ADAPTIVE_MIN_COMPARABLE && defaultStats.durations >= ADAPTIVE_MIN_COMPARABLE)
  const winners = comparable.filter(({ stats: candidate }) => {
    if (atLeastTenBelow(candidate.p75DurationMs!, defaultDuration!)) return true
    return withinTen(candidate.p75DurationMs!, defaultDuration!) &&
      candidate.costCoverage >= ADAPTIVE_MIN_EVALUATED_SHARE && defaultStats.costCoverage >= ADAPTIVE_MIN_EVALUATED_SHARE &&
      candidate.costs >= ADAPTIVE_MIN_COMPARABLE && defaultStats.costs >= ADAPTIVE_MIN_COMPARABLE &&
      candidate.p75CostUsd !== undefined && defaultStats.p75CostUsd !== undefined && atLeastTenBelow(candidate.p75CostUsd, defaultStats.p75CostUsd)
  })
  if (winners.length > 0) {
    const pick = rankFaster(winners)
    const reason = atLeastTenBelow(pick.stats.p75DurationMs!, defaultDuration!)
      ? `faster at equal-or-better quality: p75 ${pick.stats.p75DurationMs}ms vs default ${defaultDuration}ms (${brief(pick.stats)})`
      : `cheaper within ${Math.round(ADAPTIVE_IMPROVEMENT * 100)}% latency: p75 $${pick.stats.p75CostUsd!.toFixed(4)} vs default $${defaultStats.p75CostUsd!.toFixed(4)} (${brief(pick.stats)})`
    if (options.mode === 'observe') return fallback(`observe: would switch — ${reason}`, stats, pick.tuple.route, pick.tuple)
    return { chosen: pick.tuple, picked: pick.tuple, defaultRoute: fallbackTuple.route, reason, stats }
  }

  return fallback(`no proven route is at least ${Math.round(ADAPTIVE_IMPROVEMENT * 100)}% faster, or cheaper at comparable latency, than the default`, stats)
}

/** One-line-per-route evidence summary for `/orchestrator status` and `team_board`. */
export function adaptiveSummary(samples: readonly RoutingSample[], role: string, now = Date.now()): string | undefined {
  const routes = [...new Set(samples.filter(sample => sample.role === role && sample.fresh && sample.routine && usable(sample, {})).map(sample => sample.route))].sort()
  if (routes.length === 0) return undefined
  return routes.map(route => {
    const stats = routeStats(samples, route, role, now)
    const seconds = stats.p75DurationMs === undefined ? 'duration unknown' : `p75 ${Math.round(stats.p75DurationMs / 1000)}s`
    const cost = stats.p75CostUsd === undefined ? 'cost unknown' : `p75 $${stats.p75CostUsd.toFixed(4)} (${Math.round(stats.costCoverage * 100)}% coverage)`
    return `${route}: ${brief(stats)} · ${seconds} · ${cost}${stats.recentBad ? ' · recent failure' : ''}`
  }).join('\n')
}
