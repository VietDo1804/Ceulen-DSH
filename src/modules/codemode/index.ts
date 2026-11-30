/**
 * Pi's `codemode`, ported onto the DSH PTC runtime.
 *
 * The model writes one JavaScript program; every visible tool is bound as
 * `tools.<name>(args)` and the program's return value plus console output are
 * the only things that reach the model. Execution, isolation, the deadline and
 * the output cap belong to `ctx.ptcRuntime` (dsh-ptc-runtime-node), so this
 * module owns only the tool surface, the bindings and the result text.
 *
 * Nested calls go through `ctx.tools.execute()`, not a ToolDefinition, so
 * pre-execute policy, guards, approvals and output validation still run.
 *
 * The split: types.ts (transport shapes), script.ts (options line, budget,
 * error trimming), bindings.ts (`codemode.exit`, `state.*`), render.ts (the
 * receipt/card text). This file is the registration and the execute pipeline.
 */

import type { AgentLike, ContentBlock, PluginContext, ToolRunContext } from '../../core/types.js'
import { isModuleEnabled, loadSettingsSync } from '../../core/settings.js'
import { ceulenTool, coldToolEntries, errorMessage, nativeToolEntries, objectSchema, sessionSandboxPolicy, text } from '../../core/tools.js'
import { logLine } from '../../core/log.js'
import { addRouteVariant } from '../../core/variants.js'
import { randomUUID } from 'node:crypto'
import { commitState, exitBindings, forgetState, stateBindings } from './bindings.js'
import { createChainState, hintText, noteToolCall, type ChainState } from './chain-hint.js'
import { createImageSink, type ImageLimitsLike } from './images.js'
import { clipOneLine, formatCalls, renderResult, scriptTail, STATUS_LINE, stripModelNotes, toolBindings } from './render.js'
import { DEFAULT_OUTPUT_BUDGET, EXIT_SENTINEL, parseOptionsLine, scriptErrorHint, suggestBinding, trimScriptError, wrapCompletion } from './script.js'
import type {
  CodemodeCall,
  CodemodeValue,
  Json,
  PtcRuntimeLike,
  RegistryLike,
} from './types.js'

export const name = 'ceulen-codemode'
export const inject = ['tools']

/** As tuned for the steered routes (core/variants.ts): cold tools and the MCP result shape named. */
const TUNED_DESCRIPTION = [
  "Run one JavaScript program that calls this session's tools.",
  '',
  '`code` is the body of an async function: top-level `await` and `return` work. `tools.<name>(args)` calls any tool the session can call, cold ones held behind `ceulen_tools` included (search there for their arguments), and resolves to its structured value (see the shapes below); arguments follow that tool\'s declared schema (DSH\'s `bash` also requires `description`). Tool names are exact; use `tools[\'name\']` when the name is not a JavaScript identifier. A failed, blocked or denied call rejects with the tool\'s error text — use `Promise.allSettled()` to keep the calls that succeed, and when a call fails on its arguments retry the fallback shape inside `try { … } catch { … }` so the wrong variant costs no extra model round trip.',
  '',
  'Result shapes: `bash` → `{ exitCode, stdout: { text, truncated }, stderr: { text, truncated } }`, so the output is `r.stdout.text`, never `r.stdout`; a non-zero exit does not reject, check `exitCode`. `read` → `{ path, lines: [{ number, text }], totalLines }`. `web_search({ queries: [\'…\'] })` (an array, not `query`) → `{ content?, sources: [{ url, title?, snippet?, publishedAt?, summary? }], truncated }`; `content` is the provider\'s answer text when it gives one, and there is no `answer` field. An MCP tool (`mcp__<server>__<tool>`) → `{ content: [{ type: \'text\', text }], structuredContent? }` with no top-level data fields: use `structuredContent` when present, else `JSON.parse(r.content[0].text)` when that text is JSON.',
  '',
  'A successful `read_image` inside the program forwards the picture itself: its stored image rides this result within the deployment image count/byte limits, so generate with `web_image` and then `read_image` the file you chose in the same script. The calling route must accept image input; on a text-only route `read_image` fails closed instead of returning a picture. Other capture tools (`web_screenshot`, `web_interact`, `ux_audit`) still return no image to you; call those directly when you need to see the result.',
  '',
  '`await state.store({ key, value })` / `await state.load({ key })` keep small JSON values across codemode calls in this live session, lost on restart, so put anything you must keep in a file (≤256k chars per value, ≤1M total); both are async, and writes persist only when the script succeeds. The first line may be `// @options: {"timeout_ms": 60000, "max_output_chars": 4000}` (deadline up to 600s; default 120s).',
  '',
  '`await codemode.exit(null)` ends the script successfully from a nested helper (store writes made before it still commit); always `await` it so it unwinds at the call site. A failed script\'s error is trimmed to the message plus its own `<anonymous>:line:column` frame; Node/PTC stack internals are dropped.',
  '',
  '`console.log(...)` lines come back in a `<console_output>` block after the script output. Only the `return` value and console lines reach the model, so run independent calls in parallel and distill the return: pick fields and slice long strings (~1KB per key) instead of returning or `JSON.stringify`-ing whole results. A return plus console block past ~6k characters is middle-truncated and the full text spills to a file path named in the result. Calls already made are not undone when a script fails; calls still running when the script ends are cancelled. A script cannot start another codemode or run_code program.',
  '',
  'Prefer a direct tool call for one operation; use codemode for fan-out, filtering, or a deterministic loop over tool results.',
].join('\n')

/** Every other route: the text from before the flash tuning. */
const DESCRIPTION = [
  "Run one JavaScript program that calls this session's tools.",
  '',
  '`code` is the body of an async function: top-level `await` and `return` work. `tools.<name>(args)` calls any tool the session can call and resolves to its structured value (see the shapes below); arguments follow that tool\'s declared schema (DSH\'s `bash` also requires `description`). Tool names are exact; use `tools[\'name\']` when the name is not a JavaScript identifier. A failed, blocked or denied call rejects with the tool\'s error text — use `Promise.allSettled()` to keep the calls that succeed, and when a call fails on its arguments retry the fallback shape inside `try { … } catch { … }` so the wrong variant costs no extra model round trip.',
  '',
  'Result shapes: `bash` → `{ exitCode, stdout: { text, truncated }, stderr: { text, truncated } }`, so the output is `r.stdout.text`, never `r.stdout`; a non-zero exit does not reject, check `exitCode`. `read` → `{ path, lines: [{ number, text }], totalLines }`. `web_search({ queries: [\'…\'] })` (an array, not `query`) → `{ content?, sources: [{ url, title?, snippet?, publishedAt?, summary? }], truncated }`; `content` is the provider\'s answer text when it gives one, and there is no `answer` field.',
  '',
  'A successful `read_image` inside the program forwards the picture itself: its stored image rides this result within the deployment image count/byte limits, so generate with `web_image` and then `read_image` the file you chose in the same script. The calling route must accept image input; on a text-only route `read_image` fails closed instead of returning a picture. Other capture tools (`web_screenshot`, `web_interact`, `ux_audit`) still return no image to you; call those directly when you need to see the result.',
  '',
  '`await state.store({ key, value })` / `await state.load({ key })` keep small JSON values across codemode calls in this live session, lost on restart, so put anything you must keep in a file (≤256k chars per value, ≤1M total); both are async, and writes persist only when the script succeeds. The first line may be `// @options: {"timeout_ms": 60000, "max_output_chars": 4000}` (deadline up to 600s; default 120s).',
  '',
  '`await codemode.exit(null)` ends the script successfully from a nested helper (store writes made before it still commit); always `await` it so it unwinds at the call site. A failed script\'s error is trimmed to the message plus its own `<anonymous>:line:column` frame; Node/PTC stack internals are dropped.',
  '',
  '`console.log(...)` lines come back in a `<console_output>` block after the script output. Only the `return` value and console lines reach the model, so run independent calls in parallel and distill the return: pick fields and slice long strings (~1KB per key) instead of returning or `JSON.stringify`-ing whole results. A return plus console block past ~6k characters is middle-truncated and the full text spills to a file path named in the result. Calls already made are not undone when a script fails; calls still running when the script ends are cancelled. A script cannot start another codemode or run_code program.',
  '',
  'Prefer a direct tool call for one operation; use codemode for fan-out, filtering, or a deterministic loop over tool results.',
].join('\n')

const OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    text: { type: 'string' },
    ok: { type: 'boolean' },
    seconds: { type: 'number' },
    calls: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          name: { type: 'string' },
          detail: { type: 'string' },
          status: { type: 'string', enum: ['ok', 'error'] },
          ms: { type: 'number' },
          error: { type: 'string' },
        },
        required: ['name', 'detail', 'status', 'ms'],
      },
    },
    images: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          type: { type: 'string', enum: ['image'] },
          attachment: { type: 'object', additionalProperties: true },
        },
        required: ['type', 'attachment'],
      },
    },
  },
  required: ['text', 'ok', 'seconds', 'calls'],
}

function serviceOf<T>(ctx: PluginContext, name: string): T | undefined {
  try {
    return ctx.get(name, false) as T | undefined
  } catch {
    return undefined
  }
}

function codemodeTool(ctx: PluginContext, tuned = false) {
  return ceulenTool({
    name: 'codemode',
    description: tuned ? TUNED_DESCRIPTION : DESCRIPTION,
    parameters: objectSchema({
      code: { type: 'string', description: 'The JavaScript program: the body of an async function.' },
    }, ['code']),
    outputSchema: OUTPUT_SCHEMA,
    render: (_args, value): readonly ContentBlock[] => {
      const output = value as CodemodeValue
      const images: ContentBlock[] = (output.images ?? []).map(image => ({ type: 'image', attachment: image.attachment }))
      return [...text(output.text), ...images]
    },
    presentationMeta: (_args, value) => {
      const output = value as CodemodeValue
      return { calls: output.calls, ok: output.ok }
    },
    // The bare title is the point: `Codemode` plus the host's duration chip is
    // the whole header, the way Pi's block reads. `path` is how the host picks
    // the highlighter for a generic card's body.
    presentCall: raw => {
      const args = raw as { code?: unknown }
      const code = typeof args.code === 'string' ? args.code.replace(/\r/g, '').trimEnd() : ''
      return {
        card: 'generic',
        title: '',
        category: 'exec',
        // ponytail: an undocumented structural key; a TUI that ever validates
        // card shapes renders the script plain instead of highlighted.
        path: 'codemode.js',
        content: code.length === 0 ? [] : [{ type: 'text', text: code }],
      }
    },
    presentResult: (raw, result) => {
      const args = raw as { code?: unknown }
      const meta = result.meta as { calls?: unknown; ok?: unknown } | undefined
      if (meta === null || typeof meta !== 'object') return undefined
      const calls = Array.isArray(meta.calls) ? (meta.calls as CodemodeCall[]) : []
      const ok = meta.ok !== false
      const body = stripModelNotes(result.content.map(block => block.type === 'text' ? block.text : '').join('\n').trim())
      // A generic card has no exit pill, so a failed script keeps its status
      // line; a completed one drops it — the header already shows the time.
      const status = ok ? '' : (STATUS_LINE.exec(body)?.[0]?.trim() ?? '')
      const code = typeof args.code === 'string' ? args.code.replace(/\r/g, '').trimEnd() : ''
      const parts = [
        status,
        calls.length === 0 ? '' : formatCalls(calls),
        body.replace(STATUS_LINE, '').trim(),
        code.length === 0 ? '' : scriptTail(code),
      ]
      return {
        card: 'generic',
        title: '',
        category: 'exec',
        content: [
          { type: 'text', text: parts.filter(part => part.length > 0).join('\n\n') },
          ...result.content.filter(block => block.type === 'image'),
        ],
      }
    },
    concurrencySafe: false,
    async execute(raw, exec: ToolRunContext) {
      const args = raw as { code?: unknown }
      const code = typeof args.code === 'string' ? args.code : ''
      if (code.trim().length === 0) throw new Error('code must be a non-empty JavaScript program')
      const options = parseOptionsLine(code)
      // Re-checked per call so turning the toggle off stops new scripts even
      // before the next restart removes the schema.
      if (!loadSettingsSync().codemode.enabled) {
        throw new Error('codemode is disabled in Ceulen settings; enable it in /ceulen-config and restart DSH')
      }
      const runtime = serviceOf<PtcRuntimeLike>(ctx, 'ptcRuntime')
      if (runtime === undefined) {
        throw new Error('codemode needs the DSH PTC runtime; mount the ptc-runtime row (dsh-ptc-runtime-node)')
      }
      if (runtime.programFormat === 'repl') {
        throw new Error('codemode needs the function-body PTC runtime (executionMode: per-call); the persistent REPL runtime does not support top-level return')
      }
      const registry = serviceOf<RegistryLike>(ctx, 'tools')
      if (registry === undefined) throw new Error('the DSH tool registry is not mounted')

      const calls: CodemodeCall[] = []
      const session = exec.agent?.session
      const usage = { rawChars: 0 }
      const images = createImageSink()
      const functions = toolBindings(registry, exec, calls, usage, [...coldToolEntries(), ...nativeToolEntries()].map(entry => entry.name), images)
      const pending = new Map<string, Json>()
      let spec: unknown
      try {
        spec = runtime.resolve({
          program: wrapCompletion(code),
          bindings: [
            { global: 'tools', functions },
            stateBindings(session, { pending }),
            exitBindings(),
          ],
          cwd: session?.header?.cwd ?? process.cwd(),
          signal: exec.signal,
          sandboxPolicy: sessionSandboxPolicy(ctx, session),
          ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
        })
      } catch (error) {
        throw new Error(`codemode could not start: ${errorMessage(error)}`)
      }

      const startedAt = Date.now()
      const result = await runtime.run(spec)
      // The script settled: a nested call that finishes after this point cannot
      // belong to the result the model is about to see.
      images.close()
      const seconds = (Date.now() - startedAt) / 1000
      // Pi's exit(): a sentinel unwind is a successful end, not a failure.
      if (result.error !== undefined && result.error.kind === 'exception'
        && (result.error.message.split('\n')[0] ?? '').includes(EXIT_SENTINEL)) {
        result.error = undefined
      }
      // Pi's one-frame receipt: drop the PTC/Node internals, keep the script's frame.
      if (result.error !== undefined) {
        result.error = { ...result.error, message: trimScriptError(result.error.message) }
      }
      // Errors that teach recovery: name the close binding for a typo'd call.
      let taughtRecovery = false
      if (result.error !== undefined && result.error.kind === 'exception') {
        const suggestion = suggestBinding(result.error.message, Object.keys(functions))
        if (suggestion !== undefined) {
          result.error = { ...result.error, message: `${result.error.message} — did you mean 'tools.${suggestion}'?` }
          taughtRecovery = true
        }
      }
      if (result.error !== undefined && !taughtRecovery) {
        const hint = scriptErrorHint(result.error.kind, result.error.message)
        if (hint !== undefined) {
          result.error = { ...result.error, message: `${result.error.message} — ${hint}` }
        }
      }
      // Pi semantics: store writes commit only when the script succeeded.
      if (result.error === undefined && pending.size > 0) commitState(session, pending)
      const label = code.split('\n').map(line => line.trim()).find(line => line.length > 0) ?? 'script'
      logLine('codemode', `${clipOneLine(label, 100)} -> ${result.error === undefined ? 'ok' : result.error.kind}`)
      const emitted = images.finalize(serviceOf<{ imageLimits?: ImageLimitsLike }>(ctx, 'attachments')?.imageLimits)
      const value: CodemodeValue = {
        text: [renderResult(result, seconds, options.maxOutputChars ?? DEFAULT_OUTPUT_BUDGET, calls, usage.rawChars), ...emitted.notes].join('\n'),
        ok: result.error === undefined,
        seconds,
        calls: calls.map(call => ({ ...call })),
        ...(emitted.images.length === 0 ? {} : { images: emitted.images }),
      }
      return value
    },
  })
}

export function apply(ctx: PluginContext): void {
  const settings = loadSettingsSync()
  if (!isModuleEnabled('codemode', settings) || !settings.codemode.enabled) return
  if (ctx.tools.get?.('codemode') !== undefined) {
    logLine('codemode', 'a tool named codemode already exists; not registering')
    return
  }
  // Register immediately; `ctx.ptcRuntime` is resolved per call. A load-time
  // lookup races the ptc-runtime row (the headless boot saw it unset here even
  // though the row was composed), and the execute-time error is just as clear.
  const plain = codemodeTool(ctx)
  ctx.effect(() => ctx.tools.register(plain), 'ceulen codemode tool')
  addRouteVariant(plain, codemodeTool(ctx, true))

  // Experimental: nudge the model when consecutive steps each make one
  // read-only call. One ChainState per live top-level session.
  const agents = new Map<string, AgentLike>()
  const states = new Map<string, ChainState>()
  ctx.on('agent/created', (payload: { agent?: AgentLike }) => {
    if (payload?.agent !== undefined) agents.set(String(payload.agent.session.id), payload.agent)
  })
  ctx.on('agent/disposed', (payload: { agent?: AgentLike }) => {
    if (payload?.agent === undefined) return
    const key = String(payload.agent.session.id)
    agents.delete(key)
    states.delete(key)
    forgetState(key)
  })
  ctx.on('session/event', (session: { id?: string; header?: { parentSession?: string } } | undefined, event: { type?: string; data?: { turn?: number; step?: number; name?: unknown; arguments?: unknown } } | undefined) => {
    if (event?.type !== 'tool/call' || typeof event.data?.name !== 'string') return
    if (session === undefined || session.id === undefined) return
    if (session.header?.parentSession !== undefined) return
    const threshold = loadSettingsSync().codemode.chainHintAfter
    if (threshold <= 0) return
    const key = String(session.id)
    const agent = agents.get(key)
    if (agent === undefined) return
    const state = states.get(key) ?? createChainState()
    states.set(key, state)
    const argumentsJson = typeof event.data.arguments === 'string' ? event.data.arguments : JSON.stringify(event.data.arguments ?? {})
    const hint = noteToolCall(state, {
      turn: event.data.turn ?? 0,
      step: event.data.step ?? 0,
      name: event.data.name,
      arguments: argumentsJson,
    }, threshold)
    if (!hint) return
    const text = hintText(state.hintedLabels)
    // This observer runs inside the session's own append publication; appending
    // from here throws "cannot reenter while another append is being published".
    // A macrotask lands after that publication commits.
    const timer = setTimeout(() => {
      try {
        agent.inject({
          id: randomUUID(),
          role: 'user',
          content: [{ type: 'text', text }],
          // Never source.kind 'user': that would fake a human prompt.
          source: { kind: 'ceulen-codemode-hint', form: 'notice', summary: 'codemode hint' },
        })
        logLine('codemode', 'chain hint injected')
      } catch (error) {
        logLine('codemode', `chain hint failed: ${errorMessage(error)}`)
      }
    }, 0)
    timer.unref?.()
  })
}
