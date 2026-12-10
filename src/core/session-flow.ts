/**
 * The small shared state behind the Brainstorm → Plan → Implement flow.
 *
 * Ceulen's phase routing is only allowed for a session that started with
 * `/brainstorming`: an independent `/plan` must never pick a configured model.
 * Both the brainstorm module (checkpoint, phase handoff) and the plan module
 * (route selection, approval, fallback) read and write this one state, so the
 * rule lives in one place instead of in two modules that would have to agree.
 *
 * State is in memory and per session. A restart drops it (V1: origin is not
 * restored across processes) and no state is ever carried into another session.
 */
import { parseRoute } from './llm.js'
import type { AgentLike, ModelSelectionLike, SessionLike } from './types.js'

export type FlowPhase = 'brainstorm' | 'plan' | 'implement'

export interface SessionFlow {
  readonly id: string
  agent: AgentLike
  phase: FlowPhase
  /** The selection the session had when `/brainstorming` started. */
  origin?: ModelSelectionLike
  /** The last selection this flow put in place (manual changes are detected against it). */
  controlled?: ModelSelectionLike
  /** An explicit, accepted implement approval landed. Drafts never set this. */
  approved: boolean
  /** The plan mode that granted the approval has already exited. */
  planExited?: boolean
  /** Session turn whose checkpoint was already handled, by the tool or the runtime. */
  checkpointTurn?: number
  /** Open turn number, if any. */
  currentTurn?: number
  /** Newest turn that produced an assistant message. */
  assistantTurn?: number
  /** Stale-answer guard: bumped whenever the flow or its phase changes. */
  generation: number
  /** Aborts an in-flight checkpoint question. */
  abort?: AbortController
  /** A checkpoint question is being shown right now. */
  pending?: boolean
}

const flows = new Map<string, SessionFlow>()

function keyOf(agent: AgentLike | undefined): string {
  return String(agent?.session?.id ?? '')
}

export function flowOf(agent: AgentLike | undefined): SessionFlow | undefined {
  const id = keyOf(agent)
  return id === '' ? undefined : flows.get(id)
}

export function flowForSession(session: SessionLike | undefined): SessionFlow | undefined {
  const id = String(session?.id ?? '')
  return id === '' ? undefined : flows.get(id)
}

/** A comparable full selection: provider, model AND reasoning effort. */
export function selectionKey(selection: Readonly<ModelSelectionLike> | undefined): string {
  if (selection === undefined) return ''
  const provider = String(selection.provider ?? '')
  const model = String(selection.model ?? '')
  if (provider === '' || model === '') return ''
  const effort = selection.reasoningEffort === undefined ? '' : `:${selection.reasoningEffort}`
  return `${provider}/${model}${effort}`
}

export function sameSelection(
  left: Readonly<ModelSelectionLike> | undefined,
  right: Readonly<ModelSelectionLike> | undefined,
): boolean {
  return selectionKey(left) !== '' && selectionKey(left) === selectionKey(right)
}

/** The live selection, falling back to the agent's configured options. */
export function currentSelection(agent: AgentLike | undefined): ModelSelectionLike | undefined {
  const live = agent?.model?.current?.()
  if (live !== undefined && selectionKey(live) !== '') return { ...live }
  const options = agent?.options
  if (typeof options?.provider === 'string' && options.provider !== '' && typeof options.model === 'string' && options.model !== '') {
    return {
      provider: options.provider,
      model: options.model,
      ...(options.reasoningEffort === undefined ? {} : { reasoningEffort: options.reasoningEffort }),
    }
  }
  return undefined
}

/**
 * Start (or reuse) the brainstorming flow for this session. Re-invoking
 * `/brainstorming` during the brainstorm keeps the original selection; a flow
 * left over from an earlier phase is replaced with a fresh origin.
 */
export function startFlow(agent: AgentLike | undefined): SessionFlow | undefined {
  const id = keyOf(agent)
  if (agent === undefined || id === '') return undefined
  const existing = flows.get(id)
  if (existing !== undefined && existing.phase === 'brainstorm') {
    existing.agent = agent
    return existing
  }
  if (existing !== undefined) {
    existing.abort?.abort()
    existing.generation++
  }
  const flow: SessionFlow = {
    id,
    agent,
    phase: 'brainstorm',
    origin: currentSelection(agent),
    approved: false,
    generation: 0,
  }
  flows.set(id, flow)
  return flow
}

export function setPhase(flow: SessionFlow, phase: FlowPhase): void {
  if (flow.phase === phase) return
  flow.phase = phase
  flow.generation++
  flow.abort?.abort()
  flow.abort = undefined
  flow.pending = false
}

/** The explicit approval that alone may move the flow into Implement. */
export function approveImplement(flow: SessionFlow): void {
  flow.approved = true
  flow.planExited = false
  setPhase(flow, 'implement')
}

interface RouteResult {
  readonly ok: boolean
  readonly target?: ModelSelectionLike
  readonly error?: string
}

/** Apply one selection through the Agent's durable seam. */
export function selectSelection(agent: AgentLike, flow: SessionFlow, target: Readonly<ModelSelectionLike>): RouteResult {
  const current = currentSelection(agent)
  if (sameSelection(current, target)) {
    flow.controlled = { ...target }
    return { ok: true, target: { ...target } }
  }
  const seam = agent.model
  if (typeof seam?.select !== 'function') {
    return { ok: false, error: 'this host exposes no agent.model.select()' }
  }
  try {
    seam.select(target)
    flow.controlled = { ...target }
    return { ok: true, target: { ...target } }
  } catch (error) {
    return { ok: false, error: String(error) }
  }
}

/** An empty route leaves the live selection untouched at the phase boundary. */
export function routeTarget(routeText: string): ModelSelectionLike | undefined {
  return parseRoute(routeText)
}

export function applyPhaseRoute(agent: AgentLike, flow: SessionFlow, routeText: string): RouteResult {
  const target = routeTarget(routeText)
  // No configured route: inherit whatever is live.
  if (target === undefined) return { ok: true }
  return selectSelection(agent, flow, target)
}

/** Restore the original selection, but never overwrite a newer manual choice. */
export function restoreOrigin(agent: AgentLike, flow: SessionFlow): boolean {
  if (flow.origin === undefined || flow.controlled === undefined) return true
  const current = currentSelection(agent)
  if (current !== undefined && !sameSelection(current, flow.controlled)) return false
  return selectSelection(agent, flow, flow.origin).ok
}

/** Close the flow. `restore` is conditional: a manual selection always wins. */
export function closeFlow(agent: AgentLike, restore: boolean): void {
  const flow = flowOf(agent)
  if (flow === undefined) return
  flow.abort?.abort()
  flow.abort = undefined
  flow.generation++
  if (restore) restoreOrigin(agent, flow)
  flows.delete(flow.id)
}

/** Plugin teardown: no question stays pending and no state survives. */
export function disposeFlows(): void {
  for (const flow of flows.values()) {
    flow.abort?.abort()
    flow.abort = undefined
    flow.generation++
  }
  flows.clear()
}
