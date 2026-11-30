/**
 * rewind — put the project files back as they were at an earlier message.
 *
 * DSH rewinds the conversation (the TUI's rewind forks the session at the
 * message you pick). The files the agent changed after that point stay
 * changed. This module keeps what is needed to take them back too:
 *
 *   - at every turn start of a session the user talks to, it takes a snapshot
 *     of the working tree (../../core/git-snapshot.ts: a private index and
 *     object directory, so the repository's index, refs and stash are never
 *     touched);
 *   - `/rewind-files` lists the messages of the session that have a snapshot;
 *   - `/rewind-files to <n>` puts the working tree back to the snapshot of
 *     message n: files changed since are written back, files created since
 *     are removed;
 *   - the state just before that is kept, and `/rewind-files undo` restores it.
 *
 * Because the snapshot is of the tree, not of tool calls, it covers what a
 * shell command or a subagent wrote, not only the edit tools. A session
 * rewound or forked from another reads its parent's snapshots for the part of
 * the conversation it inherited.
 *
 * Not wired into the TUI's own rewind pane: dsh-tui 0.20.2 has the seam
 * (`tui/rewind-prompt`, `tui/rewind-done`), but only for a plugin admitted as
 * a TUI Component with a `dsh-plugin.json` manifest and a user grant for
 * `session.rewind.intercept`. `turnAfter` is the lookup that seam needs.
 *
 * Limits: git only; ignored files are neither captured nor restored; a
 * restore also takes back what the user edited by hand after that message,
 * which is why the undo exists.
 */
import { createHash } from 'node:crypto'
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { PluginContext } from '../../core/types.js'
import { isModuleEnabled, loadSettingsSync } from '../../core/settings.js'
import { ceulenHome } from '../../core/paths.js'
import { logLine } from '../../core/log.js'
import { errorMessage, registerCommandSafe } from '../../core/tools.js'
import { userTextOf } from '../../core/user-words.js'
import { openSnapshotRepo, repoRoot, restoreTree, snapshotTree, type RestoreResult, type SnapshotRepo } from '../../core/git-snapshot.js'

export const name = 'ceulen-rewind'
export const inject = ['commands']

/** Snapshots a session keeps; a longer session forgets its oldest turns. */
const MAX_TURNS = 400
const KEEP_DAYS = 30

export interface Turn {
  /** Sequence number of the `turn/start` event. */
  readonly seq: number
  readonly tree: string
  readonly at: number
  /** The start of the user's message that opened the turn. */
  text?: string
}

interface SessionRecord {
  root: string
  /** The session this one was rewound from, and the last event it inherited. */
  parent?: string
  inheritedUpTo?: number
  turns: Turn[]
  /** The tree just before the last restore, for `/rewind-files undo`. */
  undo?: { tree: string; at: number }
}

const safeId = (id: string): string => id.replace(/[^\w.-]/g, '_')
const rewindHome = (): string => join(ceulenHome(), 'rewind')
const sessionFile = (id: string): string => join(rewindHome(), 'sessions', `${safeId(id)}.json`)
const repoState = (root: string): string => join(rewindHome(), 'repos', createHash('sha256').update(root).digest('hex').slice(0, 16))

async function readRecord(id: string): Promise<SessionRecord | undefined> {
  try {
    const raw = JSON.parse(await readFile(sessionFile(id), 'utf8')) as Partial<SessionRecord>
    if (typeof raw.root !== 'string' || !Array.isArray(raw.turns)) return undefined
    return { ...raw, root: raw.root, turns: raw.turns.filter(turn => typeof turn?.seq === 'number' && typeof turn?.tree === 'string') }
  } catch {
    return undefined
  }
}

async function writeRecord(id: string, record: SessionRecord): Promise<void> {
  await mkdir(join(rewindHome(), 'sessions'), { recursive: true })
  await writeFile(sessionFile(id), `${JSON.stringify(record)}\n`)
}

/**
 * Every snapshot a session can go back to: its own, and those of the sessions
 * it was rewound from, as far as it inherited their events.
 */
export async function turnsOf(id: string): Promise<{ root: string; turns: Turn[] } | undefined> {
  const turns: Turn[] = []
  let root: string | undefined
  let limit = Number.POSITIVE_INFINITY
  const seen = new Set<string>()
  for (let current: string | undefined = id; current !== undefined && !seen.has(current);) {
    seen.add(current)
    const record: SessionRecord | undefined = await readRecord(current)
    if (record === undefined) break
    root ??= record.root
    // A fork's own turns start after what it inherited.
    if (record.root === root) turns.push(...record.turns.filter(turn => turn.seq <= limit && turn.seq > (record.inheritedUpTo ?? Number.NEGATIVE_INFINITY)))
    limit = Math.min(limit, record.inheritedUpTo ?? Number.NEGATIVE_INFINITY)
    current = record.parent
  }
  if (root === undefined) return undefined
  return { root, turns: turns.sort((a, b) => a.seq - b.seq) }
}

/** The snapshot of the first turn dropped by a rewind to `boundary`. */
export function turnAfter(turns: readonly Turn[], boundary: number): Turn | undefined {
  return turns.find(turn => turn.seq > boundary)
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`
}

/** A repository created inside the tree since the snapshot is not removed: say so. */
function keptLine(result: RestoreResult): string[] {
  return result.kept.length === 0 ? [] : [`Left in place, because it is a repository of its own: ${result.kept.join(', ')}`]
}

export function restoreSummary(result: RestoreResult): string {
  const total = result.restored.length + result.removed.length
  if (result.failed !== undefined) return `Files were only partly rewound: ${result.failed}. /rewind-files undo returns to the files as they were before.`
  if (total === 0) return 'Files already match that message: nothing to put back.'
  const parts = [
    ...(result.restored.length === 0 ? [] : [`${plural(result.restored.length, 'file')} put back`]),
    ...(result.removed.length === 0 ? [] : [`${plural(result.removed.length, 'new file')} removed`]),
  ]
  return `Files rewound: ${parts.join(', ')}. /rewind-files undo brings them back.`
}

const clock = (at: number): string => new Date(at).toISOString().slice(0, 16).replace('T', ' ')
const preview = (turn: Turn): string => turn.text === undefined ? '(message not recorded)' : `"${turn.text}"`

/** The session's messages that have a snapshot, newest first, numbered for `/rewind-files to`. */
export function turnList(turns: readonly Turn[], limit = 15): string[] {
  const newest = [...turns].reverse()
  return [
    ...newest.slice(0, limit).map((turn, index) => `  ${String(index + 1).padStart(2)}. ${clock(turn.at)} UTC  ${preview(turn)}`),
    ...(newest.length > limit ? [`  … and ${newest.length - limit} earlier`] : []),
  ]
}

export function apply(ctx: PluginContext): void {
  if (!isModuleEnabled('rewind', loadSettingsSync())) return

  /** One git operation at a time per repository: they share an index file. */
  const queues = new Map<string, Promise<unknown>>()
  const queued = <T>(root: string, task: () => Promise<T>): Promise<T> => {
    const run = (queues.get(root) ?? Promise.resolve()).then(task, task)
    queues.set(root, run.catch(() => undefined))
    return run
  }
  const repos = new Map<string, Promise<SnapshotRepo | undefined>>()
  const repoFor = (cwd: string): Promise<SnapshotRepo | undefined> => {
    let repo = repos.get(cwd)
    if (repo === undefined) {
      repo = (async () => {
        const root = await repoRoot(cwd)
        // The state directory is per repository, so every session in it shares one object store.
        return root === undefined ? undefined : await openSnapshotRepo(cwd, repoState(root))
      })()
      repos.set(cwd, repo)
    }
    return repo
  }
  /** Writes to one session's record, in order. */
  const records = new Map<string, Promise<unknown>>()
  const updateRecord = (id: string, root: string, change: (record: SessionRecord) => void): Promise<void> => {
    const run = (records.get(id) ?? Promise.resolve()).then(async () => {
      const record = await readRecord(id) ?? { root, turns: [] }
      if (record.root !== root) {
        record.root = root
        record.turns = []
      }
      change(record)
      await writeRecord(id, record)
    })
    records.set(id, run.catch(error => logLine('rewind', `could not save the record of ${id}: ${errorMessage(error)}`)))
    return run
  }

  /** A message that arrived before its turn's snapshot was saved. */
  const pendingText = new Map<string, string>()
  const TEXT_CELLS = 70

  ctx.on('session/event', (session: { id?: unknown; seq?: number; header?: { cwd?: string; origin?: string; parentSession?: string } } | undefined, event: { type?: string; seq?: number; data?: unknown } | undefined) => {
    if (session?.id === undefined) return
    const cwd = session.header?.cwd
    // A subagent's writes fall inside its lead's turn, which has its own snapshot.
    if (typeof cwd !== 'string' || cwd === '' || session.header?.origin === 'subagent' || process.env.CEULEN_DELEGATED === '1') return
    const id = String(session.id)
    if (event?.type === 'agent/inbox/spliced') {
      const text = userTextOf(event.data)
      if (text === undefined) return
      const line = text.replace(/\s+/g, ' ').trim()
      pendingText.set(id, line.length > TEXT_CELLS ? `${line.slice(0, TEXT_CELLS - 1)}…` : line)
      return
    }
    if (event?.type !== 'turn/start') return
    const seq = event.seq ?? session.seq
    if (typeof seq !== 'number') return
    const parent = session.header?.parentSession
    void (async () => {
      const repo = await repoFor(cwd)
      if (repo === undefined) return
      const tree = await queued(repo.root, () => snapshotTree(repo))
      if (tree === undefined) {
        logLine('rewind', `no snapshot for turn ${seq} of ${id}: ${repo.problem ?? 'git did not finish'}`)
        return
      }
      // The message that opened the turn is spliced right after the turn starts.
      await new Promise(resolve => setTimeout(resolve, 50))
      const text = pendingText.get(id)
      pendingText.delete(id)
      await updateRecord(id, repo.root, record => {
        // First turn of a rewound or forked session: everything before it came from the parent.
        if (parent !== undefined && record.parent === undefined && record.turns.length === 0) {
          record.parent = parent
          record.inheritedUpTo = seq - 1
        }
        record.turns = [...record.turns.filter(turn => turn.seq !== seq), { seq, tree, at: Date.now(), ...(text === undefined ? {} : { text }) }].slice(-MAX_TURNS)
      })
    })().catch(error => logLine('rewind', `snapshot failed: ${errorMessage(error)}`))
  })
  ctx.on('agent/disposed', (payload: { agent?: { session?: { id?: unknown } } } | undefined) => {
    const id = payload?.agent?.session?.id
    if (id !== undefined) pendingText.delete(String(id))
  })

  registerCommandSafe(ctx, {
    name: 'rewind-files',
    description: 'Put the project files back as they were at an earlier message of this session',
    input: { hint: '[list | to <n> | undo]' },
    async handler({ rawInput, agent }) {
      const args = rawInput.trim().split(/\s+/).filter(Boolean)
      const action = args[0] ?? 'list'
      const id = (agent as { session?: { id?: unknown } } | undefined)?.session?.id
      if (id === undefined) return { kind: 'error', text: 'rewind-files needs a session.' }
      const session = String(id)
      // A snapshot of the turn that is just starting may still be on its way to disk.
      await records.get(session)
      const known = await turnsOf(session)
      const record = await readRecord(session)
      if (action === 'list' || action === 'status') {
        if (known === undefined || known.turns.length === 0) return { kind: 'success', text: 'No file snapshots for this session yet. One is taken when each of your messages starts a turn, in a git repository.' }
        return {
          kind: 'success',
          text: [
            `File snapshots in ${known.root}, newest first:`,
            ...turnList(known.turns),
            '/rewind-files to <n> puts the files back as they were when message n was sent. Ignored files are not touched.',
            record?.undo === undefined ? '' : `/rewind-files undo reverses the file rewind of ${clock(record.undo.at)} UTC.`,
          ].filter(Boolean).join('\n'),
        }
      }
      if (action === 'undo') {
        if (record?.undo === undefined || known === undefined) return { kind: 'error', text: 'There is no file rewind to undo in this session.' }
        const repo = await repoFor(known.root)
        if (repo === undefined) return { kind: 'error', text: `${known.root} is not a git repository any more.` }
        const undo = record.undo
        try {
          const result = await queued(repo.root, () => restoreTree(repo, undo.tree))
          if (result === undefined) return { kind: 'error', text: `Files were left as they are: ${repo.problem ?? 'git did not finish'}.` }
          // Undoing twice goes back to the rewound files.
          await updateRecord(session, known.root, next => {
            next.undo = { tree: result.before, at: Date.now() }
          })
          logLine('rewind', `file rewind undone in ${session}: ${result.restored.length} restored, ${result.removed.length} removed${result.failed === undefined ? '' : ` · stopped: ${result.failed}`}`)
          if (result.failed !== undefined) return { kind: 'error', text: `The undo stopped part-way: ${result.failed}. /rewind-files undo again returns to the files as they were before it.` }
          return { kind: 'success', text: [`File rewind undone: ${plural(result.restored.length, 'file')} put back, ${plural(result.removed.length, 'file')} removed. /rewind-files undo again returns to the rewound files.`, ...keptLine(result)].join('\n') }
        } catch (error) {
          logLine('rewind', `undo failed: ${errorMessage(error)}`)
          return { kind: 'error', text: `The file rewind was not undone: ${errorMessage(error).slice(0, 200)}` }
        }
      }
      if (action !== 'to') return { kind: 'error', text: 'usage: /rewind-files [list | to <n> | undo]' }
      const pick = Number(args[1])
      const newest = known === undefined ? [] : [...known.turns].reverse()
      const turn = Number.isInteger(pick) && pick >= 1 ? newest[pick - 1] : undefined
      if (known === undefined || turn === undefined) return { kind: 'error', text: `usage: /rewind-files to <n>, with n from the list (1 to ${newest.length}). /rewind-files shows it.` }
      const repo = await repoFor(known.root)
      if (repo === undefined) return { kind: 'error', text: `${known.root} is not a git repository any more.` }
      try {
        const result = await queued(repo.root, () => restoreTree(repo, turn.tree))
        if (result === undefined) return { kind: 'error', text: `Files were left as they are: ${repo.problem ?? 'git did not finish'}.` }
        // The way back is saved before anything is said about the result, also for a restore that stopped part-way.
        if (result.restored.length + result.removed.length > 0 || result.failed !== undefined) await updateRecord(session, known.root, next => {
          next.undo = { tree: result.before, at: Date.now() }
        })
        logLine('rewind', `files rewound to turn ${turn.seq} in ${session}: ${result.restored.length} restored, ${result.removed.length} removed${result.failed === undefined ? '' : ` · stopped: ${result.failed}`}`)
        if (result.failed !== undefined) return { kind: 'error', text: restoreSummary(result) }
        const files = [...result.restored, ...result.removed.map(path => `${path} (removed)`)]
        return {
          kind: 'success',
          text: [
            `${restoreSummary(result)}`,
            `Back to: ${clock(turn.at)} UTC ${preview(turn)}`,
            ...(files.length === 0 ? [] : [files.length <= 12 ? files.join(', ') : `${files.slice(0, 12).join(', ')} (+${files.length - 12} more)`]),
            ...keptLine(result),
            ...(files.length === 0 ? [] : ['The conversation is unchanged: rewind it to the same message, or tell the agent that the files went back, so it does not build on edits that are gone.']),
          ].join('\n'),
        }
      } catch (error) {
        logLine('rewind', `restore failed: ${errorMessage(error)}`)
        return { kind: 'error', text: `Files were not rewound: ${errorMessage(error).slice(0, 200)}` }
      }
    },
  })

  // Old records go at startup; a repository's objects go with its last record.
  void prune().catch(error => logLine('rewind', `prune failed: ${errorMessage(error)}`))
  logLine('rewind', 'loaded')
}

/** Drop session records older than {@link KEEP_DAYS} and the object stores nothing points at. */
export async function prune(now = Date.now()): Promise<void> {
  const sessions = join(rewindHome(), 'sessions')
  const live = new Set<string>()
  let names: string[]
  try {
    names = await readdir(sessions)
  } catch {
    return
  }
  for (const file of names) {
    const path = join(sessions, file)
    try {
      if (now - (await stat(path)).mtimeMs > KEEP_DAYS * 86_400_000) {
        await rm(path, { force: true })
        continue
      }
      const root = (JSON.parse(await readFile(path, 'utf8')) as { root?: unknown }).root
      if (typeof root === 'string') live.add(repoState(root))
    } catch {
      // An unreadable record is not a reason to delete a store.
      return
    }
  }
  const stores = join(rewindHome(), 'repos')
  let dirs: string[]
  try {
    dirs = await readdir(stores)
  } catch {
    return
  }
  for (const dir of dirs) if (!live.has(join(stores, dir))) await rm(join(stores, dir), { recursive: true, force: true })
}
