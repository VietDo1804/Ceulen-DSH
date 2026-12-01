/**
 * An agent's own copy of the project.
 *
 * Two writers in the same files overwrite each other, so the mode makes the
 * second one wait. When the lead wants both to run at once it starts one of
 * them with `isolate`: that agent works in a copy of the project, and what it
 * changed there is merged into the project when it hands off.
 *
 * The copy is a repository of its own (`git init` plus the project's objects
 * as an alternate), not a `git worktree`: nothing is written into the
 * project's `.git`, the agent's sandbox needs no path outside its directory,
 * and whatever it commits there stays there. It starts from a snapshot of the
 * working tree, so uncommitted work of earlier waves is in it.
 *
 * The merge is per file and three-way, against the snapshot the copy was last
 * set to:
 * - the project still has the snapshot's version: the agent's version goes in;
 * - both changed it: `git merge-file`; a clean result goes in;
 * - they changed the same lines: the project keeps its version. The copy is
 *   then put on top of the current project with that file holding conflict
 *   markers, so the agent can resolve it and the next handoff merges cleanly.
 * After every merge the copy is set to the project as it now stands, so a
 * later correction is merged against what is really there.
 *
 * Limits: ignored files are not in the copy (the names in `links`, by default
 * `node_modules`, are linked to the project's); a file kept by a git filter
 * (LFS) arrives as the filter stored it.
 */
import { execFile } from 'node:child_process'
import { appendFile, chmod, copyFile, lstat, mkdir, readlink, realpath, rm, rmdir, symlink, writeFile } from 'node:fs/promises'
import { dirname, join, relative, sep } from 'node:path'
import { openSnapshotRepo, snapshotTree, type SnapshotRepo } from '../../core/git-snapshot.js'

export interface TeamCopy {
  /** Top of the copy: a repository of its own. */
  readonly root: string
  /** Where its agent works: the lead's directory, inside the copy. */
  readonly cwd: string
  /** Top of the project it is a copy of. */
  readonly origin: string
  /** Private state: snapshot stores and the versions a merge could not place. */
  readonly dir: string
  /** The project tree the copy was last set to. */
  base: string
  /** Files the last merge left out of the project. */
  conflicts: string[]
  /** How many files its merges have put into the project. */
  merged: number
}

export interface MergeConflict {
  readonly path: string
  readonly why: string
  /** The copy holds this file with conflict markers. */
  readonly marked: boolean
  /** Where the agent's version was saved, when the copy no longer has it. */
  readonly kept?: string
}

export interface MergeOutcome {
  readonly merged: string[]
  readonly conflicts: MergeConflict[]
  /** Set when the merge could not run or stopped part-way. */
  readonly failed?: string
}

const GIT_TIMEOUT_MS = 60_000
const MAX_BUFFER = 64 * 1024 * 1024
/** Commits in a copy are the harness's own; they never leave it. */
const IDENTITY = {
  GIT_AUTHOR_NAME: 'ceulen team',
  GIT_AUTHOR_EMAIL: 'team@ceulen.invalid',
  GIT_COMMITTER_NAME: 'ceulen team',
  GIT_COMMITTER_EMAIL: 'team@ceulen.invalid',
}

interface Ran {
  /** The exit code; -1 when git could not run or was killed. */
  readonly code: number
  readonly stdout: Buffer
  readonly stderr: string
}

function run(cwd: string, args: readonly string[], env: NodeJS.ProcessEnv = process.env, input?: string): Promise<Ran> {
  return new Promise(resolvePromise => {
    const child = execFile('git', [...args], { cwd, env: { ...env, GIT_OPTIONAL_LOCKS: '0' }, maxBuffer: MAX_BUFFER, timeout: GIT_TIMEOUT_MS, encoding: 'buffer' }, (error, stdout, stderr) => {
      const code = error === null ? 0 : typeof (error as { code?: unknown }).code === 'number' ? (error as unknown as { code: number }).code : -1
      resolvePromise({ code, stdout: Buffer.isBuffer(stdout) ? stdout : Buffer.from(String(stdout ?? '')), stderr: `${String(stderr ?? '')}${error !== null && code === -1 ? ` ${error.message}` : ''}`.trim() })
    })
    if (input !== undefined) child.stdin?.end(input)
  })
}

/** The output of a git call that has to succeed. */
async function must(cwd: string, args: readonly string[], env?: NodeJS.ProcessEnv): Promise<string> {
  const ran = await run(cwd, args, env)
  if (ran.code !== 0) throw new Error(`git ${args[0]}: ${ran.stderr.split('\n').find(line => line.trim() !== '')?.trim().slice(0, 240) ?? `exit ${ran.code}`}`)
  return ran.stdout.toString('utf8')
}

const present = async (path: string): Promise<boolean> => (await lstat(path).catch(() => undefined)) !== undefined

/** Set the copy's files to `tree`, as one commit on top of the project's history. */
async function place(root: string, origin: string, tree: string): Promise<void> {
  // Without its own `.git`, git would climb to whatever repository the copy's directory happens to sit in.
  if (!(await present(join(root, '.git')))) throw new Error('the copy is no longer a repository of its own')
  const head = await run(origin, ['rev-parse', '-q', '--verify', 'HEAD^{commit}'])
  const parent = head.code === 0 ? head.stdout.toString('utf8').trim() : ''
  const commit = (await must(root, ['commit-tree', tree, ...(parent === '' ? [] : ['-p', parent]), '-m', 'team: the project as it stood'], { ...process.env, ...IDENTITY })).trim()
  await must(root, ['reset', '-q', '--hard', commit])
  await must(root, ['clean', '-qfd'])
}

/** The snapshot stores of the project and of the copy. */
async function stores(copy: Pick<TeamCopy, 'root' | 'origin' | 'dir'>): Promise<{ project: SnapshotRepo; own: SnapshotRepo } | undefined> {
  const project = await openSnapshotRepo(copy.origin, join(copy.dir, 'project'))
  const own = await openSnapshotRepo(copy.root, join(copy.dir, 'own'))
  if (project === undefined || own === undefined) return undefined
  // Each has to be the repository it was when the copy was made. A copy whose `.git` is gone would be read
  // as part of a repository above it, and its "changes" would be that repository's files.
  const same = async (found: string, wanted: string): Promise<boolean> => (await realpath(found).catch(() => found)) === (await realpath(wanted).catch(() => wanted))
  return await same(own.root, copy.root) && await same(project.root, copy.origin) ? { project, own } : undefined
}

/**
 * Make a copy of the project `cwd` is in, under `dir`, as it stands now.
 * Throws with the reason when there is no repository or git fails.
 */
export async function createCopy(cwd: string, dir: string, links: readonly string[] = ['node_modules']): Promise<TeamCopy> {
  await rm(dir, { recursive: true, force: true })
  const project = await openSnapshotRepo(cwd, join(dir, 'project'))
  if (project === undefined) throw new Error('an own copy needs a git repository, and this directory is not in one')
  const base = await snapshotTree(project)
  if (base === undefined) throw new Error(`git could not snapshot the project: ${project.problem ?? 'no reason given'}`)
  const root = join(dir, 'tree')
  const origin = await realpath(project.root)
  const inside = relative(origin, await realpath(cwd))
  const prefix = inside.startsWith('..') ? '' : inside
  await must(dir, ['init', '-q', root])
  // The project's objects and the snapshot's are read in place: the copy holds only what its agent adds.
  await mkdir(join(root, '.git', 'objects', 'info'), { recursive: true })
  await writeFile(join(root, '.git', 'objects', 'info', 'alternates'), `${project.env.GIT_ALTERNATE_OBJECT_DIRECTORIES}\n${project.env.GIT_OBJECT_DIRECTORY}\n`)
  // The snapshot holds the files byte for byte; the checkout must not convert them back.
  await must(root, ['config', 'core.autocrlf', 'false'])
  await must(root, ['config', 'gc.auto', '0'])
  await place(root, origin, base)
  // Dependencies are ignored files, so the snapshot does not have them; a link lets the checks run.
  const excluded: string[] = []
  for (const at of new Set(['', prefix])) {
    for (const name of links) {
      const from = join(origin, at, name)
      const to = join(root, at, name)
      if (!(await present(from)) || await present(to)) continue
      await mkdir(dirname(to), { recursive: true })
      await symlink(from, to)
      excluded.push(`/${join(at, name).split(sep).join('/')}`)
    }
  }
  if (excluded.length > 0) {
    await mkdir(join(root, '.git', 'info'), { recursive: true })
    await appendFile(join(root, '.git', 'info', 'exclude'), `${excluded.join('\n')}\n`)
  }
  return { root, cwd: join(root, prefix), origin, dir, base, conflicts: [], merged: 0 }
}

/**
 * Bring a copy up to the project before its agent's next task. Only a copy
 * with nothing of its own is replaced: one that holds unmerged work (conflict
 * markers, a parked task) keeps it. True when the copy changed.
 */
export async function refreshCopy(copy: TeamCopy): Promise<boolean> {
  const repos = await stores(copy)
  if (repos === undefined) return false
  if (await snapshotTree(repos.own) !== copy.base) return false
  const now = await snapshotTree(repos.project)
  if (now === undefined || now === copy.base) return false
  await place(copy.root, copy.origin, now)
  copy.base = now
  copy.conflicts = []
  return true
}

interface RawChange {
  readonly oldMode: string
  readonly newMode: string
  readonly oldSha: string
  readonly newSha: string
  readonly status: string
  readonly path: string
}

const LINK = '120000'
const REPO = '160000'

/** `git diff-tree --raw -z`: `:100644 100644 <old> <new> M\0path\0`. */
function parseRaw(out: string): RawChange[] {
  const parts = out.split('\0')
  const changes: RawChange[] = []
  for (let index = 0; index + 1 < parts.length; index += 2) {
    const head = /^:(\d+) (\d+) ([0-9a-f]+) ([0-9a-f]+) (\w)/.exec(parts[index]!.trim())
    const path = parts[index + 1]!
    if (head === null || path === '') continue
    changes.push({ oldMode: head[1]!, newMode: head[2]!, oldSha: head[3]!, newSha: head[4]!, status: head[5]!, path })
  }
  return changes
}

/** Remove the directories a deleted file leaves empty, up to the project's top. */
async function pruneEmpty(top: string, from: string): Promise<void> {
  for (let dir = dirname(from); dir.startsWith(`${top}${sep}`); dir = dirname(dir)) {
    try {
      await rmdir(dir)
    } catch {
      return
    }
  }
}

/** Put the copy's version of a file where the project has it. */
async function bring(from: string, to: string): Promise<void> {
  const info = await lstat(from)
  await mkdir(dirname(to), { recursive: true })
  if (info.isSymbolicLink()) {
    await rm(to, { force: true })
    await symlink(await readlink(from), to)
    return
  }
  await copyFile(from, to)
  await chmod(to, info.mode & 0o777)
}

/**
 * Merge what the agent changed in its copy into the project, then set the
 * copy to the project as it now stands. Never throws: a failure is in the
 * outcome, and the copy keeps the agent's work.
 */
export async function mergeCopy(copy: TeamCopy, who: string): Promise<MergeOutcome> {
  const merged: string[] = []
  const conflicts: MergeConflict[] = []
  /** Marker text of each conflict, written into the copy once it is on the new base. */
  const marked = new Map<string, Buffer>()
  try {
    const repos = await stores(copy)
    if (repos === undefined) return { merged, conflicts, failed: 'the copy or the project is no longer the git repository it was' }
    const result = await snapshotTree(repos.own)
    if (result === undefined) return { merged, conflicts, failed: `git could not read the copy: ${repos.own.problem ?? 'no reason given'}` }
    const changes = result === copy.base ? [] : parseRaw(await must(copy.root, ['diff-tree', '-r', '-z', '--no-renames', '--raw', copy.base, result], repos.own.env))
    const scratch = join(copy.dir, 'merge')
    await mkdir(scratch, { recursive: true })
    const keep = async (path: string): Promise<string | undefined> => {
      const from = join(copy.root, path)
      if (!(await present(from))) return undefined
      const to = join(copy.dir, 'kept', path)
      await bring(from, to)
      return to
    }
    for (const change of changes) {
      const { path } = change
      const ours = join(copy.origin, path)
      const theirs = join(copy.root, path)
      try {
        if (change.oldMode === REPO || change.newMode === REPO) {
          conflicts.push({ path, why: 'a repository inside the project: left as it is', marked: false })
          continue
        }
        const here = await lstat(ours).catch(() => undefined)
        const linked = change.oldMode === LINK || change.newMode === LINK || here?.isSymbolicLink() === true
        const sha = here === undefined || here.isDirectory() ? undefined
          : here.isSymbolicLink() ? (await run(copy.origin, ['hash-object', '--stdin'], repos.project.env, await readlink(ours))).stdout.toString('utf8').trim()
            : (await must(copy.origin, ['-c', 'core.autocrlf=false', 'hash-object', '--', path], repos.project.env)).trim()
        if (change.status === 'D') {
          if (here === undefined) continue
          if (sha !== change.oldSha) {
            conflicts.push({ path, why: `${who} deleted it; the project changed it meanwhile`, marked: false })
            continue
          }
          await rm(ours, { force: true })
          await pruneEmpty(copy.origin, ours)
          merged.push(path)
          continue
        }
        if (here?.isDirectory() === true) {
          conflicts.push({ path, why: 'the project has a directory at that path', marked: false, ...opt('kept', await keep(path)) })
          continue
        }
        if (sha === change.newSha) continue
        if (here === undefined ? change.status === 'A' : sha === change.oldSha) {
          await bring(theirs, ours)
          merged.push(path)
          continue
        }
        if (here === undefined) {
          conflicts.push({ path, why: `the project deleted it while ${who} changed it`, marked: false, ...opt('kept', await keep(path)) })
          continue
        }
        if (linked) {
          conflicts.push({ path, why: 'a link that changed on both sides', marked: false, ...opt('kept', await keep(path)) })
          continue
        }
        // Both sides changed it (or both added it): three-way, against the version the copy started from.
        const before = join(scratch, 'base')
        await writeFile(before, change.status === 'A' ? Buffer.alloc(0) : (await run(copy.root, ['cat-file', 'blob', change.oldSha], repos.own.env)).stdout)
        const three = await run(scratch, ['merge-file', '-p', '-L', 'the project', '-L', 'before', '-L', who, ours, before, theirs])
        if (three.code === 0) {
          await writeFile(ours, three.stdout)
          merged.push(path)
        } else if (three.code > 0 && three.code < 128) {
          marked.set(path, three.stdout)
          conflicts.push({ path, why: 'both changed the same lines', marked: true })
        } else conflicts.push({ path, why: 'changed on both sides and not mergeable as text', marked: false, ...opt('kept', await keep(path)) })
      } catch (error) {
        conflicts.push({ path, why: error instanceof Error ? error.message.slice(0, 160) : String(error), marked: false })
      }
    }
    // The copy moves onto the project as it now stands, so the next merge is against what is really there.
    const now = await snapshotTree(repos.project)
    if (now === undefined) return { merged, conflicts, failed: `the project could not be read after the merge: ${repos.project.problem ?? 'no reason given'}` }
    await place(copy.root, copy.origin, now)
    for (const [path, text] of marked) {
      await mkdir(dirname(join(copy.root, path)), { recursive: true })
      await writeFile(join(copy.root, path), text)
    }
    copy.base = now
    copy.conflicts = conflicts.map(conflict => conflict.path)
    copy.merged += merged.length
    return { merged, conflicts }
  } catch (error) {
    return { merged, conflicts, failed: error instanceof Error ? error.message : String(error) }
  }
}

const opt = <K extends string>(key: K, value: string | undefined): Partial<Record<K, string>> => (value === undefined ? {} : { [key]: value } as Record<K, string>)

/** A path or a text that names files of the copy, as the project has them. */
export function toProject(copy: Pick<TeamCopy, 'root' | 'origin'>, text: string): string {
  return text.split(copy.root).join(copy.origin)
}

export async function dropCopy(dir: string): Promise<void> {
  await rm(dir, { recursive: true, force: true })
}
