/**
 * brainstorm — `/brainstorming`: idea first, plan second, one click between.
 *
 * DSH owns `/plan`, the plan-mode service, and the `ask_user_question` card.
 * What it lacks is a place to think out loud that ends by itself. This module
 * keeps the agent in design talk (one prompt section carries the rules) and
 * gives every completed turn the same closing move: a keep-or-/plan checkpoint
 * asks over the native userQuestions service and applies the answer in code —
 * keep brainstorming, or switch DSH plan mode on so the agreed idea becomes a
 * plan in the same session.
 *
 * The model can call `brainstorm_checkpoint` itself; when it forgets, the
 * runtime opens the same card after a completed turn. Both paths share one
 * handler, one per-turn marker and one pending slot, so a turn can never show
 * two cards.
 *
 * The mode is per-session and in memory: `/brainstorming off` exits, a restart
 * drops it, and any route that turns plan mode on ends the brainstorm (inside
 * a flow it moves to the plan phase).
 */
import type { AgentLike, PluginContext, SessionLike, UserMessageLike } from '../../core/types.js'
import { isModuleEnabled, loadSettingsSync } from '../../core/settings.js'
import { planActive } from '../../core/plan-mode.js'
import { ceulenTool, objectSchema, registerCommandSafe, registerPromptSection, registerToolSafe } from '../../core/tools.js'
import { logLine } from '../../core/log.js'
import {
  applyPhaseRoute,
  closeFlow,
  disposeFlows,
  flowForSession,
  flowOf,
  setPhase,
  startFlow,
  type SessionFlow,
} from '../../core/session-flow.js'

export const name = 'ceulen-brainstorm'
// Cordis refuses a service the row did not declare: the section and the tool
// need their own entries, or the mode runs with a card and no instructions.
export const inject = ['tools', 'commands', 'systemPrompt']

export const KEEP_OPTION = 'Keep brainstorming'
export const PLAN_OPTION = '/plan'

const CHECKPOINT_TOOL = 'brainstorm_checkpoint'
const PLAN_HANDOFF = 'Plan mode is on. Turn the agreed idea into a plan now, then present it with exit_plan_mode.'
const PLAN_HANDOFF_STALE = 'That plan handoff is stale: the session moved on, so nothing was delivered.'

const SECTION = `## Brainstorming (idea before plan)

You are in brainstorm mode with the user. No files are written, no code runs,
no plan is made yet: this turn and every turn until plan mode starts exists to
find out what they actually want.

- Read what they point at first. Ask only what would change the idea.
- Ask with \`ask_user_question\`, one question at a time, in their words, no
  process jargon. The answer comes back inside the turn, so never end a turn on
  an open question and never answer your own question.
- Sketch 2–3 concrete options with their trade-offs and say which you would
  take. Ruthless YAGNI.
- When nothing that would change the idea is still open, restate the idea you
  both settled on.

Then, and only then, call \`brainstorm_checkpoint\`. It shows the two choices —
keep brainstorming, or /plan — and applies the pick. When the user keeps
brainstorming, ask them with \`ask_user_question\` which direction to take
further or what is still unclear before you continue. If a turn ends without
the call the runtime shows the same card once, so never ask the keep-or-plan
question yourself. Write no design doc and no plan until plan mode is on.
As a fallback the user can type \`/brainstorming plan\` to move on, or
\`/brainstorming off\` to stop.`

const TOOL_DESCRIPTION = `Close a brainstorming round with the two choices. Call it once the idea is settled and restated, never while a question of yours is unanswered: it asks the user "keep brainstorming" or "/plan", then switches plan mode on when they pick /plan. On keep, the result says what to ask the user next. The runtime shows the same card once after a completed turn if this tool was not called, so it never duplicates.`

/** What "Keep brainstorming" means for the model: ask, do not guess. */
const KEEP_FOLLOWUP = `The user chose "${KEEP_OPTION}". Ask them now with ask_user_question which direction to take further or which part is still unclear: offer the open points as options and leave room for their own words. Do not decide for them. After their answer, refine the idea, restate it, and call ${CHECKPOINT_TOOL} again.`
const ALREADY_ASKED = `The checkpoint already ran this turn. Ask the user what to take further or what is unclear (ask_user_question) before calling it again; do not answer for them.`

interface QuestionsService {
  ask?(request: unknown): Promise<{ answers?: { selected?: string[]; custom?: string }[] }>
}

interface PlanModeService {
  set?(target: unknown, active: boolean): unknown
}

interface CommandsWithExecute {
  execute?(agent: AgentLike, line: string, attachments: unknown[], signal?: AbortSignal): Promise<unknown>
}

function sessionId(agent: AgentLike | undefined): string {
  return String(agent?.session?.id ?? '')
}

/** The flow while its brainstorm phase is live and plan mode is not on. */
function brainstorming(ctx: PluginContext, agent: AgentLike | undefined): SessionFlow | undefined {
  const flow = flowOf(agent)
  if (flow === undefined || flow.phase !== 'brainstorm') return undefined
  // A typed /plan makes planActive true before the router publishes the flip.
  if (planActive(ctx, agent as AgentLike)) return undefined
  return flow
}

function deliver(agent: AgentLike, text: string): void {
  const message: UserMessageLike = {
    role: 'user',
    content: [{ type: 'text', text }],
    source: { kind: 'ceulen-brainstorm', form: 'feedback' },
  }
  try {
    agent.followup(message)
  } catch {
    agent.followup({ ...message, source: { kind: 'user' } })
  }
}

/**
 * Hand a keep answer to the model. The tool path returns it as the tool result
 * of the open turn; the runtime card has no turn to read it, so the same text
 * rides one followup and starts the next round.
 */
function keepBrainstorming(agent: AgentLike, runtime: boolean, text: string): string {
  if (runtime) deliver(agent, text)
  return text
}

/** One user-visible fallback line per flow, whatever the host can show. */
const told = new WeakSet<SessionFlow>()

/**
 * Tell the user. The toast is the transient surface; when the host has none
 * (headless, a TUI start without a sink yet) the same line rides one followup
 * per flow, because a delivered followup starts a turn and an unguarded one
 * would keep answering its own turn ends.
 */
function notifyUser(ctx: PluginContext, flow: SessionFlow, text: string): void {
  let shown = false
  try {
    const service = ctx.get('tuiToast', false) as { show?(text: string): boolean } | undefined
    shown = service?.show?.(text) === true
  } catch {
    // Optional surface.
  }
  logLine('brainstorm', text)
  if (shown || told.has(flow)) return
  told.add(flow)
  deliver(flow.agent, `Tell the user, briefly: ${text}`)
}

/** The turn the tool call belongs to (the live counter, else the session log). */
function openTurn(session: SessionLike | undefined): number | undefined {
  let turn: number | undefined
  for (const event of session?.snapshotEvents?.() ?? []) {
    if (event.type !== 'turn/start') continue
    const value = (event.data as { turn?: unknown } | undefined)?.turn
    if (typeof value === 'number') turn = value
  }
  return turn
}

/** Ask the one checkpoint question. Shared by the tool and the runtime hook. */
async function checkpoint(
  ctx: PluginContext,
  flow: SessionFlow,
  options: { runtime: boolean; signal?: AbortSignal; generation: number },
): Promise<string> {
  const agent = flow.agent
  const fallback = `Ask the user with ask_user_question: "${KEEP_OPTION}" or "${PLAN_OPTION}". The user can also type /brainstorming plan to move on, or /brainstorming off to stop.`
  const questions = ctx.get('userQuestions', false) as QuestionsService | undefined
  if (typeof questions?.ask !== 'function') {
    if (options.runtime) notifyUser(ctx, flow, 'Brainstorm checkpoint is unavailable here. Type /brainstorming plan to plan, or /brainstorming off to stop.')
    return fallback
  }

  const controller = new AbortController()
  flow.abort?.abort()
  flow.abort = controller
  const forward = (): void => controller.abort()
  if (options.signal?.aborted) controller.abort()
  else options.signal?.addEventListener('abort', forward, { once: true })
  flow.pending = true

  let answer: { answers?: { selected?: string[]; custom?: string }[] } | undefined
  try {
    answer = await questions.ask({
      questions: [{
        id: 'next',
        header: 'Brainstorm',
        question: 'Chốt ý tưởng này chưa?',
        detail: `${KEEP_OPTION} để mở thêm hướng, hoặc ${PLAN_OPTION} để chuyển sang plan mode và viết plan từ ý tưởng đã chốt.`,
        options: [
          { label: KEEP_OPTION, description: 'Another round: new directions, or sharpen this one.' },
          { label: PLAN_OPTION, description: 'Plan mode on: turn the agreed idea into a plan.' },
        ],
      }],
      agent,
      signal: controller.signal,
    })
  } catch (error) {
    const code = String((error as { code?: unknown } | undefined)?.code ?? '')
    if (controller.signal.aborted || code === 'ASK_CANCELLED' || code === 'ASK_ABORTED') {
      // A dismissed card or a stale turn is already handled for this turn: no
      // retry, no loop, no phase change.
      return 'Checkpoint dismissed; staying in brainstorming.'
    }
    logLine('brainstorm', `checkpoint question failed: ${String(error)}`)
    if (options.runtime) notifyUser(ctx, flow, 'Brainstorm checkpoint failed. Type /brainstorming plan to plan, or /brainstorming off to stop.')
    return `The question could not be shown; ask the user with ask_user_question ("${KEEP_OPTION}" / "${PLAN_OPTION}"), or the user can type /brainstorming plan.`
  } finally {
    options.signal?.removeEventListener?.('abort', forward)
    if (flow.abort === controller) flow.abort = undefined
    flow.pending = false
  }

  // Cancel or a newer turn/phase invalidates the answer.
  if (controller.signal.aborted) return 'Checkpoint dismissed; staying in brainstorming.'
  if (flowOf(agent) !== flow || flow.phase !== 'brainstorm' || flow.generation !== options.generation) {
    return 'That checkpoint is stale; nothing changed.'
  }

  const selected = answer?.answers?.[0]?.selected?.[0] ?? ''
  const custom = answer?.answers?.[0]?.custom?.trim() ?? ''
  // A typed answer is feedback whatever option it rides on: feedback outranks
  // the Plan pick and keeps the brainstorm going.
  if (custom !== '') {
    return keepBrainstorming(agent, options.runtime, `Brainstorm feedback from the user:\n${custom}\n\nStay in brainstorming: work that in, ask before assuming anything else, and call ${CHECKPOINT_TOOL} again once the idea is settled.`)
  }
  if (selected !== PLAN_OPTION) return keepBrainstorming(agent, options.runtime, KEEP_FOLLOWUP)

  const handoff = await handoffToPlan(ctx, flow, options.runtime, options.signal)
  // A runtime card has no model turn to read the result text: surface the
  // failure instead, while the flow it belonged to still exists. The tool path
  // returns it to the model.
  if (!handoff.ok && options.runtime && flowOf(agent) === flow) notifyUser(ctx, flow, handoff.text)
  return handoff.text
}

/** Handoff attempts per flow: an older attempt never rolls back a newer one. */
const handoffAttempts = new WeakMap<SessionFlow, number>()

/** One command's settled outcome; DSH 0.2.2 wraps the result with its command id. */
interface CommandOutcome {
  commandId?: string
  kind?: string
  text?: string
}

function commandOutcome(value: unknown): CommandOutcome {
  const record = value as {
    commandId?: unknown
    kind?: unknown
    text?: unknown
    result?: { kind?: unknown; text?: unknown } | null
  } | undefined
  const inner = typeof record?.result === 'object' && record.result !== null ? record.result : record
  return {
    commandId: typeof record?.commandId === 'string' ? record.commandId : undefined,
    kind: typeof inner?.kind === 'string' ? inner.kind : undefined,
    text: typeof inner?.text === 'string' ? inner.text : undefined,
  }
}

/**
 * Whether this command execution's own handler committed the active plan mode.
 * A command handler appends synchronously between its `command/run` and
 * `command/done`, so the innermost run still open at the `plan/mode` event is
 * the one that wrote it: a user's `/plan` or a replacement flow's command can
 * never be mistaken for ours. A selection the host only queued for the next
 * step has no event yet, so it is not attributable and stays untouched.
 */
function committedPlanMode(session: SessionLike | undefined, commandId: string | undefined): boolean {
  if (commandId === undefined) return false
  const open: string[] = []
  let owner: string | undefined
  let active = false
  for (const event of session?.snapshotEvents?.() ?? []) {
    const id = (event.data as { commandId?: unknown } | undefined)?.commandId
    if (event.type === 'command/run' && typeof id === 'string') open.push(id)
    else if (event.type === 'command/done' && typeof id === 'string') {
      const at = open.lastIndexOf(id)
      if (at >= 0) open.splice(at, 1)
    } else if (event.type === 'plan/mode') {
      active = (event.data as { active?: unknown } | undefined)?.active === true
      owner = open.at(-1)
    }
  }
  return active && owner === commandId
}

/**
 * Leave host plan mode when a stale attempt's own flip outlived its flow: the
 * flow is gone, or a newer transition moved it out of the plan phase. Only the
 * attempt that can prove it wrote the active mode may undo it: a live flow in
 * its plan phase expects plan mode on, and a replacement flow or the user's own
 * `/plan` owns the same session state. An unproven exit would undo their
 * action, so anything short of conclusive ownership is left alone.
 */
async function settlePlanMode(ctx: PluginContext, flow: SessionFlow, owns: boolean): Promise<void> {
  const current = flowOf(flow.agent)
  // A replacement flow owns the session now: its plan mode is not ours to undo.
  if (current !== undefined && current !== flow) return
  // A live flow in the plan phase expects plan mode on.
  if (current === flow && flow.phase === 'plan') return
  // Without proof this attempt wrote the active mode, it belongs to someone else.
  if (!owns) return
  try {
    if (!planActive(ctx, flow.agent)) return
    const planMode = ctx.get('planMode', false) as PlanModeService | undefined
    if (typeof planMode?.set === 'function') {
      planMode.set(flow.agent, false)
      return
    }
    const commands = ctx.commands as typeof ctx.commands & CommandsWithExecute
    if (typeof commands.execute === 'function') await commands.execute(flow.agent, '/plan off', [], new AbortController().signal)
  } catch (error) {
    logLine('brainstorm', `stale plan mode could not be exited: ${String(error)}`)
  }
}

/** Enter the plan phase: select the plan route first, then turn plan mode on. */
async function handoffToPlan(
  ctx: PluginContext,
  flow: SessionFlow,
  deliverHandoff: boolean,
  signal?: AbortSignal,
): Promise<{ ok: boolean; text: string }> {
  const agent = flow.agent
  const settings = loadSettingsSync()
  setPhase(flow, 'plan')
  // The flip above belongs to this attempt: a newer attempt, a closed flow or
  // an aborted command no longer owns it.
  const generation = flow.generation
  const attempt = (handoffAttempts.get(flow) ?? 0) + 1
  handoffAttempts.set(flow, attempt)
  const applied = applyPhaseRoute(agent, flow, settings.plan.model)
  if (!applied.ok) {
    setPhase(flow, 'brainstorm')
    applyPhaseRoute(agent, flow, settings.plan.brainstorm)
    return { ok: false, text: `Plan mode was not entered: the plan model could not be selected (${applied.error ?? 'unknown error'}).` }
  }

  let turned: { ok: boolean; error?: string; owns?: boolean }
  try {
    const planMode = ctx.get('planMode', false) as PlanModeService | undefined
    if (typeof planMode?.set === 'function') {
      // The controller answers what happened: only a committed or queued
      // selection is ours, while `noop`/`cancelled` found someone else's state.
      const outcome = planMode.set(agent, true)
      turned = { ok: true, owns: outcome === 'committed' || outcome === 'queued' }
    } else {
      const commands = ctx.commands as typeof ctx.commands & CommandsWithExecute
      if (typeof commands.execute !== 'function') turned = { ok: false, error: 'plan mode is not reachable here' }
      else {
        const outcome = commandOutcome(await commands.execute(agent, PLAN_OPTION, [], signal ?? new AbortController().signal))
        turned = outcome.kind === 'error'
          ? { ok: false, error: outcome.text }
          : { ok: true, owns: committedPlanMode(agent.session, outcome.commandId) }
      }
    }
  } catch (error) {
    turned = { ok: false, error: String(error) }
  }
  // The native /plan may resolve after `/brainstorming off`, a session dispose,
  // a new turn or a newer attempt: revalidate before delivering a handoff or
  // undoing anything.
  const alive = flowOf(agent) === flow
  const owned = alive && flow.phase === 'plan' && handoffAttempts.get(flow) === attempt
  const stale = signal?.aborted === true || !owned || flow.generation !== generation

  if (!turned.ok) {
    // Undo only the phase and route this attempt still owns; a closed or
    // re-phased flow keeps whatever the newer transition set. The mode itself
    // is never exited here: a failed command proved no ownership of it.
    if (owned) {
      setPhase(flow, 'brainstorm')
      applyPhaseRoute(agent, flow, settings.plan.brainstorm)
    }
    return {
      ok: false,
      text: owned
        ? `Plan mode could not be switched on (${turned.error ?? 'unknown error'}); type ${PLAN_OPTION} when ready.`
        : PLAN_HANDOFF_STALE,
    }
  }
  await settlePlanMode(ctx, flow, turned.owns === true)
  // A handoff delivered now would answer a turn that already moved on.
  if (stale) return { ok: true, text: PLAN_HANDOFF_STALE }
  if (deliverHandoff) deliver(agent, PLAN_HANDOFF)
  return { ok: true, text: 'Plan mode is on: turn the agreed idea into a plan, then present it with exit_plan_mode.' }
}

export function apply(ctx: PluginContext): void {
  if (!isModuleEnabled('brainstorm', loadSettingsSync())) return

  registerPromptSection(ctx, {
    name: 'ceulen:brainstorm',
    order: 84,
    interpolate: false,
    // The live agent arrives as `scope` on this host; every other surface passes
    // nothing, so an unknown scope simply means "not brainstorming".
    text: (context = {}) => brainstorming(ctx, context.scope as AgentLike | undefined) === undefined ? '' : SECTION,
  })

  registerCommandSafe(ctx, {
    name: 'brainstorming',
    description: 'Idea before plan: brainstorm mode, with a keep-or-/plan checkpoint at every turn end',
    input: { hint: '[off|plan|<idea>]' },
    async handler({ agent, rawInput, signal }) {
      if (agent === undefined) return { kind: 'error', text: 'brainstorming needs a session context' }
      if (sessionId(agent) === '') return { kind: 'error', text: 'brainstorming needs a session context' }
      const text = rawInput.trim()

      if (text === 'off') {
        const flow = flowOf(agent)
        if (flow === undefined) return { kind: 'success', text: 'Brainstorm mode is already off.' }
        // Implementation keeps its model; every other phase restores the origin
        // only while the live selection is still the one this flow set.
        closeFlow(agent, flow.phase !== 'implement')
        return { kind: 'success', text: 'Brainstorm mode off.' }
      }

      // Plan mode owns the turn while it is on, and this mode cannot coexist.
      if (planActive(ctx, agent)) {
        return { kind: 'error', text: 'Plan mode is on — /plan off first, then /brainstorming.' }
      }

      const existing = flowOf(agent)
      const flow = startFlow(agent)
      if (flow === undefined) return { kind: 'error', text: 'brainstorming needs a session context' }

      if (text === 'plan') {
        // Explicit fallback when the checkpoint card cannot be shown.
        const handoff = await handoffToPlan(ctx, flow, true, signal)
        return handoff.ok ? { kind: 'success', text: handoff.text } : { kind: 'error', text: handoff.text }
      }

      const settings = loadSettingsSync()
      const applied = applyPhaseRoute(agent, flow, settings.plan.brainstorm)
      if (!applied.ok) {
        if (existing === undefined) closeFlow(agent, true)
        return { kind: 'error', text: `The brainstorm route could not be selected (${applied.error ?? 'unknown error'}).` }
      }
      if (text !== '') deliver(agent, `Brainstorm this with me first — no code yet: ${text}`)
      return {
        kind: 'success',
        text: text === ''
          ? 'Brainstorm mode on. Tell me the idea, or /brainstorming <idea> to start from one.'
          : 'Brainstorm mode on — starting from your idea.',
      }
    },
  })

  registerToolSafe(ctx, ceulenTool({
    name: CHECKPOINT_TOOL,
    description: TOOL_DESCRIPTION,
    parameters: objectSchema({}),
    concurrencySafe: false,
    async execute(_args, exec) {
      const agent = exec.agent
      if (agent === undefined) return 'No session context; ask the user with ask_user_question instead.'
      const flow = brainstorming(ctx, agent)
      if (flow === undefined) return 'Brainstorm mode is not active; nothing to checkpoint.'

      const turn = flow.currentTurn ?? openTurn(agent.session)
      // The tool may be called more than once in a turn: one card per turn.
      if (turn !== undefined) {
        if (flow.checkpointTurn === turn) return ALREADY_ASKED
        flow.checkpointTurn = turn
      }
      return checkpoint(ctx, flow, { runtime: false, signal: exec.signal, generation: flow.generation })
    },
  }))

  // Runtime backstop: after a normally completed turn with an assistant reply,
  // outside session publication and once the agent is idle, ask the same card.
  ctx.on('session/event', (session: SessionLike | undefined, event: { type?: string; data?: unknown } | undefined) => {
    const flow = flowForSession(session)
    if (flow === undefined) return
    const data = event?.data as { turn?: unknown; reason?: { kind?: unknown }; message?: unknown } | undefined

    if (event?.type === 'turn/start') {
      if (typeof data?.turn === 'number') flow.currentTurn = data.turn
      flow.assistantTurn = undefined
      // A new turn invalidates any card still waiting for an answer.
      flow.generation++
      flow.abort?.abort()
      flow.abort = undefined
      flow.pending = false
      return
    }
    if (event?.type === 'assistant/message') {
      if (typeof data?.turn === 'number' && data.message !== undefined) flow.assistantTurn = data.turn
      return
    }
    if (event?.type === 'tool/call') {
      // The user is being asked again after this turn's card: their answer
      // opens a new round, so the next checkpoint in the turn is a fresh one.
      if ((data as { name?: unknown } | undefined)?.name === 'ask_user_question') flow.checkpointTurn = undefined
      return
    }
    if (event?.type !== 'turn/end') return
    if (typeof data?.turn !== 'number' || (data.reason as { kind?: unknown } | undefined)?.kind !== 'completed') return
    // Only the brainstorm phase, only a turn with a real assistant reply, only
    // once, and never while plan mode or the mode is already gone.
    const replied = flow.assistantTurn === data.turn || (session?.snapshotEvents?.() ?? []).some(item => {
      const record = item.data as { turn?: unknown; message?: unknown } | undefined
      return item.type === 'assistant/message' && record?.turn === data.turn && record?.message !== undefined
    })
    if (flow.phase !== 'brainstorm' || !replied) return
    if (flow.checkpointTurn === data.turn || flow.pending) return
    if (planActive(ctx, flow.agent)) return

    flow.checkpointTurn = data.turn
    flow.pending = true
    const generation = flow.generation
    const turn = data.turn
    // Never ask inside the event's publication: let it finish, then wait for
    // the driver's idle boundary (asking an idle live agent is supported).
    void Promise.resolve().then(async () => {
      try {
        if (typeof flow.agent.whenIdle === 'function') await flow.agent.whenIdle()
      } catch {
        // The idle seam is optional; the deferred task is already outside publication.
      }
      if (flowOf(flow.agent) !== flow || flow.phase !== 'brainstorm' || flow.generation !== generation) return
      if (flow.checkpointTurn !== turn || planActive(ctx, flow.agent)) return
      await checkpoint(ctx, flow, { runtime: true, generation })
    }).catch(error => {
      logLine('brainstorm', `runtime checkpoint failed: ${String(error)}`)
    }).finally(() => {
      if (flowOf(flow.agent) === flow) flow.pending = false
    })
  })

  ctx.on('session/disposed', (session: SessionLike | undefined) => {
    const flow = flowForSession(session)
    if (flow !== undefined) closeFlow(flow.agent, false)
  })

  // Plugin teardown: abort pending cards and drop every session's state.
  ctx.effect(() => () => disposeFlows())
}
