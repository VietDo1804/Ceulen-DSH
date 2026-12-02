/**
 * The bundle's dsh-tui patches, applied without the user running a script.
 *
 * Part of what Ceulen shows lives in the TUI app itself (the UI styles, the
 * plan cards, the advisor row, …) and no plugin seam reaches it, so the bundle
 * ships scripts that edit the installed dsh-tui. They used to be a step in the
 * README that a new user never saw, and pnpm undid them whenever it imported
 * dsh-tui again. Now a TUI session that starts and finds a patch missing runs
 * `scripts/tui-patches.mjs apply` in the background and says that a restart
 * loads the result. `tui.autoPatch: false` turns this off.
 */
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { logLine } from '../../core/log.js'
import { ceulenHome, dshHome, packageFile } from '../../core/paths.js'
import { loadSettingsSync } from '../../core/settings.js'
import { errorMessage } from '../../core/tools.js'
import { pluginVersion } from '../../core/version.js'
import { bootProfile } from './upgrade.js'

export const PATCH_NAMES = ['advisor', 'context', 'toolname', 'plan', 'effort', 'style', 'panel', 'usage'] as const
export type PatchName = typeof PATCH_NAMES[number]

const RUN_TIMEOUT_MS = 180_000

/** Where a profile keeps its dsh-tui. */
export function tuiRoot(profile: string): string {
  return join(dshHome(), 'profiles', profile, 'node_modules', '@deepseek-harness-tui', 'dsh-tui')
}

export interface PatchMarkers {
  advisor: boolean
  context: boolean
  toolname: boolean
  plan: boolean
  effort: boolean
  /** The style module is there and the chat screen uses it. */
  style: boolean
  /** It is the one that knows the thread style (an older bundle's did not). */
  thread: boolean
  /** The skins and thread modules are the ones this bundle ships. */
  styleCurrent: boolean
  panel: boolean
  usage: boolean
}

/**
 * Which patches an installed dsh-tui carries, read from the files themselves.
 * Each marker mirrors the anchor the patch script's `check` uses; when an
 * anchor moves in scripts/tui-*-patch.mjs, update the marker here too. An
 * unreadable or missing file counts as not applied.
 */
export function patchMarkers(dir: string): PatchMarkers {
  const text = (...rel: string[]): string | undefined => {
    try {
      return readFileSync(join(dir, 'lib', 'types', ...rel), 'utf8')
    } catch {
      return undefined
    }
  }
  const has = (needle: string, ...rel: string[]): boolean => text(...rel)?.includes(needle) === true
  const shipped = (script: string, ...rel: string[]): boolean => {
    try {
      return text(...rel) === readFileSync(packageFile('scripts', script), 'utf8')
    } catch {
      return false
    }
  }
  return {
    advisor: has("event.source === 'advisor'", 'channel', 'projection.js'),
    context: has("runExternalCommandOutcome('context'", 'screens', 'Chat.js'),
    toolname: has('TOOL_NAME_ALIASES', 'components', 'messages', 'AssistantToolUseMessage.js'),
    // The leading-space marker also flags the older patch whose toggle-off
    // sent `/planoff` ("no such command").
    plan: has('the argument carries its own leading space', 'screens', 'Chat.js') &&
      has("id: 'plan',", 'dsh-adapter', 'channel', 'mode-permission-actions.js') &&
      has('ceulen-plan: Esc with feedback', 'components', 'questions', 'PlanReviewPanel.js') &&
      has('ceulen-plan: fit the card to the screen', 'components', 'questions', 'PlanReviewPanel.js') &&
      has('ceulen-plan: fit the question card', 'components', 'questions', 'AskUserQuestionPanel.js'),
    effort: has('readRouteEffortPref(capture.provider, capture.model) ?? preferredEffort', 'dsh-adapter', 'channel', 'model-actions.js'),
    // The module alone is not the patch: pnpm can write the vendor files back and leave the module behind.
    style: has('ceulen-style:', 'uiStyle.js') && has('useUiStyle(); // ceulen-style', 'screens', 'Chat.js'),
    thread: has("id: 'thread'", 'uiStyle.js'),
    styleCurrent: shipped('tui-style-skins.js', 'uiStyleSkins.js') && shipped('tui-style-thread.js', 'uiStyleThread.js'),
    panel: has('ceulen-panel: open without moving keyboard focus', 'dsh-adapter', 'panels.js') &&
      has('ceulen-panel: reveal keeps the chat focused', 'components', 'sidePanel', 'useSidePanel.js'),
    usage: has('ceulen-usage:', 'dsh-adapter', 'status.js'),
  }
}

/** The patches a start-up run would have to apply or refresh. */
export function missingPatches(dir: string): PatchName[] {
  const markers = patchMarkers(dir)
  return PATCH_NAMES.filter(name => name === 'style' ? !(markers.style && markers.thread && markers.styleCurrent) : !markers[name])
}

export interface RunnerPatch {
  name: string
  state: string
  detail?: string
}

export interface RunnerReport {
  version?: string
  busy?: boolean
  firstStyle?: string
  patches: RunnerPatch[]
}

export type PatchRunner = (root: string) => Promise<RunnerReport | undefined>

/** Run the all-patches script on `root`; undefined when it printed nothing readable. */
export const runPatches: PatchRunner = root => new Promise(resolve => {
  // The launcher is a Node script, so its interpreter runs ours too; anything else falls back to PATH.
  const node = /^node(?:\.exe)?$/i.test(basename(process.execPath)) ? process.execPath : 'node'
  execFile(node, [packageFile('scripts', 'tui-patches.mjs'), 'apply', '--tui', root, '--json'], { timeout: RUN_TIMEOUT_MS, maxBuffer: 1024 * 1024 }, (_error, stdout) => {
    try {
      const report = JSON.parse(String(stdout).trim().split('\n').at(-1) ?? '') as RunnerReport
      resolve(Array.isArray(report.patches) ? report : undefined)
    } catch {
      resolve(undefined)
    }
  })
})

interface Remembered {
  tui: string
  ceulen: string
  /** Patches a run could not bring in for this pair of versions: failed, or reported in place while the markers disagree. */
  settled: string[]
}

const statePath = (): string => join(ceulenHome(), 'tui-autopatch.json')

function readState(): Record<string, Remembered> {
  try {
    const parsed = JSON.parse(readFileSync(statePath(), 'utf8')) as unknown
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, Remembered> : {}
  } catch {
    return {}
  }
}

function writeState(state: Record<string, Remembered>): void {
  try {
    mkdirSync(ceulenHome(), { recursive: true })
    writeFileSync(statePath(), `${JSON.stringify(state, null, 2)}\n`)
  } catch (error) {
    logLine('tuipatch', `could not save ${statePath()}: ${errorMessage(error)}`)
  }
}

function tuiVersion(root: string): string {
  try {
    return String((JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version?: unknown }).version ?? '?')
  } catch {
    return '?'
  }
}

export interface AutoPatchOutcome {
  kind: 'off' | 'no-tui' | 'current' | 'settled' | 'busy' | 'no-report' | 'ran'
  applied: string[]
  failed: string[]
  /** What the user is told, when there is something to tell. */
  notice?: string
}

let pending: string | undefined

/** A line for `/ceulen` while this session still runs the files from before the patch. */
export function autoPatchNote(): string | undefined {
  return pending
}

/** Test seam: forget what an earlier run in this process reported. */
export function resetAutoPatch(): void {
  pending = undefined
}

const list = (names: readonly string[]): string => names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`

/**
 * Bring the booted profile's dsh-tui up to date with the bundle's patches.
 * Never throws; the caller does not wait for it.
 *
 * A patch that a run could not bring in (an anchor moved in a dsh-tui this
 * bundle was not checked against) is remembered for that pair of versions, so
 * a session start does not run the scripts again until one of the two changes.
 */
export async function autoPatch(options: { profile?: string; run?: PatchRunner } = {}): Promise<AutoPatchOutcome> {
  const none = (kind: AutoPatchOutcome['kind']): AutoPatchOutcome => ({ kind, applied: [], failed: [] })
  try {
    if (!loadSettingsSync().tui.autoPatch) return none('off')
    const profile = options.profile ?? bootProfile()
    if (profile === undefined) return none('no-tui')
    const root = tuiRoot(profile)
    if (!existsSync(join(root, 'lib', 'types', 'screens', 'Chat.js'))) return none('no-tui')
    const missing = missingPatches(root)
    if (missing.length === 0) return none('current')

    const tui = tuiVersion(root)
    const ceulen = pluginVersion()
    const state = readState()
    const known = state[root]
    const settled = known !== undefined && known.tui === tui && known.ceulen === ceulen && Array.isArray(known.settled) ? known.settled : []
    if (missing.every(name => settled.includes(name))) return { kind: 'settled', applied: [], failed: [...settled] }

    // The TUI loads its screens as it shows them, so this session can pick up
    // files the run is about to patch. On a tree that never had the styles,
    // keep it in the stock layout it started with; the saved style applies
    // from the next start. (The style module reads this variable first.)
    if (!patchMarkers(root).style && process.env.DSH_TUI_STYLE === undefined) process.env.DSH_TUI_STYLE = 'dsh'

    const report = await (options.run ?? runPatches)(root)
    if (report === undefined) {
      logLine('tuipatch', `the patch run on ${root} gave no report`)
      return none('no-report')
    }
    if (report.busy === true) return none('busy')
    const applied = report.patches.filter(patch => patch.state === 'applied').map(patch => patch.name)
    const failed = report.patches.filter(patch => patch.state === 'failed')
    state[root] = { tui, ceulen, settled: missing.filter(name => !applied.includes(name)) }
    writeState(state)
    for (const patch of failed) logLine('tuipatch', `dsh-tui ${tui}: ${patch.name} not applied: ${patch.detail ?? 'no reason given'}`)
    if (applied.length > 0) logLine('tuipatch', `dsh-tui ${tui}: applied ${applied.join(', ')}${report.firstStyle === undefined ? '' : `; first style ${report.firstStyle}`}`)

    const parts: string[] = []
    if (applied.length > 0) {
      pending = `dsh-tui was patched in this session (${applied.join(', ')}): restart the TUI to load the result`
      parts.push(`Ceulen set up dsh-tui (${applied.length === PATCH_NAMES.length ? 'all its patches' : list(applied)}). Restart the TUI to load it.`)
      if (report.firstStyle !== undefined) parts.push(`The UI style starts as ${report.firstStyle}; /theme style changes it.`)
    }
    if (failed.length > 0) parts.push(`Ceulen could not patch ${list(failed.map(patch => patch.name))} on dsh-tui ${tui}. /ceulen doctor shows the state.`)
    return { kind: 'ran', applied, failed: failed.map(patch => patch.name), ...(parts.length > 0 ? { notice: parts.join(' ') } : {}) }
  } catch (error) {
    logLine('tuipatch', `start-up patch run failed: ${errorMessage(error)}`)
    return none('no-report')
  }
}
