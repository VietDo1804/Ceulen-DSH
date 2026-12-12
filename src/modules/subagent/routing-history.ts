import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ceulenHome } from '../../core/paths.js'
import { ADAPTIVE_WINDOW_MS, parseTuple, type RoutingSample } from './adaptive.js'

const hash = (value: string): string => createHash('sha256').update(value).digest('hex')
const MAX_RUNS = 200
const MAX_SESSIONS = 30
export interface RunSample extends RoutingSample {
  readonly run: string
  readonly queueMs?: number
  readonly activeMs?: number
  readonly inputTokens?: number
  readonly outputTokens?: number
  readonly cacheReadTokens?: number
  readonly partial?: boolean
  readonly failure?: string
}
export const runKey = (lead: string, child: string, at: number): string => hash(JSON.stringify([lead, child, at]))

// Whitelist the wire format in both directions. In particular, never serialize a
// board entry, report, task text, or a raw session/workspace identifier here.
function metadata(row: RunSample, workspace: string, now: number): RunSample | undefined {
  if (!row || row.workspace !== workspace || typeof row.run !== 'string' || !/^[a-f0-9]{64}$/.test(row.run) ||
    typeof row.route !== 'string' || !/^[\w.-]+\/[\w./-]+:\w+$/.test(row.route) || parseTuple(row.route)?.route !== row.route ||
    typeof row.preset !== 'string' || !/^[\w.-]+$/.test(row.preset) || row.role !== 'worker' || row.fresh !== true || row.routine !== true ||
    !Number.isSafeInteger(row.startedAt) || row.startedAt > now || now - row.startedAt > ADAPTIVE_WINDOW_MS ||
    typeof row.evaluated !== 'boolean' || (row.verified !== true && row.attemptedFailure !== true)) return undefined
  const failed = row.qualityFail === true || row.availabilityFail === true
  if (row.evaluated !== (failed || row.firstPass === true) || (failed && row.firstPass === true) || (row.attemptedFailure === true && !failed)) return undefined
  const numeric = (n?: number): number | undefined => n !== undefined && Number.isSafeInteger(n) && n >= 0 ? n : undefined
  return {
    run: row.run, workspace, route: row.route, role: 'worker', fresh: true, routine: true, preset: row.preset,
    startedAt: row.startedAt, verified: row.verified === true, pinned: row.pinned === true, evaluated: row.evaluated,
    accepted: row.accepted === true, firstPass: row.firstPass === true, qualityFail: row.qualityFail === true,
    availabilityFail: row.availabilityFail === true, attemptedFailure: row.attemptedFailure === true,
    failure: ['timeout', 'rate-limit', 'transport', 'error', 'activation', 'mismatch'].includes(row.failure ?? '') ? row.failure : undefined,
    durationMs: numeric(row.durationMs), queueMs: numeric(row.queueMs), activeMs: numeric(row.activeMs),
    inputTokens: numeric(row.inputTokens), outputTokens: numeric(row.outputTokens), cacheReadTokens: numeric(row.cacheReadTokens), partial: row.partial === true,
    // No source of comparable USD is specified by DSH rc.5. Never import arbitrary cost fields.
  }
}

/** One read per lead, including its own previous snapshot; live decisions replace saved runs by key. */
export class RoutingHistory {
  readonly workspace: string
  private readonly dir: string
  private readonly file: string
  private readonly prior = new Map<string, RunSample>()
  private readonly own = new Map<string, RunSample>()
  unavailable = false

  constructor(cwd: string, lead: string, now = Date.now()) {
    this.workspace = hash(realpathSync(cwd))
    this.dir = join(ceulenHome(), 'routing', this.workspace)
    this.file = `${hash(lead)}.json`
    try {
      const files = readdirSync(this.dir, { withFileTypes: true }).filter(f => f.isFile() && /^[a-f0-9]{64}\.json$/.test(f.name))
        .map(f => ({ name: f.name, ...statSync(join(this.dir, f.name)) })).sort((a, b) => b.mtimeMs - a.mtimeMs)
      for (const file of files.slice(0, MAX_SESSIONS)) {
        if (file.size > 512_000) continue
        try {
          const data = JSON.parse(readFileSync(join(this.dir, file.name), 'utf8'))
          if (data?.version !== 1 || data.workspace !== this.workspace || !Array.isArray(data.runs) || data.runs.length > MAX_RUNS) continue
          for (const raw of data.runs) {
            const row = metadata(raw, this.workspace, now)
            if (row) (file.name === this.file ? this.own : this.prior).set(row.run, row)
          }
        } catch (error) {
          if (!(error instanceof SyntaxError)) this.unavailable = true
        }
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') this.unavailable = true
    }
  }

  samples(live: readonly RunSample[]): RunSample[] {
    if (this.unavailable) return []
    const all = new Map([...this.prior, ...this.own])
    for (const row of live) all.set(row.run, row)
    return [...all.values()]
  }

  save(live: readonly RunSample[], now = Date.now()): void {
    if (this.unavailable || !live.length) return
    try {
      for (const row of live) this.own.set(row.run, row)
      const runs = [...this.own.values()].map(row => metadata(row, this.workspace, now)).filter((row): row is RunSample => row !== undefined)
        .sort((a, b) => b.startedAt - a.startedAt).slice(0, MAX_RUNS)
      this.own.clear()
      for (const row of runs) this.own.set(row.run, row)
      mkdirSync(this.dir, { recursive: true, mode: 0o700 })
      const path = join(this.dir, this.file)
      const temp = `${path}.${randomUUID()}.tmp`
      writeFileSync(temp, JSON.stringify({ version: 1, workspace: this.workspace, runs }), { mode: 0o600, flag: 'wx' })
      renameSync(temp, path)
    } catch { this.unavailable = true }
  }
}
