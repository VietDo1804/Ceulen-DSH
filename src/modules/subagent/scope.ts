/**
 * Scope check for a settled wave: what each child says it changed, against
 * the Scope its brief gave it, and against what the working tree shows.
 *
 * A brief names the paths a child may write (`Scope:`) and the handoff report
 * names the files it wrote (`CHANGED:`). Until now both were read by the lead
 * alone, so a child that wrote outside its scope, or two children that wrote
 * the same file, surfaced only if the lead compared the lines by hand. The
 * checkpoint notice now carries that comparison.
 *
 * The check reads text a model wrote, so it flags only what it can read with
 * confidence: a Scope with no recognisable path is not judged, and a report
 * without a CHANGED line is named as such rather than assumed clean.
 */
import { existsSync } from 'node:fs'
import { isAbsolute, relative, resolve, sep } from 'node:path'

export interface ScopeRule {
  /** The brief said `read-only`: any reported change is outside it. */
  readonly readOnly: boolean
  /** Paths, directories and globs the child may write, as the brief wrote them. */
  readonly allow: readonly string[]
  /** Paths the brief excluded. */
  readonly deny: readonly string[]
}

const LABEL = (name: string): RegExp => new RegExp(`^[\\s>*#-]*(?:\\*\\*|__)?${name}(?:\\*\\*|__)?\\s*:(?:\\*\\*|__)?[ \\t]*(.*)$`, 'im')
const SCOPE = LABEL('Scope')
/** The line that opens the next labelled field of a brief (`Acceptance:`) or of a report (`CHECKS:`). */
const BRIEF_LABEL = /^[\s>*#-]*(?:\*\*|__)?[A-Z][A-Za-z ]{1,24}(?:\*\*|__)?\s*:/
const REPORT_LABEL = /^[\s>*#-]*(?:\*\*|__)?[A-Z]{4,}(?:\*\*|__)?\s*:/
const EXCLUDE = /\b(?:except|excluding|exclude[sd]?|exclusions?|not|without|but\s+not|leave|do\s+not\s+touch|don't\s+touch|never)\b/i
const READ_ONLY = /\bread[- ]only\b/i

const clean = (token: string): string => token.replace(/^[`"'(<[]+|[`"')>\],;:.]+$/g, '').replace(/^\.\//, '')

/** Files at a project's root that have no extension to be known by. */
const BARE_FILES = /^(?:Dockerfile|Containerfile|Makefile|GNUmakefile|Rakefile|Gemfile|Procfile|Brewfile|Pipfile|Podfile|Fastfile|Justfile|justfile|Jenkinsfile|Vagrantfile|Caddyfile|Tiltfile|LICENSE|LICENCE|NOTICE|README|CHANGELOG|CODEOWNERS|AUTHORS|COPYING|VERSION)$/

/** The characters a path is written in. */
const PATH_CHARS = /^[\w@.\-/*+[\]{}~]+$/

/** A token that names a file, a directory or a glob — not a word, a number or a budget. */
function pathLike(token: string): boolean {
  if (token.length < 2 || token.length > 200 || !PATH_CHARS.test(token)) return false
  if (BARE_FILES.test(token)) return true
  if (/^\d+([.,]\d+)*$/.test(token) || /^v?\d+\.\d+/.test(token)) return false
  if (/^(?:e\.g|i\.e|etc|vs)$/i.test(token)) return false
  return token.includes('/') || token.includes('*') || /\.[A-Za-z][\w]{0,7}$/.test(token) || /^\.[\w-]+$/.test(token)
}

/** A field's text: the rest of its line and the lines under it, up to the next label or a blank line. */
function fieldBlock(pattern: RegExp, text: string, nextLabel: RegExp): string | undefined {
  const match = pattern.exec(text)
  if (match === null) return undefined
  const lines = [match[1] ?? '']
  for (const line of text.slice(match.index + match[0].length).split('\n').slice(1)) {
    if (nextLabel.test(line) || (line.trim() === '' && lines.some(item => item.trim() !== ''))) break
    lines.push(line)
  }
  return lines.join('\n')
}

/** The write scope a brief names; undefined when it names no path and is not read-only. */
export function parseScope(task: string): ScopeRule | undefined {
  const block = fieldBlock(SCOPE, task, BRIEF_LABEL)
  if (block === undefined) return undefined
  const allow: string[] = []
  const deny: string[] = []
  // An exclusion word turns the rest of its clause into the deny list.
  for (const clause of block.split(/[\n;]|\.\s/)) {
    let excluding = false
    for (const raw of clause.split(/[\s,]+/)) {
      const token = clean(raw)
      // A path is a path even when a word of it reads as an exclusion (`app/not-found.tsx`).
      if (pathLike(token)) (excluding ? deny : allow).push(token)
      else if (EXCLUDE.test(raw)) excluding = true
    }
  }
  const readOnly = READ_ONLY.test(block) && allow.length === 0
  if (!readOnly && allow.length === 0) return undefined
  return { readOnly, allow, deny }
}

/** The files a handoff report lists under `CHANGED:`; undefined when it has no such line. */
export function parseChanged(report: string): string[] | undefined {
  // The last CHANGED line wins: a child may quote the template before filling it in.
  const pattern = new RegExp(LABEL('CHANGED').source, 'gim')
  let last: RegExpExecArray | undefined
  for (const match of report.matchAll(pattern)) last = match
  if (last === undefined) return undefined
  const block = fieldBlock(LABEL('CHANGED'), report.slice(last.index), REPORT_LABEL) ?? ''
  const files = new Set<string>()
  for (const raw of block.split(/[\s,]+/)) {
    const token = clean(raw)
    if (pathLike(token) && !token.includes('*')) files.add(token)
  }
  return [...files]
}

/**
 * Every word of the last `CHANGED:` block, path-like or not. A file with a
 * bare name (`bin`, `Taskfile`) cannot be told from a word, so it is not
 * taken as reported for the scope check; it is enough to keep that file out
 * of the "no report lists it" notice.
 */
export function changedWords(report: string): string[] {
  let last: RegExpExecArray | undefined
  for (const match of report.matchAll(new RegExp(LABEL('CHANGED').source, 'gim'))) last = match
  if (last === undefined) return []
  const block = fieldBlock(LABEL('CHANGED'), report.slice(last.index), REPORT_LABEL) ?? ''
  return [...new Set(block.split(/[\s,]+/).map(clean).filter(token => token.length > 0 && token.length <= 200 && PATH_CHARS.test(token)))]
}

function globToRegex(glob: string): RegExp {
  let source = ''
  for (let index = 0; index < glob.length; index++) {
    const char = glob[index]!
    if (char === '*') {
      if (glob[index + 1] === '*') {
        source += '.*'
        index += glob[index + 2] === '/' ? 2 : 1
      } else source += '[^/]*'
    } else source += char.replace(/[.+?^${}()|[\]\\]/g, '\\$&')
  }
  return new RegExp(`^${source}$`)
}

function matches(path: string, pattern: string): boolean {
  const bare = pattern.replace(/\/+$/, '')
  if (bare.includes('*')) {
    // `*.md` names files anywhere; `src/*.ts` names them where it says.
    return globToRegex(bare).test(path) || (!bare.includes('/') && globToRegex(bare).test(path.split('/').at(-1) ?? ''))
  }
  return path === bare || path.startsWith(`${bare}/`)
}

/** A reported or scoped path, relative to `base` when it sits under it. */
export function normalizePath(path: string, cwd?: string, base?: string): string {
  const posix = (value: string): string => value.split(sep).join('/').replace(/^\.\//, '')
  if (cwd === undefined) return posix(path)
  const absolute = isAbsolute(path) ? path : resolve(cwd, path)
  const rel = relative(base ?? cwd, absolute)
  return rel.startsWith('..') ? posix(path) : posix(rel)
}

export function inScope(path: string, rule: ScopeRule): boolean {
  if (rule.readOnly) return false
  if (rule.deny.some(pattern => matches(path, pattern))) return false
  return rule.allow.some(pattern => matches(path, pattern))
}

/** The fixed part of a path or glob: `src/a` for `src/a/**`, `` for `*.md`. */
const literal = (pattern: string): string => {
  const star = pattern.indexOf('*')
  const head = star < 0 ? pattern : pattern.slice(0, star)
  return (star < 0 ? head : head.slice(0, head.lastIndexOf('/') + 1)).replace(/\/+$/, '')
}

const under = (path: string, dir: string): boolean => dir === '' || path === dir || path.startsWith(`${dir}/`)

/**
 * A token that names a path beyond doubt: it has an extension, a glob or a
 * trailing slash, or it exists. `parseScope` takes any word with a slash for a
 * path, which is right for a notice and wrong for a refusal: a brief that said
 * "Read/write only src/shipping.js; read the plan/contract" was refused as
 * writing `Read/write` and `plan/contract` (2026-12-01).
 */
const certain = (pattern: string, cwd: string | undefined): boolean =>
  pattern.includes('*') || pattern.endsWith('/') || /\.[A-Za-z]\w{0,7}$/.test(pattern) || /^\.[\w-]+/.test(pattern) || BARE_FILES.test(pattern)
  || (cwd !== undefined && existsSync(resolve(cwd, pattern)))

/** The part of a scope that can be acted on: only what is certainly a path. */
export function firm(rule: ScopeRule, cwd?: string): ScopeRule {
  return { readOnly: rule.readOnly, allow: rule.allow.filter(pattern => certain(pattern, cwd)), deny: rule.deny.filter(pattern => certain(pattern, cwd)) }
}

/**
 * Paths of `inner` that `outer` does not cover: a follow-up may write only
 * where its plan task may. A glob is judged by its fixed part. Words that only
 * look like paths are left out on both sides, and a scope with no certain
 * path in it is not judged.
 */
export function outside(inner: ScopeRule, outer: ScopeRule, cwd?: string): string[] {
  if (inner.readOnly) return []
  const [mine, theirs] = [firm(inner, cwd), firm(outer, cwd)]
  if (theirs.allow.length === 0) return []
  return mine.allow.filter(pattern => {
    const fixed = literal(pattern)
    return fixed === '' ? !theirs.allow.some(allowed => literal(allowed) === '') : !inScope(fixed, theirs)
  })
}

/** Two write scopes that can name the same file: two writers there must not run at once. */
export function scopesOverlap(first: ScopeRule | undefined, second: ScopeRule | undefined, cwd?: string): boolean {
  if (first === undefined || second === undefined || first.readOnly || second.readOnly) return false
  const [a, b] = [firm(first, cwd), firm(second, cwd)]
  const free = (rule: ScopeRule, path: string): boolean => path !== '' && rule.deny.some(pattern => matches(path, pattern))
  return a.allow.some(left => b.allow.some(right => {
    const [x, y] = [literal(left), literal(right)]
    // A bare glob (`*.md`) names files anywhere: it meets every other scope but one for another extension.
    if (x === '' || y === '') {
      const ext = (pattern: string): string | undefined => /\.[A-Za-z]\w*$/.exec(pattern)?.[0]
      return ext(left) === undefined || ext(right) === undefined || ext(left) === ext(right)
    }
    if (!under(x, y) && !under(y, x)) return false
    return !free(a, y) && !free(b, x)
  }))
}

export interface ScopedChild {
  readonly role: string
  readonly label: string
  readonly scope?: ScopeRule
  /** Undefined: the report had no CHANGED line. */
  readonly changed?: readonly string[]
  /** Every word of that line: see {@link changedWords}. */
  readonly words?: readonly string[]
  /** The agent's team name. */
  readonly name?: string
  /** The handoff status, and whether the report had a CHECKS line. */
  readonly status?: string
  readonly checks?: boolean
}

const LIST_CAP = 8
const list = (paths: readonly string[]): string => paths.length <= LIST_CAP ? paths.join(', ') : `${paths.slice(0, LIST_CAP).join(', ')} (+${paths.length - LIST_CAP} more)`
const who = (child: ScopedChild): string => `${child.name ?? child.role} · ${child.label}`

/** Roles whose work is proved by a check that was run. */
const CHECKED_ROLES = new Set(['worker', 'tester'])

/**
 * Reports that say `done` and name no check. A lead that got one reran a 45 s
 * suite itself (2026-12-01); the child still had the numbers.
 */
export function checkFindings(children: readonly ScopedChild[]): string[] {
  return children
    .filter(child => CHECKED_ROLES.has(child.role) && child.status === 'done' && child.checks !== true)
    .map(child => `${who(child)} reported STATUS: done with no CHECKS line: ask it for each command and its counts with \`send_message\`; it still has them. Do not rerun the checks yourself`)
}

/**
 * What the reports of one wave say against their briefs. `cwd` and `base`
 * bring absolute and relative spellings of one file together.
 */
export function reportFindings(children: readonly ScopedChild[], cwd?: string, base?: string): string[] {
  const findings: string[] = []
  const writers = new Map<string, string[]>()
  for (const child of children) {
    if (child.changed === undefined) continue
    const changed = child.changed.map(path => normalizePath(path, cwd, base))
    for (const path of changed) writers.set(path, [...(writers.get(path) ?? []), who(child)])
    if (child.scope === undefined || changed.length === 0) continue
    const rule: ScopeRule = { readOnly: child.scope.readOnly, allow: child.scope.allow.map(path => normalizePath(path, cwd, base)), deny: child.scope.deny.map(path => normalizePath(path, cwd, base)) }
    const outside = changed.filter(path => !inScope(path, rule))
    if (outside.length === 0) continue
    findings.push(rule.readOnly
      ? `${who(child)} had a read-only Scope and reports changes: ${list(outside)}`
      : `${who(child)} reports changes outside its Scope: ${list(outside)}`)
  }
  for (const [path, names] of writers) {
    const distinct = [...new Set(names)]
    if (distinct.length > 1) findings.push(`${path} was changed by ${distinct.join(' and ')}: check that neither overwrote the other`)
  }
  return findings
}

/** Files the working tree shows changed in the wave that no report names. */
export function unreported(actual: readonly string[], children: readonly ScopedChild[], cwd?: string, base?: string): string[] {
  const reported = new Set(children.flatMap(child => [...(child.changed ?? []), ...(child.words ?? [])].map(path => normalizePath(path, cwd, base))))
  // The plan, the board and the contract under .dsh are the lead's own writes.
  return actual.filter(path => !reported.has(path) && !path.startsWith('.dsh/') && !path.includes('/.dsh/'))
}

export function scopeLines(findings: readonly string[]): string[] {
  return findings.length === 0 ? [] : ['Report check (reports against briefs):', ...findings.map(finding => `- ⚠ ${finding}`)]
}

export function treeNotice(paths: readonly string[], silent: readonly ScopedChild[]): string {
  return [
    `Team notice: the working tree changed in ${paths.length} ${paths.length === 1 ? 'file' : 'files'} during the last wave that no handoff report lists under CHANGED: ${list(paths)}`,
    silent.length === 0
      ? 'They may be yours, the user\'s, or a child\'s that did not say. Check the diff of each before you build on it.'
      : `${silent.map(who).join(', ')} sent no CHANGED line. Check the diff of each file before you build on it.`,
  ].join('\n')
}
