/**
 * plan — persistence and approval handoff over DSH's native plan mode.
 *
 * DSH owns `/plan`, the plan guidance section, and the `exit_plan_mode`
 * review card; this module adds the two ceulen pieces the harness lacks:
 *
 *   - Plans on disk: the markdown submitted through `exit_plan_mode` is
 *     written to `<cwd>/.dsh/plans/<timestamp>-<slug>.md` the moment the
 *     call lands — while the review card is still on screen — and re-checked
 *     at turn end (same-title refinement overwrites the same file).
 *   - `/plan-approve [current|new|stay]`: ceulen's 3-option approval — implement
 *     here, clear context and implement (a fresh session when the client
 *     honours the question's intent, native `compactNow` + execute otherwise),
 *     or keep planning — over the native userQuestions service.
 *   - Per-phase routes: `plan.model` selects the route while plan mode is
 *     active, `plan.implement` once a plan was submitted (the approved plan,
 *     or a fresh session seeded with the execution handoff).
 *
 * The transcript is scanned on the `tool/call` session event (earliest
 * moment the draft exists) and again at turn boundaries: DSH exposes no
 * per-tool-call plugin event with the agent attached.
 */
import { dirname, join, relative } from 'node:path'
import type { AgentLike, MessageLike, PluginContext, SessionLike, UserMessageLike } from '../../core/types.js'
import { isModuleEnabled, loadSettingsSync, type CeulenSettings } from '../../core/settings.js'
import { ensureDir, writeAtomic } from '../../core/fsx.js'
import { parseRoute, type ParsedRoute } from '../../core/llm.js'
import { registerCommandSafe, toolArgs } from '../../core/tools.js'
import { logLine } from '../../core/log.js'
import { planActive } from '../../core/plan-mode.js'
import {
  applyPhaseRoute,
  approveImplement,
  closeFlow,
  currentSelection,
  flowOf,
  routeTarget,
  selectSelection,
  selectionKey,
  setPhase,
  type FlowPhase,
} from '../../core/session-flow.js'

export const name = 'ceulen-plan'
export const inject = ['commands']

export const PLANS_DIR = '.dsh/plans'
const EXIT_PLAN_TOOL = 'exit_plan_mode'

export const CURRENT_OPTION = 'Implement in current session'
export const NEW_SESSION_OPTION = 'Clear context and implement in new session'
export const STAY_OPTION = 'Continue planning'

/** The no-plan-mode prompt every approved execution starts with. */
const HANDOFF_MARK = 'Execute the approved plan at '

export interface DraftPlan {
  readonly plan: string
  readonly title: string
}

interface SavedPlan {
  readonly path: string
  readonly title: string
  readonly content: string
}

/** The newest `exit_plan_mode` call wins; its `plan` argument is the markdown.
 * The paired tool result is not inspected — a call that failed outside plan
 * mode still carries the draft, and saving it is harmless (last write wins). */
export function latestPlan(messages: readonly MessageLike[]): DraftPlan | undefined {
  let found: DraftPlan | undefined
  for (const message of messages) {
    for (const block of message.content) {
      const record = block as { type?: string; name?: string; arguments?: unknown }
      if (record.type !== 'tool-call' || typeof record.name !== 'string') continue
      const bare = record.name.startsWith('ceulen_') ? record.name.slice('ceulen_'.length) : record.name
      if (bare !== EXIT_PLAN_TOOL) continue
      const plan = readPlanArgument(record.arguments)
      if (plan !== undefined) found = plan
    }
  }
  return found
}

function readPlanArgument(raw: unknown): DraftPlan | undefined {
  const plan = toolArgs(raw).plan
  if (typeof plan !== 'string' || plan.trim().length === 0) return undefined
  const title = plan.match(/^#\s+(.+)$/m)?.[1]?.trim() || 'Plan'
  return { plan: plan.endsWith('\n') ? plan : `${plan}\n`, title }
}

/** Ceulen's slug: lowercase, non-alphanumerics collapsed, trimmed to 60. */
export function planSlug(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'plan'
}

export function planFileName(title: string, now = new Date()): string {
  const stamp = now.toISOString().replace(/[:.]/g, '-')
  return `${stamp}-${planSlug(title)}.md`
}

/** Same title → refine the existing file; new title → a fresh timestamped one. */
export function planPathFor(cwd: string, title: string, previous?: SavedPlan): string {
  if (previous !== undefined && previous.title === title) return previous.path
  return join(cwd, PLANS_DIR, planFileName(title))
}

/** Port of ceulen's buildExecutionPrompt. */
export function executionPrompt(relativePlan: string, mode: 'current' | 'new'): string {
  const prefix = mode === 'new' ? 'This is a fresh session created from an approved plan. ' : ''
  return `${prefix}Execute the approved plan at ${relativePlan}. Read the plan file if needed, keep the implementation scoped to the plan, update it if reality differs materially, and run the verification described there.`
}

/** A configured phase route: `provider/model[:effort]`, or undefined for inherit. */
export const phaseRoute = parseRoute

function routeKey(route: { readonly provider?: unknown; readonly model?: unknown } | undefined): string {
  const provider = typeof route?.provider === 'string' ? route.provider : ''
  const model = typeof route?.model === 'string' ? route.model : ''
  return provider === '' && model === '' ? '' : `${provider}/${model}`
}

/** Whether this session holds a submitted plan — an `exit_plan_mode` draft or
 * the execution handoff a fresh approved session starts with. */
export function hasApprovedPlan(session: SessionLike | undefined): boolean {
  const messages = session?.deriveMessages?.() ?? []
  if (latestPlan(messages) !== undefined) return true
  return messages.some(message => message.content.some(block => block.type === 'text' && block.text.includes(HANDOFF_MARK)))
}

/**
 * Apply the configured route for the phase of this session's brainstorming
 * flow, through the Agent's own durable selection seam (`agent.model.select`).
 * DSH 0.2.2 freezes a step's selection before preparation and throws when the
 * `agent/request` waterfall proposes a different provider/model ("use
 * agent.model.select() before step preparation"), so the route is chosen on a
 * phase flip rather than per request.
 *
 * Route selection is strictly flow-scoped: no flow (an independent `/plan`)
 * means no selection, ever. A manual model OR effort switch during a phase
 * stands the override down until the phase flips, so `/model` is never
 * silently undone by a stale config.
 */
export function installPhaseRoutes(ctx: PluginContext, agent: AgentLike): void {
  const seam = agent.model
  let suppressed: FlowPhase | undefined
  let recorded: string | undefined
  let lastPhase: FlowPhase | undefined
  let fallbackRoute: ParsedRoute | undefined
  const tried = new Set<string>()

  const warn = (text: string): void => {
    logLine('plan', text)
    try {
      const service = ctx.get('tuiToast', false) as { show?(message: string): unknown } | undefined
      service?.show?.(text)
    } catch {
      // Optional surface.
    }
  }

  const reset = (): void => {
    suppressed = undefined
    recorded = undefined
    fallbackRoute = undefined
    tried.clear()
  }

  /** `ok: false` means an approval could not be armed: the flow was rolled
   * back to Plan, so the caller must stop the execution handoff. */
  const sync = (approved = false, eventActive?: boolean): { ok: boolean; error?: string } => {
    // No brainstorming flow: ordinary `/plan` must keep the client selection.
    const flow = flowOf(agent)
    if (flow === undefined) {
      lastPhase = undefined
      reset()
      return { ok: true }
    }
    // Prefer the plan/mode event's own payload: the service's `pending` flag
    // can report false while the active mode is still on.
    const active = eventActive ?? planActive(ctx, agent)
    if (flow.phase === 'implement') {
      if (active) {
        // The approval's own plan mode is still exiting; a later `/plan` that
        // turns plan mode on again starts an independent plan with no routing.
        if (flow.planExited === true) {
          closeFlow(agent, false)
          lastPhase = undefined
          reset()
          return { ok: true }
        }
      } else if (flow.planExited !== true) {
        flow.planExited = true
      }
    } else if (flow.phase === 'brainstorm' && active) {
      // A typed `/plan` during the flow belongs to it: enter the plan phase.
      setPhase(flow, 'plan')
    } else if (flow.phase === 'plan' && !flow.approved && !active && !approved) {
      // Plan mode left without an accepted approval: close and restore the
      // original selection only while the live selection is still ours.
      closeFlow(agent, true)
      lastPhase = undefined
      reset()
      return { ok: true }
    }
    if (approved && flow.phase !== 'implement') approveImplement(flow)
    const phase = flow.phase
    // A phase flip re-applies the config: a switch made in the previous phase
    // does not carry over into the new one.
    if (phase !== lastPhase) {
      reset()
    }
    lastPhase = phase
    // The brainstorming command owns its own initial selection; the phase
    // router starts applying on the plan flip.
    if (phase === 'brainstorm') return { ok: true }
    // Read per sync (a ~2 KB sync read) so a /ceulen-config edit applies to
    // the running session instead of the next one.
    const settings: CeulenSettings = loadSettingsSync()
    const liveKey = selectionKey(currentSelection(agent))
    // The live selection is not the one we recorded: a human model/effort switch.
    if (suppressed !== phase && recorded !== undefined && liveKey !== '' && liveKey !== recorded) suppressed = phase
    if (suppressed === phase) return { ok: true }
    const target = fallbackRoute ?? routeTarget(phase === 'plan' ? settings.plan.model : settings.plan.implement)
    if (target === undefined) {
      // No route configured: leave the live selection alone.
      recorded = liveKey
      return { ok: true }
    }
    const result = selectSelection(agent, flow, target)
    if (result.ok) {
      recorded = selectionKey(result.target)
      return { ok: true }
    }
    const error = result.error ?? 'unknown error'
    warn(`Could not select the ${phase} route: ${error}`)
    // An approval is only armed by a selection that landed. Fail closed: roll
    // the flow back to Plan so nothing executes on the previous model.
    if (!approved || phase !== 'implement') return { ok: true }
    flow.approved = false
    setPhase(flow, 'plan')
    lastPhase = 'plan'
    const restored = applyPhaseRoute(agent, flow, settings.plan.model)
    if (!restored.ok) logLine('plan', `could not restore the plan route: ${restored.error ?? 'unknown error'}`)
    recorded = selectionKey(currentSelection(agent))
    return { ok: false, error }
  }

  // Session publication forbids nested appends (model.select appends too).
  ctx.on('session/event', (session: SessionLike | undefined, event: { type?: string; data?: { active?: boolean } } | undefined) => {
    if (event?.type !== 'plan/mode') return
    if (session !== undefined && agent.session !== undefined && session !== agent.session) return
    const active = typeof event.data?.active === 'boolean' ? event.data.active : undefined
    void Promise.resolve().then(() => sync(false, active)).catch(error => { logLine('plan', `phase route failed: ${String(error)}`) })
  })
  // Approval queues plan-mode exit until pre-step, AFTER its model is frozen.
  // The successful tool result exposes approval before that boundary, even
  // when the plugin host cannot access the kernel's pending mode selection.

  /** Cancel the plan-mode exit the accepted review already queued.
   *
   * The native controller only queues an exit (it applies at the next accepted
   * pre-step), so a `block` decision alone cannot withdraw it: the pending
   * selection must be overwritten with `active: true`. The `planMode` service
   * is re-entered directly when the host exposes it; a TUI that hides it still
   * reaches the same controller through the native `/plan` command, whose empty
   * input runs `set(agent, true)`. `ok: false` means the exit may still apply,
   * so the caller must say so instead of claiming plan mode was held. */
  const holdPlanMode = async (signal?: AbortSignal): Promise<{ ok: boolean; error?: string }> => {
    try {
      const planMode = ctx.get('planMode', false) as { set?(target: unknown, active: boolean): unknown } | undefined
      if (typeof planMode?.set === 'function') {
        planMode.set(agent, true)
        // A set that silently left a queued exit in place would be a lie.
        return planActive(ctx, agent) ? { ok: true } : { ok: false, error: 'the plan-mode exit is still queued' }
      }
      const commands = ctx.commands as typeof ctx.commands & {
        execute?(agent: AgentLike, line: string, attachments: unknown[], signal?: AbortSignal): Promise<unknown>
      }
      if (typeof commands.execute === 'function') {
        const result = await commands.execute(agent, '/plan', [], signal ?? new AbortController().signal)
        const envelope = result as { kind?: string; text?: string; result?: { kind?: string; text?: string } } | undefined
        const record = envelope?.result ?? envelope
        if (record?.kind === 'error') return { ok: false, error: record.text ?? 'plan mode did not re-enter' }
        return { ok: true }
      }
      return { ok: false, error: 'plan mode is not reachable on this host' }
    } catch (error) {
      return { ok: false, error: String(error) }
    }
  }

  ctx.on('tools/post-execute', async (exec: { agent?: AgentLike; name?: string; signal?: AbortSignal }, result: { isError?: boolean; value?: { approved?: boolean } }, next: () => Promise<{ kind: string }>) => {
    const decision = await next()
    if (exec.agent !== agent || exec.name !== EXIT_PLAN_TOOL || exec.signal?.aborted || result.isError || result.value?.approved !== true || decision.kind !== 'accept') return decision
    // A draft alone never reaches this branch: only an accepted native review
    // grants implementation, and only inside a brainstorming flow.
    const flow = flowOf(agent)
    if (flow === undefined || flow.phase === 'implement') return decision
    const routed = sync(true)
    if (routed.ok) return decision
    // The approval must not stand. The native exit is already queued, so cancel
    // it first (awaiting the async command path) and then report the failure as
    // this tool's own error: the model never starts implementing on the
    // previous model.
    const held = await holdPlanMode(exec.signal)
    if (!held.ok) {
      const text = `Could not select the implement route (${routed.error ?? 'unknown error'}) and could not hold plan mode (${held.error ?? 'unknown error'}); the queued plan-mode exit may still apply. Do NOT start implementing: tell the user plan mode could not be held, ask them to fix plan.implement or pick a model, then present the plan again.`
      warn(text)
      return { kind: 'block', feedback: [{ type: 'text', text }] }
    }
    return {
      kind: 'block',
      feedback: [{
        type: 'text',
        text: `Could not select the implement route (${routed.error ?? 'unknown error'}); the plan was not approved and this session stays in plan mode. Fix plan.implement or pick a model, then present the plan again.`,
      }],
    }
  })
  ctx.on('agent/request-error', async (payload: {
    agent: AgentLike
    failure: { code: string }
    signal: AbortSignal
  }, next: () => Promise<{ kind: 'retry' } | undefined>) => {
    if (payload.agent !== agent) return next()
    // Let compaction, image offload and native bounded retries recover first.
    const action = await next()
    if (action !== undefined || payload.signal.aborted) return action
    if (!['RATE_LIMIT', 'SERVER', 'TIMEOUT', 'TRANSPORT', 'EMPTY_RESPONSE', 'AUTH', 'QUOTA', 'ACCOUNT_QUOTA', 'NO_ADAPTER', 'MISSING_CREDENTIAL', 'INVALID_CREDENTIAL'].includes(payload.failure.code)) return action
    sync()
    const flow = flowOf(agent)
    if (flow === undefined || lastPhase === undefined || lastPhase === 'brainstorm' || suppressed === lastPhase || typeof seam?.select !== 'function' || typeof agent.whenIdle !== 'function') return action
    const settings = loadSettingsSync().plan
    const candidates = lastPhase === 'plan' ? settings.fallbacks : settings.implementFallbacks
    tried.add(routeKey(seam.current?.()))
    const target = candidates.map(phaseRoute).find(route => route !== undefined && !tried.has(routeKey(route)))
    if (target === undefined) {
      warn(`No ${lastPhase} fallback route left; automatic continuation stopped.`)
      return action
    }
    const result = selectSelection(agent, flow, target)
    if (!result.ok) {
      warn(`Could not select the ${lastPhase} fallback: ${result.error ?? 'unknown error'}`)
      return action
    }
    fallbackRoute = target
    recorded = selectionKey(result.target)
    tried.add(routeKey(target))
    // ponytail: a step freezes its route; resume on a new turn rather than
    // retrying the same frozen step. Failed attempts execute no tool calls.
    const prompt = `The ${lastPhase} model request failed (${payload.failure.code}). Continue the current task on fallback ${recorded}; preserve the current plan-mode state and all user instructions. Inspect existing work before continuing; do not repeat completed actions.`
    // The failed driver does not drain followups queued while still running.
    void agent.whenIdle().then(() => {
      if (payload.signal.aborted || flowOf(agent) !== flow || flow.phase !== lastPhase) return
      if (selectionKey(currentSelection(agent)) === selectionKey(target)) deliver(agent, prompt)
    }).catch(error => { logLine('plan', `fallback continuation failed: ${String(error)}`) })
    logLine('plan', `${lastPhase} fallback selected: ${recorded} (${payload.failure.code})`)
    return action
  })
  sync()
}

function deliver(agent: AgentLike, text: string): void {
  const message: UserMessageLike = {
    role: 'user',
    content: [{ type: 'text', text }],
    source: { kind: 'ceulen-plan', form: 'execution' },
  }
  try {
    agent.followup(message)
  } catch {
    agent.followup({ ...message, source: { kind: 'user' } })
  }
}

export function apply(ctx: PluginContext): void {
  if (!isModuleEnabled('plan', loadSettingsSync())) return

  let saved: SavedPlan | undefined

  const toast = (text: string): void => {
    try {
      const service = ctx.get('tuiToast', false) as { show?(text: string): unknown } | undefined
      service?.show?.(text)
    } catch {
      // Optional surface.
    }
  }

  /** Write the newest transcript plan to disk (no-op without one). Returns the
   * current saved state either way, so `/plan-approve` also works after a
   * process restart re-lost the in-memory copy. */
  const persist = async (session: SessionLike | undefined): Promise<SavedPlan | undefined> => {
    const draft = latestPlan(session?.deriveMessages?.() ?? [])
    if (draft !== undefined && draft.plan !== saved?.content) {
      const cwd = session?.header?.cwd ?? process.cwd()
      const path = planPathFor(cwd, draft.title, saved)
      try {
        await ensureDir(dirname(path), 0o755)
        await writeAtomic(path, draft.plan, 0o644)
        saved = { path, title: draft.title, content: draft.plan }
        toast(`Plan saved: ${relative(cwd, path) || path} — /plan-approve to execute`)
      } catch (error) {
        logLine('plan', `failed to save plan: ${String(error)}`)
      }
    }
    return saved
  }

  // Earliest save: the tool call landing means the draft exists and the
  // review card is about to show — the file must already be there to open.
  ctx.on('session/event', (session: SessionLike | undefined, event: { type?: string; data?: { name?: string } } | undefined) => {
    if (event?.type !== 'tool/call') return
    const name = event.data?.name ?? ''
    const bare = name.startsWith('ceulen_') ? name.slice('ceulen_'.length) : name
    if (bare !== EXIT_PLAN_TOOL) return
    if (session !== undefined) void persist(session)
  })

  // Belt and braces: also settle at turn end (covers a missed live event,
  // e.g. a plugin reload mid-turn).
  ctx.on('agent/status', (payload: { agent?: AgentLike; status?: string }) => {
    if (payload?.status === 'idle' && payload.agent !== undefined) void persist(payload.agent.session)
  })

  // Phase routes apply to top-level sessions only: a subagent inherits the
  // decision its parent is already running under.
  ctx.on('agent/created', (payload: { agent?: AgentLike }) => {
    const agent = payload?.agent
    if (agent === undefined || agent.session?.header?.parentSession !== undefined) return
    installPhaseRoutes(ctx, agent)
  })

  /** Leave plan mode; a failed transition blocks the execution handoff. */
  const leavePlanMode = async (target: AgentLike, signal?: AbortSignal): Promise<{ ok: boolean; error?: string }> => {
    try {
      const planMode = ctx.get('planMode', false) as { set?(agent: unknown, active: boolean): unknown } | undefined
      if (typeof planMode?.set === 'function') {
        planMode.set(target, false)
        return { ok: true }
      }
      const commands = ctx.commands as typeof ctx.commands & {
        execute?(agent: AgentLike, line: string, attachments: unknown[], signal?: AbortSignal): Promise<unknown>
      }
      if (typeof commands.execute === 'function') {
        const result = await commands.execute(target, '/plan off', [], signal ?? new AbortController().signal)
        const envelope = result as { kind?: string; text?: string; result?: { kind?: string; text?: string } } | undefined
        const record = envelope?.result ?? envelope
        if (record?.kind === 'error') return { ok: false, error: record.text ?? 'plan mode did not exit' }
        return { ok: true }
      }
      // No surface can turn the mode off: only harmless when it is already off.
      return planActive(ctx, target) ? { ok: false, error: 'plan mode is not reachable on this host' } : { ok: true }
    } catch (error) {
      return { ok: false, error: String(error) }
    }
  }

  registerCommandSafe(ctx, {
    name: 'plan-approve',
    description: 'Approve the saved plan: execute here, clear context and execute, or keep planning',
    input: { hint: 'current|new|stay' },
    async handler({ agent, rawInput, signal }) {
      if (agent === undefined) return { kind: 'error', text: 'plan-approve needs a session context' }

      // Ensure the file exists before promising its path (restart re-save).
      await persist(agent.session)
      const draft: DraftPlan | undefined = saved !== undefined
        ? { plan: saved.content, title: saved.title }
        : latestPlan(agent.session?.deriveMessages?.() ?? [])
      if (draft === undefined) {
        return { kind: 'error', text: 'No plan found yet — the agent must call exit_plan_mode before /plan-approve.' }
      }
      const cwd = agent.session?.header?.cwd ?? process.cwd()
      const relativePlan = saved !== undefined ? relative(cwd, saved.path) || saved.path : `<${PLANS_DIR}>`

      let mode = rawInput.trim().toLowerCase()
      if (mode === '') {
        const questions = ctx.get('userQuestions', false) as {
          ask?(request: unknown): Promise<{ answers?: { selected?: string[]; custom?: string }[] }>
        } | undefined
        if (typeof questions?.ask !== 'function') {
          return { kind: 'error', text: 'Usage: /plan-approve current|new|stay' }
        }
        try {
          const answer = await questions.ask({
            questions: [{
              id: 'approve',
              header: 'Plan approval',
              question: `Execute "${draft.title}"?`,
              detail: `Plan: ${relativePlan}`,
              options: [
                { label: CURRENT_OPTION, description: 'Execute in this session with the current context.' },
                { label: NEW_SESSION_OPTION, description: `Start a fresh session and execute from the plan at ${relativePlan}.` },
                { label: STAY_OPTION, description: 'Keep planning; refine the plan and it re-saves.' },
              ],
              // A TUI that understands this intent starts the fresh session and
              // seeds it with the execution prompt; every other surface still
              // gets the 3-option answer and the compaction fallback below.
              // `approve` is required by the user-questions protocol for ANY
              // intent (it is checked, not the tag): name the option it means.
              intent: {
                kind: 'plan-approve',
                approve: CURRENT_OPTION,
                fresh: NEW_SESSION_OPTION,
                stay: STAY_OPTION,
                prompt: executionPrompt(relativePlan, 'new'),
              },
            }],
            agent,
            signal,
          })
          const label = answer?.answers?.[0]?.selected?.[0]
          const custom = answer?.answers?.[0]?.custom?.trim() ?? ''
          // A typed answer is planning feedback, whatever option it rides on:
          // stay in plan mode and hand the text to the agent verbatim.
          if (custom !== '') {
            deliver(agent, `Plan feedback from the user (stay in plan mode, revise the plan, then present it again with exit_plan_mode):\n${custom}`)
            return { kind: 'success', text: 'Continuing in plan mode with your feedback.' }
          }
          mode = label === CURRENT_OPTION ? 'current' : label === NEW_SESSION_OPTION ? 'new' : label === STAY_OPTION ? 'stay' : ''
        } catch (error) {
          // A dismissed review means "keep planning and let me speak", not a
          // usage failure and never an automatic approval.
          const code = String((error as { code?: unknown } | undefined)?.code ?? '')
          if (code.startsWith('ASK_')) return { kind: 'success', text: 'Continuing in plan mode.' }
          mode = ''
        }
      }
      if (mode === 'stay') return { kind: 'success', text: 'Continuing in plan mode.' }
      if (mode !== 'current' && mode !== 'new') {
        return { kind: 'error', text: 'Usage: /plan-approve current|new|stay' }
      }
      if (signal?.aborted) return { kind: 'error', text: 'Approval was cancelled; plan mode unchanged.' }

      if (mode === 'current') {
        // Only this explicit approval (like an accepted native exit_plan_mode)
        // may select the implement route. Drafts, stay and feedback never do.
        const flow = flowOf(agent)
        const settings = loadSettingsSync()
        if (flow !== undefined && flow.phase !== 'implement') {
          approveImplement(flow)
          const applied = applyPhaseRoute(agent, flow, settings.plan.implement)
          if (!applied.ok) {
            flow.approved = false
            setPhase(flow, 'plan')
            applyPhaseRoute(agent, flow, settings.plan.model)
            return { kind: 'error', text: `Could not select the implement model (${applied.error ?? 'unknown error'}); staying in plan mode.` }
          }
        }
        const left = await leavePlanMode(agent, signal)
        if (!left.ok) {
          // Do not hand off execution when the mode transition failed.
          if (flow !== undefined && flow.phase === 'implement') {
            flow.approved = false
            setPhase(flow, 'plan')
            applyPhaseRoute(agent, flow, settings.plan.model)
          }
          return { kind: 'error', text: `Could not leave plan mode (${left.error ?? 'unknown error'}); not executing.` }
        }
        // The approval's own plan mode is done; a later `/plan` is independent.
        if (flow !== undefined) flow.planExited = true
        deliver(agent, executionPrompt(relativePlan, 'current'))
        return { kind: 'success', text: `Approved — executing in this session (plan: ${relativePlan}).` }
      }
      // 'new' without a client that starts the fresh session (web, plain REPL):
      // compact the history through the native manual-compaction seam, then
      // execute from the plan in this session.
      // V1 does not promise to carry the implement route into the fresh session.
      const left = await leavePlanMode(agent, signal)
      if (!left.ok) return { kind: 'error', text: `Could not leave plan mode (${left.error ?? 'unknown error'}); not executing.` }
      const compaction = ctx.get('compaction', false) as {
        compactNow?(agent: unknown, signal: AbortSignal): Promise<unknown>
      } | undefined
      if (typeof compaction?.compactNow === 'function') {
        try {
          // The command contract makes signal optional; compactNow requires one.
          await compaction.compactNow(agent, signal ?? new AbortController().signal)
          deliver(agent, executionPrompt(relativePlan, 'new'))
          return { kind: 'success', text: `Approved — context compacted, executing from the plan (${relativePlan}).` }
        } catch (error) {
          logLine('plan', `manual compaction failed: ${String(error)}`)
          // Fall through to the handoff text below.
        }
      }
      // ponytail: fallback when no compaction backend is composed (or it
      // failed) — the plan file is the cross-session handoff artifact.
      return {
        kind: 'success',
        text: `Approved — plan saved at ${relativePlan}. Start a fresh session and open with:\n  ${executionPrompt(relativePlan, 'new')}`,
      }
    },
  })

  logLine('plan', `loaded (plans in ${PLANS_DIR}/ + /plan-approve)`)
}
