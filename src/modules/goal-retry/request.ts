/**
 * Two more retryable failures for every model request.
 *
 * DSH's retry executor (`dsh-llm-retry`) repeats a failed request when its
 * code is in the provider's `retryableCodes`. The default list has the
 * transport failures and the empty response, and leaves out two that also pass
 * on a second try: `MALFORMED_RESPONSE` (the model closed a tool call with
 * arguments that do not parse) and `STREAM_CLOSED` (the connection dropped
 * mid-answer). A profile can add them, but a patch row replaces the provider's
 * whole config, so the bundle cannot ship that list; this listener gives the
 * same recovery without touching any row.
 *
 * It stays out of the way of a policy that names these codes or retries
 * always, and it is bounded: twice per step, six times per turn. Each retry is
 * one more billed request.
 */
import type { PluginContext } from '../../core/types.js'
import { logLine } from '../../core/log.js'

export const EXTRA_RETRY_CODES: ReadonlySet<string> = new Set(['MALFORMED_RESPONSE', 'STREAM_CLOSED'])
/** Wait before extra retry 1 and 2 of one step, in milliseconds. */
export const EXTRA_RETRY_DELAYS_MS = [2000, 6000] as const
export const EXTRA_RETRIES_PER_TURN = 6

interface RequestErrorPayload {
  agent?: object
  turn?: number
  step?: number
  provider?: string
  failure?: { code?: string; message?: string }
  retryPolicy?: { mode?: string; retryableCodes?: readonly string[] }
  signal?: AbortSignal
}

interface Spent {
  turn: number
  step: number
  inStep: number
  inTurn: number
}

/** Resolves true after `ms`, false as soon as the turn is cancelled. */
function wait(ms: number, signal: AbortSignal | undefined): Promise<boolean> {
  if (signal?.aborted === true) return Promise.resolve(false)
  return new Promise(resolve => {
    const onAbort = (): void => {
      clearTimeout(timer)
      resolve(false)
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve(true)
    }, ms)
    if (typeof timer.unref === 'function') timer.unref()
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

export function installRequestRetry(ctx: PluginContext): void {
  const spent = new WeakMap<object, Spent>()
  ctx.on('agent/request-error', async (payload: RequestErrorPayload | undefined, next: () => Promise<unknown>) => {
    const code = payload?.failure?.code
    const agent = payload?.agent
    if (agent === undefined || code === undefined || !EXTRA_RETRY_CODES.has(code)) return next()
    // The provider's own policy covers the code: the executor owns the decision.
    const policy = payload?.retryPolicy
    if (policy?.mode === 'always' || policy?.retryableCodes?.includes(code) === true) return next()

    const turn = payload?.turn ?? -1
    const step = payload?.step ?? -1
    let state = spent.get(agent)
    if (state === undefined || state.turn !== turn) state = { turn, step, inStep: 0, inTurn: 0 }
    else if (state.step !== step) state = { ...state, step, inStep: 0 }
    spent.set(agent, state)
    if (state.inStep >= EXTRA_RETRY_DELAYS_MS.length || state.inTurn >= EXTRA_RETRIES_PER_TURN) return next()

    const delay = EXTRA_RETRY_DELAYS_MS[state.inStep]!
    state.inStep += 1
    state.inTurn += 1
    logLine('goal-retry', `request retry ${state.inStep}/${EXTRA_RETRY_DELAYS_MS.length} after ${code} on ${payload?.provider ?? 'provider'} (in ${delay} ms)`)
    if (!(await wait(delay, payload?.signal))) return next()
    return { kind: 'retry' }
  })
}
