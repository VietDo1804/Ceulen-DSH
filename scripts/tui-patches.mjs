#!/usr/bin/env node
/**
 * Every Ceulen patch for the installed dsh-tui, in one run.
 *
 *   node scripts/tui-patches.mjs [check|apply|revert] [--tui <dir>] [--json]
 *
 * `apply` skips a patch that is already in place, so it is safe to run at any
 * time; the bundle runs it by itself when a TUI session starts and finds a
 * patch missing (setting `tui.autoPatch`). `revert` restores the stock files.
 * Two runs on one install never overlap: the second one stops with exit 3.
 *
 * Exit: 0 everything asked for is done · 1 a patch is missing or failed ·
 * 2 wrong usage or no dsh-tui there · 3 another run holds the lock.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** The order matters where two patches edit one file; `revert` runs it backwards. */
const PATCHES = ['advisor', 'context', 'toolname', 'plan', 'effort', 'style', 'panel', 'usage']
/** The style a first-time install starts in. Colours stay with the theme. */
const FIRST_STYLE = 'thread'
const LOCK_STALE_MS = 120_000
const here = dirname(fileURLToPath(import.meta.url))

const args = process.argv.slice(2)
let action = 'check'
let json = false
let root = join(process.env.DSH_HOME?.trim() || join(homedir(), '.dsh'), 'profiles', 'tui', 'node_modules', '@deepseek-harness-tui', 'dsh-tui')
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--tui' && args[i + 1]) root = args[++i]
  else if (args[i] === '--json') json = true
  else if (['apply', 'check', 'revert'].includes(args[i])) action = args[i]
  else {
    console.error('usage: node scripts/tui-patches.mjs [check|apply|revert] [--tui <dir>] [--json]')
    process.exit(2)
  }
}

let version
try {
  version = String(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version)
} catch {
  console.error(`dsh-tui not found at ${root}\nPass --tui <path-to-@deepseek-harness-tui/dsh-tui>.`)
  process.exit(2)
}

function run(name, verb) {
  const result = spawnSync(process.execPath, [join(here, `tui-${name}-patch.mjs`), verb, '--tui', root], { encoding: 'utf8', timeout: 60_000 })
  const lines = `${result.stdout ?? ''}${result.stderr ?? ''}`.split('\n').map(line => line.trim()).filter(line => line.length > 0)
  return { ok: result.status === 0, detail: lines.at(-1) ?? result.error?.message ?? '' }
}

const lock = join(root, '.ceulen-patch.lock')
function takeLock() {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      mkdirSync(lock)
      return true
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error
      let age = 0
      try {
        age = Date.now() - statSync(lock).mtimeMs
      } catch {
        continue // Released between the two calls: try again.
      }
      // A run that died left its lock behind; no patch takes this long.
      if (age < LOCK_STALE_MS) return false
      rmSync(lock, { recursive: true, force: true })
    }
  }
  return false
}

/** A first install has no style preference yet: start it in the thread style. */
function firstStyle() {
  const dir = join(homedir() || process.env.USERPROFILE || process.env.HOME || '', '.dsh-tui')
  const file = join(dir, 'ui-style.json')
  if (existsSync(file)) return undefined
  try {
    mkdirSync(dir, { recursive: true })
    writeFileSync(file, `${JSON.stringify({ style: FIRST_STYLE }, null, 2)}\n`, { flag: 'wx' })
    return FIRST_STYLE
  } catch {
    return undefined // The preference is a convenience; the patch itself is in place.
  }
}

const report = { root, version, action, patches: [] }
if (action === 'check') {
  for (const name of PATCHES) report.patches.push({ name, state: run(name, 'check').ok ? 'applied' : 'missing' })
} else {
  if (!takeLock()) {
    if (json) console.log(JSON.stringify({ ...report, busy: true }))
    else console.error(`Another run is patching ${root}. Try again in a moment.`)
    process.exit(3)
  }
  try {
    if (action === 'apply') {
      // A tree that never had the style module is a first install.
      const firstTime = !existsSync(join(root, 'lib', 'types', 'uiStyle.js'))
      for (const name of PATCHES) {
        if (run(name, 'check').ok) {
          report.patches.push({ name, state: 'already' })
          continue
        }
        const result = run(name, 'apply')
        report.patches.push({ name, state: result.ok ? 'applied' : 'failed', detail: result.detail })
      }
      if (firstTime && report.patches.some(patch => patch.name === 'style' && patch.state === 'applied')) {
        const style = firstStyle()
        if (style !== undefined) report.firstStyle = style
      }
    } else {
      for (const name of [...PATCHES].reverse()) {
        // The style script also clears the modules a half-reverted tree keeps, so it always runs.
        if (name !== 'style' && !run(name, 'check').ok) {
          report.patches.push({ name, state: 'stock' })
          continue
        }
        const result = run(name, 'revert')
        report.patches.push({ name, state: result.ok ? 'reverted' : 'failed', detail: result.detail })
      }
    }
  } finally {
    rmSync(lock, { recursive: true, force: true })
  }
}

const bad = report.patches.filter(patch => patch.state === 'failed' || patch.state === 'missing')
if (json) console.log(JSON.stringify(report))
else {
  console.log(`dsh-tui ${version} at ${root}`)
  for (const patch of report.patches) console.log(`  ${patch.name.padEnd(9)} ${patch.state}${patch.state === 'failed' ? `: ${patch.detail}` : ''}`)
  if (report.firstStyle !== undefined) console.log(`First install: the UI style starts as ${report.firstStyle} (/theme style changes it).`)
  if (action === 'revert') console.log('The bundle applies them again at the next TUI start unless `tui.autoPatch` is false in the Ceulen settings.')
  if (action !== 'check' && report.patches.some(patch => patch.state === 'applied' || patch.state === 'reverted')) console.log('Restart the TUI.')
}
process.exit(bad.length === 0 ? 0 : 1)
