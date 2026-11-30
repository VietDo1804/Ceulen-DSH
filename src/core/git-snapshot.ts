/**
 * Working-tree snapshots that leave the repository alone.
 *
 * A snapshot is a git tree of everything `git add -A` would stage: tracked
 * files as they are on disk, plus untracked files that are not ignored. It is
 * written through a private index into a private object directory, with the
 * repository's own objects as an alternate, so the user's index, refs, stash
 * and object store are never touched and `git status` reads the same before
 * and after.
 *
 * Two callers: the team checkpoint (what did this wave really change?) and the
 * rewind (put the files back as they were at this message).
 *
 * Limits: ignored files are not captured, so a restore never brings back a
 * build directory or `.env`; a repository with very large untracked files is
 * skipped by the timeout instead of stalling a turn; a repository inside the
 * working tree is recorded as a link to its commit, or left out while it has
 * no commit, and a restore never removes one.
 */
import { execFile } from 'node:child_process'
import { copyFile, lstat, mkdir, rm, stat } from 'node:fs/promises'
import { isAbsolute, join, resolve } from 'node:path'

const GIT_TIMEOUT_MS = 10_000
/** How long git gets to leave after being asked to, before it is killed. */
const GIT_KILL_GRACE_MS = 2_000
/** A lock file older than any git run of ours can be: its owner is gone. */
const STALE_LOCK_MS = GIT_TIMEOUT_MS + GIT_KILL_GRACE_MS + 3_000
const LOCK_RETRY_MS = 400
const MAX_BUFFER = 32 * 1024 * 1024
/** Nested repositories without a commit that one snapshot will step around. */
const MAX_UNBORN = 16

export interface SnapshotRepo {
  /** Top-level directory of the working tree. */
  readonly root: string
  /** Private state: `index`, `restore-index` and `objects/`. */
  readonly state: string
  readonly env: NodeJS.ProcessEnv
  /** Why the last snapshot or restore gave nothing back, in git's words. */
  problem?: string
}

export interface TreeChange {
  /** `A` exists only in the newer tree, `D` only in the older, `M` in both and different. */
  readonly status: 'A' | 'M' | 'D'
  /** Path relative to the repository root, `/`-separated. */
  readonly path: string
}

interface GitError extends Error {
  stderr?: string
  timedOut?: boolean
}

function git(cwd: string, args: readonly string[], env: NodeJS.ProcessEnv, input?: string, signal?: AbortSignal): Promise<string> {
  return new Promise((resolvePromise, reject) => {
    let timedOut = false
    const child = execFile('git', [...args], { cwd, env, maxBuffer: MAX_BUFFER, ...(signal === undefined ? {} : { signal }) }, (error, stdout, stderr) => {
      clearTimeout(ask)
      clearTimeout(kill)
      if (error === null) resolvePromise(stdout)
      else reject(Object.assign(error as GitError, { stderr: String(stderr ?? ''), timedOut }))
    })
    // Asked to leave, git removes its lock files; killed outright it leaves
    // `index.lock` behind and every later snapshot fails on it.
    const ask = setTimeout(() => {
      timedOut = true
      child.kill('SIGTERM')
    }, GIT_TIMEOUT_MS)
    const kill = setTimeout(() => child.kill('SIGKILL'), GIT_TIMEOUT_MS + GIT_KILL_GRACE_MS)
    ask.unref()
    kill.unref()
    if (input !== undefined) child.stdin?.end(input)
  })
}

/** One line that says why git failed. */
function reason(error: unknown): string {
  const failure = error as GitError | undefined
  if (failure?.timedOut === true) return `git did not finish in ${GIT_TIMEOUT_MS / 1_000} s`
  const line = (failure?.stderr ?? '').split('\n').map(text => text.trim()).find(text => text !== '')
  return (line ?? (error instanceof Error ? error.message : String(error))).slice(0, 240)
}

/** Remove the lock of a git run that was killed before it could. */
async function clearStaleLocks(repo: SnapshotRepo): Promise<void> {
  for (const name of ['index.lock', 'restore-index.lock']) {
    const path = join(repo.state, name)
    try {
      if (Date.now() - (await stat(path)).mtimeMs > STALE_LOCK_MS) await rm(path, { force: true })
    } catch {
      // No lock: the usual case.
    }
  }
}

const UNBORN = /'([^']+)' does not have a commit checked out/

/**
 * `git add -A` into the private index. Two things it has to get past: another
 * session of the same repository holding the index for a moment, and a
 * repository inside the tree that has no commit yet, which git refuses to
 * record and which is left out instead.
 */
async function stageAll(repo: SnapshotRepo, signal?: AbortSignal): Promise<void> {
  const unborn: string[] = []
  let waited = false
  for (;;) {
    try {
      // Nested repositories are recorded as links, not walked; the hint about them is noise.
      await git(repo.root, ['-c', 'advice.addEmbeddedRepo=false', '-c', 'core.autocrlf=false', 'add', '-A', '--', '.', ...unborn.map(dir => `:(exclude,literal)${dir}`)], repo.env, undefined, signal)
      return
    } catch (error) {
      const stderr = (error as GitError).stderr ?? ''
      const dir = UNBORN.exec(stderr)?.[1]?.replace(/\/+$/, '')
      if (dir !== undefined && dir !== '' && !unborn.includes(dir) && unborn.length < MAX_UNBORN) {
        unborn.push(dir)
        continue
      }
      if (!waited && /index\.lock/.test(stderr)) {
        waited = true
        await new Promise(resolvePromise => setTimeout(resolvePromise, LOCK_RETRY_MS))
        continue
      }
      throw error
    }
  }
}

/**
 * The repository `cwd` sits in, bound to a private state directory. Undefined
 * outside a work tree or without git.
 */
export async function openSnapshotRepo(cwd: string, state: string, signal?: AbortSignal): Promise<SnapshotRepo | undefined> {
  try {
    const base = { ...process.env, GIT_OPTIONAL_LOCKS: '0' }
    const lines = (await git(cwd, ['rev-parse', '--show-toplevel', '--git-dir', '--git-common-dir'], base, undefined, signal)).split('\n')
    const root = lines[0]?.trim() ?? ''
    if (root === '') return undefined
    const absolute = (path: string): string => (isAbsolute(path) ? path : resolve(cwd, path))
    const gitDir = absolute(lines[1]?.trim() ?? '.git')
    const commonDir = absolute(lines[2]?.trim() ?? '.git')
    await mkdir(join(state, 'objects'), { recursive: true })
    const index = join(state, 'index')
    // Start from the repository's index: its stat cache spares a full rehash.
    if (!(await exists(index)) && await exists(join(gitDir, 'index'))) await copyFile(join(gitDir, 'index'), index)
    return {
      root,
      state,
      env: {
        ...base,
        GIT_INDEX_FILE: index,
        GIT_OBJECT_DIRECTORY: join(state, 'objects'),
        GIT_ALTERNATE_OBJECT_DIRECTORIES: join(commonDir, 'objects'),
      },
    }
  } catch {
    return undefined
  }
}

/** The top-level directory of the work tree `cwd` sits in; undefined outside one. */
export async function repoRoot(cwd: string, signal?: AbortSignal): Promise<string | undefined> {
  try {
    const root = (await git(cwd, ['rev-parse', '--show-toplevel'], { ...process.env, GIT_OPTIONAL_LOCKS: '0' }, undefined, signal)).trim()
    return root === '' ? undefined : root
  } catch {
    return undefined
  }
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

/** The tree of the working directory as it is now; undefined when git could not give one, with the cause in `repo.problem`. */
export async function snapshotTree(repo: SnapshotRepo, signal?: AbortSignal): Promise<string | undefined> {
  delete repo.problem
  try {
    await clearStaleLocks(repo)
    await stageAll(repo, signal)
    const tree = (await git(repo.root, ['write-tree'], repo.env, undefined, signal)).trim()
    if (/^[0-9a-f]{40,64}$/.test(tree)) return tree
    repo.problem = 'git write-tree gave no tree'
    return undefined
  } catch (error) {
    repo.problem = reason(error)
    return undefined
  }
}

/** What differs between two snapshots, older first. Renames read as a delete and an add. */
export async function treeChanges(repo: SnapshotRepo, older: string, newer: string, signal?: AbortSignal): Promise<TreeChange[]> {
  if (older === newer) return []
  const out = await git(repo.root, ['diff-tree', '-r', '-z', '--no-renames', '--name-status', older, newer], repo.env, undefined, signal)
  const parts = out.split('\0')
  const changes: TreeChange[] = []
  for (let index = 0; index + 1 < parts.length; index += 2) {
    const status = parts[index]!.trim().charAt(0)
    const path = parts[index + 1]!
    if (path === '') continue
    changes.push({ status: status === 'A' || status === 'D' ? status : 'M', path })
  }
  return changes
}

export interface RestoreResult {
  /** The tree of the files as they were just before the restore, to go back to. */
  readonly before: string
  /** Files written back from the snapshot. */
  readonly restored: string[]
  /** Files removed because the snapshot did not have them. */
  readonly removed: string[]
  /** Repositories created inside the tree since the snapshot: left where they are. */
  readonly kept: string[]
  /** Set when the restore stopped part-way; `before` is still the way back. */
  readonly failed?: string
}

/**
 * Put the working tree back to `tree`: files it has are written back, files
 * created since are removed. The user's index is not touched, so `git status`
 * afterwards shows the restored content against HEAD.
 *
 * Undefined means nothing was written. Once a write has started the result
 * always carries `before`, so a restore that stops half-way can be undone.
 */
export async function restoreTree(repo: SnapshotRepo, tree: string, signal?: AbortSignal): Promise<RestoreResult | undefined> {
  const before = await snapshotTree(repo, signal)
  if (before === undefined) return undefined
  let changes: TreeChange[]
  try {
    changes = await treeChanges(repo, tree, before, signal)
  } catch (error) {
    repo.problem = reason(error)
    return undefined
  }
  const created = changes.filter(change => change.status === 'A').map(change => change.path)
  const restored = changes.filter(change => change.status !== 'A').map(change => change.path)
  const removed: string[] = []
  const kept: string[] = []
  try {
    // Created files go first: one that took the place of a directory is then out of the checkout's way.
    for (const path of created) {
      const full = join(repo.root, path)
      const info = await lstat(full).catch(() => undefined)
      // Gone already, or under a path that is a file now.
      if (info === undefined) continue
      // A directory in a tree is a repository of its own. Its files are in no
      // snapshot, so removing it could not be undone.
      if (info.isDirectory()) {
        kept.push(path)
        continue
      }
      await rm(full, { force: true })
      removed.push(path)
    }
    if (restored.length > 0) {
      const env = { ...repo.env, GIT_INDEX_FILE: join(repo.state, 'restore-index') }
      await git(repo.root, ['read-tree', tree], env, undefined, signal)
      await git(repo.root, ['checkout-index', '-f', '-z', '--stdin'], env, restored.join('\0'), signal)
    }
  } catch (error) {
    return { before, restored, removed, kept, failed: reason(error) }
  }
  return { before, restored, removed, kept }
}
