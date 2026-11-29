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
 * skipped by the timeout instead of stalling a turn.
 */
import { execFile } from 'node:child_process'
import { copyFile, mkdir, rm, stat } from 'node:fs/promises'
import { isAbsolute, join, resolve } from 'node:path'

const GIT_TIMEOUT_MS = 10_000
const MAX_BUFFER = 32 * 1024 * 1024

export interface SnapshotRepo {
  /** Top-level directory of the working tree. */
  readonly root: string
  /** Private state: `index`, `restore-index` and `objects/`. */
  readonly state: string
  readonly env: NodeJS.ProcessEnv
}

export interface TreeChange {
  /** `A` exists only in the newer tree, `D` only in the older, `M` in both and different. */
  readonly status: 'A' | 'M' | 'D'
  /** Path relative to the repository root, `/`-separated. */
  readonly path: string
}

function git(cwd: string, args: readonly string[], env: NodeJS.ProcessEnv, input?: string, signal?: AbortSignal): Promise<string> {
  return new Promise((resolvePromise, reject) => {
    const child = execFile('git', [...args], { cwd, env, timeout: GIT_TIMEOUT_MS, maxBuffer: MAX_BUFFER, killSignal: 'SIGKILL', ...(signal === undefined ? {} : { signal }) }, (error, stdout) => {
      if (error !== null) reject(error)
      else resolvePromise(stdout)
    })
    if (input !== undefined) child.stdin?.end(input)
  })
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

/** The tree of the working directory as it is now; undefined when git could not finish in time. */
export async function snapshotTree(repo: SnapshotRepo, signal?: AbortSignal): Promise<string | undefined> {
  try {
    // Nested repositories are recorded as links, not walked; the hint about them is noise.
    await git(repo.root, ['-c', 'advice.addEmbeddedRepo=false', '-c', 'core.autocrlf=false', 'add', '-A', '--', '.'], repo.env, undefined, signal)
    const tree = (await git(repo.root, ['write-tree'], repo.env, undefined, signal)).trim()
    return /^[0-9a-f]{40,64}$/.test(tree) ? tree : undefined
  } catch {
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
}

/**
 * Put the working tree back to `tree`: files it has are written back, files
 * created since are removed. The user's index is not touched, so `git status`
 * afterwards shows the restored content against HEAD.
 */
export async function restoreTree(repo: SnapshotRepo, tree: string, signal?: AbortSignal): Promise<RestoreResult | undefined> {
  const before = await snapshotTree(repo, signal)
  if (before === undefined) return undefined
  const changes = await treeChanges(repo, tree, before, signal)
  const removed = changes.filter(change => change.status === 'A').map(change => change.path)
  const restored = changes.filter(change => change.status !== 'A').map(change => change.path)
  if (restored.length > 0) {
    const env = { ...repo.env, GIT_INDEX_FILE: join(repo.state, 'restore-index') }
    await git(repo.root, ['read-tree', tree], env, undefined, signal)
    await git(repo.root, ['checkout-index', '-f', '-z', '--stdin'], env, restored.join('\0'), signal)
  }
  for (const path of removed) await rm(join(repo.root, path), { force: true })
  return { before, restored, removed }
}
