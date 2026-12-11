import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { PluginContext } from '../../core/types.js'
import { packageFile } from '../../core/paths.js'
import { logLine } from '../../core/log.js'
import { isModuleEnabled, loadSettingsSync } from '../../core/settings.js'

export const name = 'ceulen-skills'
export const inject = ['skills']

/**
 * The module whose tools a bundled skill teaches. With that module disabled
 * the tools do not exist, so the skill stays out of the catalog. Kept here and
 * not in the skill files: most of them are verbatim upstream copies.
 */
const OWNER: Readonly<Record<string, string>> = {
  a2a: 'a2a',
  cron: 'cron',
  evo: 'evo',
  munin: 'munin',
  notebooklm: 'notebooklm',
  web: 'web',
  'ux-capture': 'ux',
  'ux-design': 'ux',
  'ux-presets': 'ux',
  'ux-routing': 'ux',
  ponytail: 'ponytail',
  'ponytail-audit': 'ponytail',
  'ponytail-debt': 'ponytail',
  'ponytail-gain': 'ponytail',
  'ponytail-help': 'ponytail',
  'ponytail-review': 'ponytail',
  review: 'subagent',
  'contract-first': 'subagent',
}

/**
 * Skills the user starts and the model does not pick by itself. In 209
 * sessions (2026-11-27 to 12-10) the model never loaded a2a, cron, evo,
 * notebooklm, ponytail-audit or ponytail-debt, and each cost a catalog line in
 * every request. `ponytail` is the text the ponytail prompt section already
 * holds: 42 loads in that time were a second copy.
 */
const USER_ONLY: ReadonlySet<string> = new Set(['a2a', 'cron', 'evo', 'notebooklm', 'ponytail', 'ponytail-audit', 'ponytail-debt'])

interface Frontmatter {
  meta: Record<string, string>
  body: string
}

function parseFrontmatter(text: string): Frontmatter {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text)
  if (match === null) return { meta: {}, body: text }
  const meta: Record<string, string> = {}
  let key: string | undefined
  let mode: '>' | '|' | undefined
  let buffer: string[] = []
  const flush = () => {
    if (key !== undefined) meta[key] = mode === '|' ? buffer.join('\n') : buffer.join(' ').replace(/\s+/g, ' ').trim()
    key = undefined
    mode = undefined
    buffer = []
  }
  for (const line of match[1]!.split(/\r?\n/)) {
    const field = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line)
    if (field !== null) {
      flush()
      key = field[1]
      if (key === undefined) continue
      const value = field[2]?.trim() ?? ''
      if (value === '>' || value === '|') {
        mode = value
      } else {
        meta[key] = value.replace(/^['"]|['"]$/g, '')
        key = undefined
      }
      continue
    }
    if (key !== undefined && /^\s+/.test(line)) buffer.push(line.trim())
  }
  flush()
  return { meta, body: text.slice(match[0].length) }
}

function flag(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined) return fallback
  return !/^(false|no|0)$/i.test(value.trim())
}

export function apply(ctx: PluginContext): void {
  if (ctx.skills === undefined) return
  const root = packageFile('skills')
  let entries: string[] = []
  try {
    entries = readdirSync(root)
  } catch {
    logLine('skills', `no bundled skills directory at ${root}`)
    return
  }

  const settings = loadSettingsSync()
  let registered = 0
  for (const entry of entries.sort()) {
    const dir = join(root, entry)
    try {
      if (!statSync(dir).isDirectory()) continue
    } catch {
      continue
    }
    const file = join(dir, 'SKILL.md')
    let raw: string
    try {
      raw = readFileSync(file, 'utf8')
    } catch {
      continue
    }
    const { meta, body } = parseFrontmatter(raw)
    const owner = OWNER[entry]
    if (owner !== undefined && !isModuleEnabled(owner, settings)) {
      logLine('skills', `skipping ${entry}: module ${owner} is disabled`)
      continue
    }
    const skillName = (meta.name ?? entry).trim()
    const description = (meta.description ?? '').trim()
    if (skillName.length === 0 || description.length === 0) {
      logLine('skills', `skipping ${entry}: missing name or description`)
      continue
    }
    const modelInvocable = !USER_ONLY.has(entry) && !/^(true|yes|1)$/i.test((meta['disable-model-invocation'] ?? '').trim())
    const userInvocable = flag(meta['user-invocable'], true)
    const candidates = [skillName, `ceulen-${skillName}`]
    let ok = false
    for (const candidate of candidates) {
      try {
        ctx.skills.register({
          name: candidate,
          description,
          content: body.trim(),
          source: 'bundled',
          whenToUse: meta.whenToUse,
          invocation: { modelInvocable, userInvocable },
          provider: 'ceulen-dsh',
          path: file,
          resourceBase: { kind: 'directory', path: dir },
          metadata: { upstream: 'ceulen', upstreamVersion: '0.31.0' },
        })
        registered += 1
        if (candidate !== skillName) logLine('skills', `${skillName} collided; registered as ${candidate}`)
        ok = true
        break
      } catch {
        // Duplicate name; try the namespaced alias.
      }
    }
    if (!ok) logLine('skills', `failed to register ${skillName}`)
  }
  logLine('skills', `registered ${registered} skill(s)`)
}
