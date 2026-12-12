import { statSync } from 'node:fs'
import { resolve } from 'node:path'
import type { LeadPlan } from './leadplan.js'
import { firm, inScope, parseScope } from './scope.js'
import { baseTask, briefTasks } from './team.js'

export const FLASH_LEAD = `For deepseek-v4.1-flash workers only: plan one small outcome per task with a bounded write scope. For each brief use one plain line per field:
Plan: one approved ID only, such as T1 or T1.f1
Goal: name the symbol and the smallest change
Scope: exact project-relative files within that task, comma separated, no directories or globs; or read-only
Expected: concrete input → result, including a boundary case
Preserve: behavior and adjacent code not to touch
Acceptance: exact check and pass condition (for routine work, the approved command followed by passes.)
At the wave checkpoint verify the changed files, expected case and check evidence before accepting. Correct just the failed condition; never broaden a correction.`

const CHECKPOINTS = `Worker checkpoints (internal; no extra approvals or progress messages):
1. Before editing: locate the named target, compare current behavior to Expected and identify the smallest change. Read only direct dependencies needed to decide it.
2. Stay inside Scope and Preserve. No adjacent fixes, cleanup, changed tests, dependencies or API unless explicitly assigned. If the task needs more scope or a decision, stop and report BLOCKERS instead of exploring alternatives.
3. Inspect your diff against Scope and Expected, including the boundary case. Run Acceptance in the foreground after the final edit; rerun after any later change. Report actual results or not run with the reason. Once met, stop and use the requested handoff format.`

export function flashBrief(role: string, route: string | undefined, task: string, brief: string, plan: LeadPlan | undefined, cwd?: string): string {
  if (role !== 'worker' || !route || !/^[^/]+\/deepseek-v4\.1-flash(?::[\w-]+)?$/.test(route)) return brief
  const refuse = (why: string): never => { throw new Error(`Flash Worker: ${why}. ${FLASH_LEAD}`) }
  const fields = new Map<string, string>()
  for (const line of task.split('\n')) {
    const match = /^\s*(Plan|Goal|Scope|Expected|Preserve|Acceptance)\s*:\s*(.*)$/i.exec(line)
    if (!match) continue
    const key = match[1]!.toLowerCase()
    if (fields.has(key)) refuse(`duplicate ${key}`)
    fields.set(key, match[2]!.trim())
  }
  for (const key of ['plan', 'goal', 'scope', 'expected', 'preserve', 'acceptance']) {
    const value = fields.get(key)
    if (!value || /^(?:tbd|todo|n\/a|none|\.\.\.|-)$/i.test(value)) refuse(`missing ${key}`)
  }
  const ids = briefTasks(task)
  if (ids.length !== 1 || fields.get('plan') !== ids[0]) refuse('use one Plan ID')
  const row = plan?.rows.find(item => item.id === baseTask(ids[0]!))
  const allowed = row?.scope && parseScope(`Scope: ${row.scope}`)
  const scope = parseScope(task)
  if (!scope) return refuse('unrecognized Scope')
  const paths = fields.get('scope')!.split(',').map(path => path.trim().replace(/^`([^`]+)`$/, '$1'))
  if (scope.readOnly) {
    if (!/^read[- ]only$/i.test(fields.get('scope')!)) refuse('use Scope: read-only')
  } else {
    if (!allowed || allowed.readOnly || !firm(allowed, cwd).allow.length) return refuse('no approved write paths')
    if (scope.deny.length || paths.length !== scope.allow.length) refuse('list exact files only')
    for (const [i, path] of paths.entries()) {
      if (path !== scope.allow[i] || path.startsWith('/') || path.includes('*') || path.split('/').some(p => !p || p === '..' || p === '.') ||
        !inScope(path, allowed) || (cwd && statSync(resolve(cwd, path), { throwIfNoEntry: false })?.isDirectory())) {
        refuse(`not an exact file within the approved scope: ${path}`)
      }
    }
  }
  return `${CHECKPOINTS}\n\n${brief}`
}
