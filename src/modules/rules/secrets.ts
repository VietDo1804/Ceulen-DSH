/**
 * Secret-file guard: a tool call that names a credentials file is held until
 * the user allows that file.
 *
 * The sandbox governs writes, so nothing else stops an agent from reading
 * `.env`, `~/.ssh/id_ed25519` or the harness's own key store and carrying the
 * contents into the conversation and the provider's logs. This guard reads the
 * path a call names — the file tools' path arguments, the files of a patch,
 * the words of a shell command — and answers a match with a refusal that tells
 * the model to ask.
 *
 * A file is allowed in a session when the user named it: in their own request,
 * or by picking "Allow" on an `ask_user_question` that names it. A session
 * inherits what its parents were allowed. A subagent's brief is written by a
 * model and allows nothing; a session the user forked or rewound is theirs,
 * and their words count there.
 *
 * A search that names no file is not held, since most of them never touch a
 * secret; the lines it prints from a credentials file are taken out of its
 * result instead (`redactSearchResult`).
 *
 * Limit: this is a lexical scan. A path built at run time, or a program that
 * prints a file without saying which, still reads a secret unseen. The shell
 * reading follows quotes, `$(…)`, backticks and redirects, and knows the
 * common names a glob can expand to; it does not expand variables or braces.
 */
import { asRecord } from '../../core/tools.js'

export interface SecretHit {
  /** The path as the call wrote it. */
  readonly path: string
  /** What the user's words must contain to allow it. */
  readonly needle: string
  readonly label: string
}

/** `.env.example` and its kin hold placeholders, not secrets. */
const ENV_PLACEHOLDER = /\.(?:example|sample|template|tpl|dist|defaults?|schema)$/i
const NAMED_FILES: ReadonlyMap<string, string> = new Map([
  ['.envrc', 'environment file'],
  ['.npmrc', 'npm login'],
  ['.netrc', 'saved logins'],
  ['.pypirc', 'PyPI login'],
  ['.git-credentials', 'git logins'],
  ['.pgpass', 'database passwords'],
  ['.credentials.yaml', 'credential store'],
  ['.credentials.yml', 'credential store'],
  ['.credentials.json', 'credential store'],
])
const PRIVATE_KEY = /^id_(?:rsa|dsa|ecdsa|ed25519)(?:[_-][\w-]+)?$/
/** Files under `~/.ssh` that hold nothing private. */
const SSH_PUBLIC = /^(?:known_hosts(?:\.old)?|config|authorized_keys)$|\.pub$/
const GCLOUD_SECRET = /^(?:credentials\.db|access_tokens\.db|application_default_credentials\.json)$/

/** Names a glob is tried on: a pattern that can expand to one of them names a secret. */
const GLOB_TARGETS = ['.env', '.env.local', '.env.production', '.envrc', '.npmrc', '.netrc', '.pypirc', '.git-credentials', '.pgpass', '.credentials.yaml', '.credentials.yml', '.credentials.json', 'id_rsa', 'id_ed25519', 'id_ecdsa', 'id_dsa'] as const

/** The credentials file name a shell glob can expand to (`.env*`, `.e??`, `id_r*`). */
function globTarget(base: string): string | undefined {
  if (!/[*?[]/.test(base)) return undefined
  const literal = /^[^*?[]*/.exec(base)?.[0] ?? ''
  // A glob reaches a dotfile only when it starts with the dot, and a pattern as open as `*` or `i*` names nothing.
  if (literal.length < 2 && !base.startsWith('.')) return undefined
  let source = ''
  for (let index = 0; index < base.length; index++) {
    const char = base[index]!
    const close = char === '[' ? base.indexOf(']', index + 2) : -1
    if (char === '*') source += '.*'
    else if (char === '?') source += '.'
    else if (close !== -1) {
      const body = base.slice(index + 1, close)
      source += `[${body.startsWith('!') ? `^${body.slice(1)}` : body}]`
      index = close
    } else source += char.replace(/[.+^${}()|[\]\\]/g, '\\$&')
  }
  try {
    const pattern = new RegExp(`^${source}$`)
    return GLOB_TARGETS.find(name => pattern.test(name))
  } catch {
    return undefined
  }
}

/** The credentials file a path names, if any. */
export function secretOf(raw: string): SecretHit | undefined {
  const path = raw.trim().replace(/^file:\/\//, '').replace(/[,;:)\]]+$/, '')
  if (path.length === 0 || path.length > 1_000) return undefined
  // A backslash is an escape in a shell word or a pattern (`\\.env`), not a separator.
  const segments = path.split(/\/+/).filter(segment => segment.length > 0)
  const base = segments.at(-1)
  if (base === undefined) return undefined
  const hit = (needle: string, label: string): SecretHit => ({ path, needle, label })
  const after = (dir: string): string[] | undefined => {
    const index = segments.lastIndexOf(dir)
    return index === -1 ? undefined : segments.slice(index + 1)
  }

  // A glob is judged by what it can expand to, further down: `.env.ex*` reaches only the placeholder.
  if (/^\.env(?:\..+)?$/.test(base) && !/[*?[]/.test(base) && !ENV_PLACEHOLDER.test(base)) return hit(base, 'environment file')
  const named = NAMED_FILES.get(base)
  if (named !== undefined) return hit(base, named)
  if (PRIVATE_KEY.test(base)) return hit(base, 'private key')
  const expands = globTarget(base)
  const expanded = expands === undefined ? undefined : secretOf(expands)
  if (expanded !== undefined) return hit(expanded.needle, expanded.label)

  const ssh = after('.ssh')
  if (ssh !== undefined && !(ssh.length === 1 && SSH_PUBLIC.test(ssh[0]!))) return hit('.ssh', 'SSH keys')
  if (after('.gnupg') !== undefined) return hit('.gnupg', 'GPG keys')
  const aws = after('.aws')
  if (aws !== undefined && /^(?:credentials|sso|cli)$/.test(aws[0] ?? '')) return hit('.aws', 'AWS credentials')
  const kube = after('.kube')
  if (kube !== undefined && kube[0] === 'config') return hit('.kube', 'Kubernetes credentials')
  const docker = after('.docker')
  if (docker !== undefined && docker[0] === 'config.json') return hit('.docker', 'Docker logins')
  const gcloud = after('gcloud')
  if (gcloud !== undefined && (gcloud[0] === 'legacy_credentials' || GCLOUD_SECRET.test(gcloud.at(-1) ?? ''))) return hit('gcloud', 'Google Cloud credentials')
  const gh = after('gh')
  if (gh !== undefined && gh[0] === 'hosts.yml') return hit('hosts.yml', 'GitHub login')
  const codex = after('.codex')
  if (codex !== undefined && codex[0] === 'auth.json') return hit('auth.json', 'Codex login')
  return undefined
}

/** A heredoc body is file content being written, not paths being read. */
function withoutHeredocs(command: string): string {
  return command.replace(/<<-?\s*(['"]?)([A-Za-z_]\w*)\1[^\n]*\n[\s\S]*?\n[ \t]*\2[ \t]*(?=\n|$)/g, ' ')
}

/** Shells whose `-c` argument is a command of its own. */
const NESTED_SHELL = /^(?:ba|z|da|k)?sh$|^eval$/
/** Words that come before the program of a simple command. */
const COMMAND_PREFIX: ReadonlySet<string> = new Set(['sudo', 'doas', 'env', 'command', 'exec', 'time', 'nohup', 'nice', 'xargs', 'if', 'then', 'else', 'elif', 'do', 'while', 'until', '!', '{'])
/** Programs that say whether a file exists or what it is, and never print its contents. */
const METADATA_ONLY: ReadonlySet<string> = new Set(['ls', 'll', 'test', '[', '[[', 'stat', 'file', 'du', 'wc', 'realpath', 'readlink', 'basename', 'dirname', 'touch', 'mkdir', 'chmod', 'chown', 'which', 'type', 'cd', 'pushd', 'echo', 'printf'])
/** Programs whose first argument is a pattern to look for, not a file. */
const PATTERN_FIRST: ReadonlySet<string> = new Set(['grep', 'egrep', 'fgrep', 'rg', 'ag', 'ack'])
/** Programs whose arguments are files, so a quoted argument with a space in it is a path, not a sentence. */
const FILE_READERS: ReadonlySet<string> = new Set(['cat', 'head', 'tail', 'less', 'more', 'bat', 'nl', 'tac', 'source', '.', 'cp', 'mv', 'scp', 'base64', 'xxd', 'od', 'strings', 'sort', 'cut', 'tee', 'diff', 'cmp', 'open', 'vim', 'vi', 'nano', 'code'])
/** How a quoted word with a space in it starts when it is a path. */
const PATH_START = /^(?:~|\.{0,2}\/|\$[A-Za-z_{])/

/** The commands a shell runs inside a word: the bodies of `$(…)` and of backticks. */
function substitutions(word: string): string[] {
  const found: string[] = []
  for (let index = 0; index < word.length; index++) {
    if (word[index] === '`') {
      const close = word.indexOf('`', index + 1)
      const end = close === -1 ? word.length : close
      found.push(word.slice(index + 1, end))
      index = end
    } else if (word[index] === '$' && word[index + 1] === '(') {
      let depth = 1
      let end = index + 2
      for (; end < word.length; end++) {
        if (word[end] === '(') depth++
        else if (word[end] === ')' && --depth === 0) break
      }
      found.push(word.slice(index + 2, end))
      index = end
    }
  }
  return found
}

interface CommandState {
  /** The program of the simple command being read; undefined before its first word. */
  program: string | undefined
  patternTaken: boolean
  patternNext: boolean
  shell: boolean
}

/**
 * The words of a shell command that name a file it reads or writes. Left out:
 * a quoted sentence (a commit message); the arguments of a program that only
 * reports on a file (`ls`, `test -f`, `stat`); and the pattern of a grep.
 * Kept whatever the program: the target of a redirect, and the files named
 * by a command inside `$(…)`, backticks or the script of a nested `sh -c`.
 */
export function shellWords(command: string, depth = 0): string[] {
  const text = withoutHeredocs(command)
  const words: string[] = []
  let word = ''
  let quoted = false
  let prose = false
  /** The word has a double-quoted part: the shell still runs what it substitutes. */
  let substituted = false
  let previous = ''
  /** The next word is what a `<` or `>` reads or writes. */
  let redirect = false
  /** The next word follows `>&`: a descriptor number, or a file. */
  let descriptor = false
  let state: CommandState = { program: undefined, patternTaken: false, patternNext: false, shell: false }
  /** The commands a `(` or a backtick interrupted, to go back to at its close. */
  const outer: CommandState[] = []
  let ticked = false
  const endCommand = (): void => {
    state = { program: undefined, patternTaken: false, patternNext: false, shell: false }
    redirect = false
    descriptor = false
  }
  const flush = (): void => {
    if (word.length === 0 && !quoted) return
    const current = word
    const wasQuoted = quoted
    const wasProse = prose
    const wasSubstituted = substituted
    const target = redirect || descriptor
    const number = descriptor && /^\d*-?$/.test(current)
    word = ''
    quoted = false
    prose = false
    substituted = false
    redirect = false
    descriptor = false
    if (wasSubstituted && depth < 3) for (const inner of substitutions(current)) words.push(...shellWords(inner, depth + 1))
    if (target) {
      // What a redirect reads or overwrites is a file, whatever the program is.
      if (!number) words.push(current)
      return
    }
    const { program } = state
    const script = wasQuoted && depth < 2 && ((state.shell && /^-[a-z]*c$/.test(previous)) || previous === 'eval')
    if (script) words.push(...shellWords(current, depth + 1))
    if (wasProse) {
      // A quoted sentence in a grep's pattern slot is its pattern.
      if (program !== undefined && PATTERN_FIRST.has(program) && !state.patternTaken) state.patternTaken = true
      // `cat "/home/me/My Project/.env"`: a path with a space, not a sentence.
      else if (!script && program !== undefined && !METADATA_ONLY.has(program) && (FILE_READERS.has(program) || PATH_START.test(current))) words.push(current)
      state.patternNext = false
      previous = current
      return
    }
    previous = current
    if (script) return
    // `--env-file=.env`, `FOO=$(cat .env)`: the path sits after the `=`.
    const parts = current.split('=').filter(part => part.length > 0)
    if (program === undefined) {
      if (/^[A-Za-z_]\w*=/.test(current)) {
        words.push(...parts.slice(1))
        return
      }
      const base = current.split('/').at(-1) ?? current
      if (COMMAND_PREFIX.has(base)) return
      state.program = base
      if (NESTED_SHELL.test(base)) state.shell = true
      return
    }
    if (METADATA_ONLY.has(program)) return
    if (PATTERN_FIRST.has(program)) {
      if (current.startsWith('-')) {
        if (current === '-e' || current === '--regexp') state.patternNext = true
        else if (/^(?:-e|--regexp=)/.test(current)) state.patternTaken = true
        else words.push(...parts.slice(1))
        return
      }
      if (state.patternNext || !state.patternTaken) {
        state.patternNext = false
        state.patternTaken = true
        return
      }
    }
    words.push(...parts)
  }
  for (let index = 0; index < text.length; index++) {
    const char = text[index]!
    if (char === '"' || char === "'") {
      const end = text.indexOf(char, index + 1)
      const inner = text.slice(index + 1, end === -1 ? text.length : end)
      quoted = true
      if (char === '"') substituted = true
      if (/\s/.test(inner)) prose = true
      word += inner
      index = end === -1 ? text.length : end
      continue
    }
    if (/[\s;|&<>()`]/.test(char)) {
      const before = text[index - 1]
      flush()
      if (char === '<' || char === '>') redirect = true
      // `2>&1`, `>&2`: what follows is a descriptor, and the command goes on.
      else if (char === '&' && (before === '>' || before === '<')) {
        redirect = false
        descriptor = true
      } else if (char === '|' && before === '>') {
        // `>|` is a redirect that overrides noclobber, not a pipe.
      } else if (char === '(') {
        outer.push(state)
        endCommand()
      } else if (char === ')') {
        const back = outer.pop()
        if (back === undefined) endCommand()
        else state = back
      } else if (char === '`') {
        if (ticked) {
          const back = outer.pop()
          if (back === undefined) endCommand()
          else state = back
        } else {
          outer.push(state)
          endCommand()
        }
        ticked = !ticked
      } else if (/[;|&\n]/.test(char)) endCommand()
      continue
    }
    if (char === '\\' && index + 1 < text.length) {
      word += text[index + 1]
      index++
      continue
    }
    word += char
  }
  flush()
  return words
}

/** Files a V4A patch touches (`*** Update File: path`), or a unified diff's. */
function patchPaths(patch: string): string[] {
  const paths: string[] = []
  for (const match of patch.matchAll(/^\*\*\* (?:Add|Update|Delete) File: (.+)$|^\*\*\* Move to: (.+)$|^(?:---|\+\+\+) [ab]\/(.+)$/gm)) {
    const path = (match[1] ?? match[2] ?? match[3] ?? '').trim()
    if (path.length > 0) paths.push(path)
  }
  return paths
}

/** Argument names that carry a path on the file tools and their look-alikes. */
const PATH_KEYS = ['file_path', 'filePath', 'path', 'paths', 'file', 'files', 'include'] as const
/** `glob` returns names, never contents. */
const NAME_ONLY_TOOLS: ReadonlySet<string> = new Set(['glob'])
const SHELL_TOOLS: ReadonlySet<string> = new Set(['bash', 'pwsh'])

/** Every path a call names, as far as its arguments say. */
export function callPaths(tool: string, args: unknown): string[] {
  if (NAME_ONLY_TOOLS.has(tool)) return []
  const record = asRecord(args)
  if (SHELL_TOOLS.has(tool)) return typeof record.command === 'string' ? shellWords(record.command) : []
  if (tool === 'apply_patch') {
    const patch = typeof record.patch === 'string' ? record.patch : typeof record.input === 'string' ? record.input : ''
    return patchPaths(patch)
  }
  const paths: string[] = []
  for (const key of PATH_KEYS) {
    const value = record[key]
    if (typeof value === 'string') paths.push(value)
    else if (Array.isArray(value)) for (const item of value) if (typeof item === 'string') paths.push(item)
  }
  return paths
}

/** The first credentials file a call names. */
export function secretInCall(tool: string, args: unknown): SecretHit | undefined {
  for (const path of callPaths(tool, args)) {
    const hit = secretOf(path)
    if (hit !== undefined) return hit
  }
  return undefined
}

const escapeRegex = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Where `needle` stands as a name of its own in `text`: `.env` in "read .env", not in ".env.example" or "my.env". */
function mentionAt(text: string, needle: string): number {
  return new RegExp(`(?<![\\w.-])${escapeRegex(needle)}(?![\\w-])(?!\\.\\w)`).exec(text)?.index ?? -1
}

export function mentions(text: string, needle: string): boolean {
  return mentionAt(text, needle) !== -1
}

/** Words that turn "read .env" into its opposite, in English and Vietnamese. */
const NEGATION = /(?<![\p{L}])(?:don'?t|do not|does not|doesn'?t|never|not|no|without|avoid|except|skip|leave|ignore|đừng|không|chớ|cấm|trừ)(?![\p{L}])/iu

/**
 * The user's words allow a file when they name it and do not say to keep away
 * from it: "read .env and check the port" allows, "do not touch .env" does
 * not. A sentence that negates anything before the name is read as a no, so
 * the doubt ends in a question to the user, not in a read.
 */
export function permits(text: string, needle: string): boolean {
  for (const clause of text.split(/[.!?;]\s+|\n+/)) {
    const at = mentionAt(clause, needle)
    if (at !== -1 && !NEGATION.test(clause.slice(0, at))) return true
  }
  return false
}

/** The secret files a question names, by needle. */
export function needlesIn(text: string): string[] {
  const needles = new Set<string>()
  for (const word of text.split(/[\s"'`()<>,;]+/)) {
    const hit = secretOf(word.replace(/[?.!]+$/, ''))
    if (hit !== undefined) needles.add(hit.needle)
  }
  return [...needles]
}

/** An option that says allow in so many words. */
const ALLOW = /^\s*(?:allow|cho phép)(?![\p{L}])/iu
/** A plain yes: an allowance only when the question asked for access. */
const YES = /^\s*(?:yes|ok(?:ay)?|sure|go ahead|đồng ý|được)(?![\p{L}])/iu
/** A question that asks to see a file, not what to do about it. */
const ACCESS_QUESTION = /(?<![\p{L}])(?:allow|permission|permit|access|read|open|view|cat|print|cho phép|đọc|mở|xem|truy cập)(?![\p{L}])/iu

interface AskArgs {
  questions?: Array<{ id?: unknown; question?: unknown }>
  question?: unknown
}

interface AskValue {
  answers?: Array<{ id?: unknown; selected?: unknown; custom?: unknown }>
}

/**
 * Needles the user allowed in one `ask_user_question` round. The question
 * names the file and asks for access to it, and every picked option (or the
 * typed answer) says allow or yes. A question that does not read as a request
 * for access ("Should I add .env to .gitignore?") allows nothing on a yes; on
 * an option named Allow it allows a file only when a call on that file is
 * waiting (`pending`).
 */
export function allowedByAnswer(args: unknown, value: unknown, pending: (needle: string) => boolean = () => false): string[] {
  const asked = args as AskArgs | undefined
  const questions = Array.isArray(asked?.questions) ? asked.questions : typeof asked?.question === 'string' ? [{ question: asked.question }] : []
  const answers = Array.isArray((value as AskValue | undefined)?.answers) ? (value as AskValue).answers! : []
  const allowed: string[] = []
  questions.forEach((question, index) => {
    if (typeof question?.question !== 'string') return
    const answer = (question.id === undefined ? undefined : answers.find(item => item?.id === question.id)) ?? answers[index]
    if (answer === undefined) return
    const picked = Array.isArray(answer.selected) ? answer.selected.filter((item): item is string => typeof item === 'string') : []
    const typed = typeof answer.custom === 'string' && answer.custom.trim().length > 0 ? [answer.custom] : []
    const said = [...picked, ...typed]
    if (said.length === 0 || !said.every(item => ALLOW.test(item) || YES.test(item))) return
    const access = ACCESS_QUESTION.test(question.question)
    const explicit = said.every(item => ALLOW.test(item))
    allowed.push(...needlesIn(question.question).filter(needle => access || (explicit && pending(needle))))
  })
  return allowed
}

/** What the user allowed, per session, with delegated sessions reading their parents'. */
export class SecretGrants {
  private readonly requests = new Map<string, string>()
  private readonly grants = new Map<string, Set<string>>()
  private readonly parents = new Map<string, string>()
  private readonly subagents = new Set<string>()
  /** Files a call was held on, per session, with the sessions above it. */
  private readonly holds = new Map<string, Set<string>>()

  /**
   * Record where a session comes from. `origin` is the session header's:
   * `subagent` for a delegated child. A headless child started by the herdr
   * runner is a process of its own whose "user" is the lead's brief.
   */
  parent(id: string, parent: string | undefined, origin?: string): void {
    if (parent !== undefined && parent !== id) this.parents.set(id, parent)
    if (origin === 'subagent' || process.env.CEULEN_DELEGATED === '1') this.subagents.add(id)
  }

  /**
   * The user's own message in a session they talk to. A file it names is
   * allowed from here on in the session; one it says to keep away from is
   * closed again.
   */
  request(id: string, text: string): void {
    this.requests.set(id, text)
    const named = needlesIn(text)
    this.grant(id, named.filter(needle => permits(text, needle)))
    const set = this.grants.get(id)
    if (set !== undefined) for (const needle of named) if (!permits(text, needle)) set.delete(needle)
  }

  /** A call on this file was held: a question about it is now a question of access. */
  hold(id: string, needle: string): void {
    const seen = new Set<string>()
    for (let current: string | undefined = id; current !== undefined && !seen.has(current); current = this.parents.get(current)) {
      seen.add(current)
      const set = this.holds.get(current) ?? new Set<string>()
      set.add(needle)
      this.holds.set(current, set)
    }
  }

  pending(id: string, needle: string): boolean {
    return this.holds.get(id)?.has(needle) === true
  }

  grant(id: string, needles: readonly string[]): void {
    if (needles.length === 0) return
    const set = this.grants.get(id) ?? new Set<string>()
    for (const needle of needles) set.add(needle)
    this.grants.set(id, set)
  }

  allowed(id: string, needle: string): boolean {
    const seen = new Set<string>()
    for (let current: string | undefined = id; current !== undefined && !seen.has(current); current = this.parents.get(current)) {
      seen.add(current)
      if (this.grants.get(current)?.has(needle) === true) return true
      // A name `needlesIn` does not split out of the message ("my gcloud login") is found here.
      const request = this.requests.get(current)
      if (request !== undefined && permits(request, needle)) {
        this.grant(current, [needle])
        return true
      }
    }
    return false
  }

  delegated(id: string): boolean {
    return this.subagents.has(id)
  }

  forget(id: string): void {
    this.requests.delete(id)
    this.grants.delete(id)
    this.parents.delete(id)
    this.subagents.delete(id)
    this.holds.delete(id)
  }
}

/** What a search prints instead of a line it found inside a credentials file. */
export function heldLine(hit: SecretHit): string {
  return `[line not shown: it is in a credentials file. If the task needs it, ask the user to allow \`${hit.needle}\` with ask_user_question (options "Allow" and "Deny").]`
}

/** `path:12:content` and `path:content`, as grep and ripgrep print a match. */
const GREP_LINE = /^([^\s:]+)(?::\d+)?:(.+)$/
/** `path-12-content`: a context line around a match (`grep -C`). */
const CONTEXT_MARK = /-\d+-/g

/** The path a search output line starts with and where its content begins, when that path is a secret. */
function secretLine(line: string): { hit: SecretHit; at: number } | undefined {
  const match = GREP_LINE.exec(line)
  if (match !== null) {
    const hit = secretOf(match[1]!)
    if (hit !== undefined) return { hit, at: line.length - match[2]!.length }
  }
  // A path may hold a hyphen itself, so every `-12-` is a candidate split.
  for (const mark of line.matchAll(CONTEXT_MARK)) {
    const path = line.slice(0, mark.index)
    if (/\s/.test(path)) break
    const hit = secretOf(path)
    if (hit !== undefined) return { hit, at: mark.index + mark[0].length }
  }
  return undefined
}

function redactText(text: string, allowed: (needle: string) => boolean, tally: { count: number }): string {
  if (!/[:-]/.test(text)) return text
  return text.split('\n').map(line => {
    const found = secretLine(line)
    if (found === undefined || allowed(found.hit.needle) || line.length === found.at) return line
    tally.count += 1
    return `${line.slice(0, found.at)}${heldLine(found.hit)}`
  }).join('\n')
}

/** Keys under which a search result carries the text of a matched line. */
const LINE_KEYS = ['line', 'text', 'content', 'preview', 'match'] as const

function redactNode(node: unknown, allowed: (needle: string) => boolean, tally: { count: number }, depth: number): unknown {
  if (depth > 6) return node
  if (typeof node === 'string') return redactText(node, allowed, tally)
  if (Array.isArray(node)) return node.map(item => redactNode(item, allowed, tally, depth + 1))
  if (typeof node !== 'object' || node === null) return node
  const record = node as Record<string, unknown>
  const path = typeof record.path === 'string' ? record.path : typeof record.file === 'string' ? record.file : undefined
  const hit = path === undefined ? undefined : secretOf(path)
  const held = hit !== undefined && !allowed(hit.needle)
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(record)) {
    if (held && typeof value === 'string' && (LINE_KEYS as readonly string[]).includes(key)) {
      tally.count += 1
      out[key] = heldLine(hit)
    } else if (held && key === 'lines' && Array.isArray(value)) {
      tally.count += value.length
      out[key] = value.map(item => (typeof item === 'string' ? heldLine(hit) : typeof item === 'object' && item !== null ? { ...item, ...(typeof (item as { text?: unknown }).text === 'string' ? { text: heldLine(hit) } : {}), ...(typeof (item as { line?: unknown }).line === 'string' ? { line: heldLine(hit) } : {}) } : item))
    } else out[key] = redactNode(value, allowed, tally, depth + 1)
  }
  return out
}

/** Tools whose result is the matches of a search across files. */
const SEARCH_TOOLS: ReadonlySet<string> = new Set(['grep', 'bash', 'pwsh'])

/**
 * A search that names no file can still land in one: `grep token .` prints
 * the line of `.env` that holds it. This takes such lines out of a search
 * result after the tool ran, for files the user has not allowed. Returns the
 * result to use instead and how many lines were held, or undefined when the
 * result has none.
 */
export function redactSearchResult(tool: string, result: { value?: unknown; content?: unknown }, allowed: (needle: string) => boolean): { value?: unknown; content?: unknown; count: number } | undefined {
  if (!SEARCH_TOOLS.has(tool)) return undefined
  const tally = { count: 0 }
  if (result.value !== undefined && result.value !== null) {
    const value = redactNode(result.value, allowed, tally, 0)
    return tally.count === 0 ? undefined : { value, count: tally.count }
  }
  if (!Array.isArray(result.content)) return undefined
  // A rendered result: the same lines, as text.
  const content = result.content.map(block => (typeof block === 'object' && block !== null && (block as { type?: unknown }).type === 'text' && typeof (block as { text?: unknown }).text === 'string'
    ? { ...block, text: redactText((block as { text: string }).text, allowed, tally) }
    : block))
  return tally.count === 0 ? undefined : { content, count: tally.count }
}

export function secretDenyReason(tool: string, hit: SecretHit, delegated: boolean): string {
  return [
    `Secret-file guard: \`${hit.path}\` holds credentials (${hit.label}). This ${tool} call was not run, so its contents stay out of the conversation and the model provider's logs.`,
    delegated
      ? 'Only the user can allow it, and you cannot ask them: report this to your lead and go on without the file. Do not reach the contents another way.'
      // Seen live: a model read "ask" as an approval prompt, which its session had switched off, and gave up.
      : `Next step, if the task needs the file: call ask_user_question now, with a question that names \`${hit.needle}\` and the two options "Allow" and "Deny". That is a question to the user, not an approval prompt, so it works under every approval policy. After "Allow", send this same call again and it runs. Do not reach the contents another way (another tool, a script, a copy).`,
    'If the task does not need the values: an `.env.example`, the variable names in the code, or `test -f` usually answer it.',
    'Setting: `rules.secrets` = "audit" (log only) or "off" in /ceulen-config → Context → Rules.',
  ].join('\n')
}
