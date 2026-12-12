/**
 * Role-aware delegation for DSH.
 *
 * Ceulen's subagent module ships five role presets (planner, reviewer, scout,
 * tester, worker) plus function-based model routing. DSH already owns child
 * execution, continuation, background notices, and fan-out, so this adapter
 * only adds what the native tools lack: the role persona and the role's
 * provider/model route. `delegate` starts a native spawn child through
 * `ctx.subagents`; `subagent`/`subagent_fork`/`workflow` stay untouched.
 */
import { resolve } from 'node:path'
import type { AgentLike, PluginContext } from '../../core/types.js'
import { isModuleEnabled, loadSettingsSync, type CeulenSettings } from '../../core/settings.js'
import { asRecord, ceulenTool, cwdOf, objectSchema, registerCommandSafe, registerPromptSection, registerToolSafe, errorMessage } from '../../core/tools.js'
import { displayPath, settingsPath } from '../../core/paths.js'
import { logLine } from '../../core/log.js'
import { agentRoute } from '../../core/route.js'
import { steeredRouteName } from '../../core/variants.js'
import { describeRoute, resolveRole, roleByName, roleNames, REVIEWER_SCHEMA, ROLES, type RoleDefinition } from './roles.js'
import { contractBlock, parseTypedReply, type SchemaNode } from './schema.js'
import { BeforeActivation, installOrchestrator, type Orchestration, type TeamCall } from './orchestrator.js'
import { installNudges } from './nudge.js'
import { HARD_READ_ONLY, installReadOnlyRoles, READ_ONLY_NOTE } from './readonly.js'
import { runInHerdr, type HerdrPermission, type HerdrRoute } from './herdr.js'
import { herdrEnv } from '../../core/herdr.js'
import { planActive } from '../../core/plan-mode.js'
import { getPonytailInstructions } from '../../vendor/ceulen/ponytail/instructions.js'
import { composeRulesBlock, loadRules, type RuleModel } from '../../vendor/ceulen/rules/rules.js'

export const name = 'ceulen-subagent'
export const inject = ['tools', 'commands', 'systemPrompt']

/**
 * Structural view of the DSH subagent service (`ctx.subagents`). Requests are
 * borrowed from `@deepseek-ai/dsh-subagent`; the bundle imports no harness
 * package at runtime, so only the call shape this adapter uses is declared.
 */
interface SubagentRuntimeLike {
  /** Host depth setting; the native tool applies the same cap per delegation. */
  resolveMaxDepth?(configured?: number | 'provider-managed'): number | undefined
  startActivation(spec: Record<string, unknown> & {
    provider: string
    label: string
    request: Record<string, unknown>
    signal: AbortSignal
    delivery: 'parent'
  }): Promise<{ readonly childId: unknown }>
  /** The native `send_message`: to a settled continuable child it starts a new turn. */
  sendMessage?(sender: unknown, targetId: string, content: readonly { type: 'text'; text: string }[], options: { signal: AbortSignal }): Promise<unknown>
  /** The session id behind a name of the caller's tree (`agent-2`, `worker-1`). */
  resolveName?(caller: unknown, name: string, signal: AbortSignal): Promise<unknown>
  /** Stop a child's current run under its exact live ancestor; context and inbox stay. */
  interrupt?(targetSessionId: string, authority: { kind: 'ancestor'; agent: unknown } | { kind: 'user' }): void
}

const HERDR_HINT = 'This session runs inside a herdr pane: `delegate` with `runner: "herdr"` runs the child as a headless DSH in a visible pane beside this one and returns its final answer when it ends (it blocks this call). Use it only when the user wants to watch the child work; read the herdr skill before driving panes by hand.'

/**
 * Read-only roles keep a read-only sandbox in a herdr pane; plan mode makes every role read-only.
 * A native child is held read-only for the reviewer and the scout only (`readonly.ts`).
 */
const READ_ONLY_ROLES = new Set(['planner', 'reviewer', 'scout'])

const ROLE_HINTS = 'planner (design, no edits), reviewer (independent review, read-only sandbox), scout (codebase recon, read-only sandbox), tester (verification), worker (isolated implementation)'

/** What a rule set says, wherever its files are: a copy of the project holds the same rules under other paths. */
function rulesText(model: RuleModel): string {
  return JSON.stringify(model.rules.map(rule => [rule.name, rule.description, rule.body, rule.sticky]))
}

/**
 * Policy a child's own system prompt does not hold, prepended to its task.
 *
 * A native child is a session of this process: the ponytail and rules modules
 * write its system prompt as they write the lead's, so the same text in the
 * task was a second copy (10k of a 14k first message in the 2026-12 logs, the
 * brief last). `nativeCwd` is where such a child runs. It still gets the
 * lead's rules when its own directory yields other rules: a `cwd` elsewhere,
 * or an isolated copy, which leaves out ignored rule files.
 *
 * A herdr child (no `nativeCwd`) is a headless DSH without this bundle: no
 * extension and no session prompt, so it gets the discipline and the rules.
 *
 * Both follow the child's model (`route`), as they do in a system prompt: the
 * discipline goes to a steered route, and a rule with `when-model` to its
 * models (`tuned` = the steered routes). Fail-open: policy loading can never block a dispatch.
 */
function inheritedPolicy(settings: CeulenSettings, cwd: string, route: string | undefined, nativeCwd?: string): string {
  try {
    const native = nativeCwd !== undefined
    const parts: string[] = []
    const ponytailHeld = native && isModuleEnabled('ponytail', settings)
    if (!ponytailHeld && steeredRouteName(route) && process.env.PONYTAIL_SUBAGENT_SCOPE !== 'off' && settings.ponytail.level !== 'off') {
      parts.push(getPonytailInstructions(settings.ponytail.level))
    }
    // The parent session's project rules, not those of the harness process cwd.
    const model = loadRules(cwd)
    const rules = composeRulesBlock(model, cwd, route, settings.steering.models)
    const held = native && isModuleEnabled('rules', settings) && (nativeCwd === cwd || rulesText(loadRules(nativeCwd)) === rulesText(model))
    if (rules !== undefined && !held) parts.push(rules)
    return parts.join('\n\n')
  } catch {
    return ''
  }
}

function composePrompt(role: RoleDefinition, task: string, policy = '', schema?: SchemaNode): string {
  const contract = schema === undefined ? '' : `\n\n---\n\n${contractBlock(schema)}`
  const held = HARD_READ_ONLY.has(role.name) ? `\n\n${READ_ONLY_NOTE}` : ''
  return `You are the "${role.name}" subagent role.\n\n${role.persona}${held}${policy === '' ? '' : `\n\n---\n\n${policy}`}${contract}\n\n---\n\n${task}`
}

function asSchema(value: unknown): SchemaNode | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'object' || Array.isArray(value)) throw new Error('schema must be an object (subset: type, required, properties, items, enum)')
  return value as SchemaNode
}

function labelFor(args: Record<string, unknown>, role: RoleDefinition): string {
  const description = typeof args.description === 'string' ? args.description.trim() : ''
  if (description.length === 0) return `${role.name} delegation`
  return description.length <= 80 ? description : `${description.slice(0, 79)}…`
}

function promptText(): string {
  try {
    const settings = loadSettingsSync()
    if (!isModuleEnabled('subagent', settings)) return ''
    // The roles, their routes and when to use `subagent` instead are in the
    // `delegate` tool's own description; a section saying it again cost 690
    // characters in every request.
    return herdrEnv() === undefined ? '' : HERDR_HINT
  } catch {
    return ''
  }
}

function roleLines(settings: CeulenSettings): string[] {
  return ROLES.map(role => {
    const resolution = resolveRole(role.name, settings.subagent)
    const route = resolution === undefined ? '?' : describeRoute(resolution)
    return `  ${role.name.padEnd(8)} ${route.padEnd(30)} ${role.description}`
  })
}

function roleDetail(settings: CeulenSettings, role: RoleDefinition): string[] {
  const resolution = resolveRole(role.name, settings.subagent)
  if (resolution === undefined) return [`unknown role ${role.name}`]
  const first = resolution.candidates[0]
  const chain = first === undefined
    ? 'parent route'
    : first === resolution.selector ? first : `${resolution.selector} -> ${resolution.candidates.join(' -> ')}`
  const tools = role.name === 'worker' ? 'full'
    : role.name === 'tester' ? 'read + scratch writes (advisory)'
      : HARD_READ_ONLY.has(role.name) ? 'read-only (enforced: read-only sandbox, edits refused)' : 'read-only (advisory)'
  const lines = [
    `${role.name}: ${role.description}`,
    `  selector: ${resolution.selector}${resolution.selector === role.model ? ' (role default)' : ''}`,
    `  chain: ${chain}`,
    `  route: ${describeRoute(resolution)}`,
    `  thinking: ${resolution.thinking}${resolution.route === undefined ? ' (advisory: an inherited parent route keeps its effort)' : ''}`,
    `  preset: ${settings.subagent.presets[role.name] ?? 'parent composition'}`,
  ]
  if (resolution.unresolved.length > 0) lines.push(`  unresolved: ${resolution.unresolved.join(', ')}`)
  lines.push(`  tools: ${tools}`)
  return lines
}

function parentRoute(agent: AgentLike | undefined): string {
  const provider = agent?.options.provider
  const model = agent?.options.model
  return provider !== undefined && model !== undefined ? `${provider}/${model}` : 'unknown'
}

function herdrRoute(resolution: NonNullable<ReturnType<typeof resolveRole>>, agent: AgentLike): HerdrRoute | undefined {
  if (resolution.route !== undefined) return { provider: resolution.route.provider, model: resolution.route.model, effort: resolution.thinking }
  const { provider, model } = agent.options
  return provider !== undefined && model !== undefined ? { provider, model, effort: resolution.thinking } : undefined
}

function renderHerdr(role: string, value: Record<string, unknown>) {
  const head = `${role} child in herdr pane ${String(value.pane)} exited ${String(value.exitCode)} after ${String(value.toolCalls)} tool calls (${String(value.permission)}, ${String(value.reason)})${value.paneKept === true ? '; pane kept open for inspection' : ''}. Run files: ${String(value.runDir)}`
  const text = typeof value.text === 'string' && value.text.trim() !== '' ? value.text : '(no final text)'
  return [{ type: 'text' as const, text: `${head}\n\n${text}` }]
}

function delegateTool(service: SubagentRuntimeLike, ctx: PluginContext, herdr: boolean, orchestration: Orchestration) {
  return ceulenTool({
    name: 'delegate',
    description: `Delegate a self-contained task to a Ceulen role preset running in a fresh context: ${ROLE_HINTS}. The role persona is prepended to the task, and the child's provider/model route comes from the Ceulen subagent settings (an unset route inherits this session). Pass \`schema\` to make the child answer with one JSON object (the reviewer role has a default verdict/findings schema); validate the reply with \`validate_schema\`. This tool starts an independently managed subagent and immediately returns its id; the runtime notifies you when it finishes. Use native \`subagent\` for plain delegation and \`subagent_fork\` when the child needs the current conversation.`,
    parameters: objectSchema({
      role: {
        type: 'string',
        enum: roleNames(),
        description: 'Role preset. reviewer and scout run in a read-only sandbox and cannot edit; planner designs without editing; worker implements; tester verifies.',
      },
      task: {
        type: 'string',
        description: 'Complete, self-contained task for the child. It does not see this conversation.',
      },
      description: {
        type: 'string',
        description: 'Short 3-5 word label for the delegated task, for display.',
      },
      cwd: {
        type: 'string',
        description: 'Initial child working directory. Relative paths use your current directory; omitted inherits it.',
      },
      schema: {
        type: 'object',
        description: 'Optional reply schema (subset: type, required, properties, items, enum). Appended to the child prompt; check the reply with validate_schema.',
      },
      agent: {
        type: 'string',
        description: 'Orchestrator mode: the team name of an agent that gets this brief as its next task, with its context intact (worker-1). Omit to start a new agent. If it is busy the brief waits in its queue.',
      },
      name: {
        type: 'string',
        description: 'Orchestrator mode: a name for the new agent (lower-case letters, digits, hyphens: worker-tax). Default: <role>-<n>.',
      },
      mode: {
        type: 'string',
        enum: ['queue', 'interrupt'],
        description: 'Orchestrator mode, for a busy `agent`: queue (default) delivers the brief when it reports; interrupt parks its running task for this one and resumes it afterwards.',
      },
      priority: {
        type: 'string',
        enum: ['high', 'normal', 'low'],
        description: 'Orchestrator mode: where a queued brief stands in the queue. Default normal.',
      },
      isolate: {
        type: 'boolean',
        description: 'Orchestrator mode, new worker or tester only: it works in its own copy of the project, so it can write files another agent is writing right now. Its changes are merged into the project when it hands off. Needs a git repository.',
      },
      ...(herdr ? {
        runner: {
          type: 'string',
          enum: ['native', 'herdr'],
          description: 'native (default): background DSH child. herdr: headless DSH child in a visible herdr pane beside this one; the call waits and returns its final answer. Only when the user wants to watch it.',
        },
      } : {}),
    }, ['role', 'task']),
    outputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        kind: { type: 'string', enum: ['activation', 'herdr', 'assigned', 'queued', 'interrupting', 'message'] },
        subagentId: { type: 'string' },
        agent: { type: 'string' },
        note: { type: 'string' },
        pane: { type: 'string' },
        exitCode: { type: 'number' },
        text: { type: 'string' },
        reason: { type: 'string' },
        toolCalls: { type: 'number' },
        permission: { type: 'string' },
        runDir: { type: 'string' },
        paneKept: { type: 'boolean' },
      },
      required: ['kind', 'subagentId'],
    },
    render(args, value) {
      const role = typeof (args as { role?: unknown }).role === 'string' ? String((args as { role: string }).role) : 'role'
      if ((value as { kind?: unknown }).kind === 'herdr') return renderHerdr(role, value as Record<string, unknown>)
      const id = typeof (value as { subagentId?: unknown }).subagentId === 'string' ? (value as { subagentId: string }).subagentId : '?'
      const out = value as { kind?: unknown; agent?: unknown; note?: unknown }
      const named = typeof out.agent === 'string' ? out.agent : undefined
      if (out.kind !== 'activation' && named !== undefined) return [{ type: 'text', text: typeof out.note === 'string' ? out.note : `${String(out.kind)}: ${named}` }]
      return [{ type: 'text', text: named === undefined ? `started ${role} subagent ${id}` : `started ${role} agent ${named} (${id}). Address it as "${named}".` }]
    },
    concurrencySafe: true,
    async execute(args, exec) {
      const input = asRecord(args)
      const role = roleByName(String(input.role ?? ''))
      if (role === undefined) throw new Error(`unknown role; choose one of: ${roleNames().join(', ')}`)
      const task = typeof input.task === 'string' ? input.task.trim() : ''
      if (task.length === 0) throw new Error('task must be a non-empty string')
      const agent = exec.agent
      if (agent === undefined) throw new Error('delegate requires a calling agent')

      const settings = loadSettingsSync()
      const resolution = resolveRole(role.name, settings.subagent)
      if (resolution === undefined) throw new Error(`role ${role.name} is not configured`)
      if (resolution.unresolved.length > 0) {
        logLine('subagent', `role ${role.name} unresolved entries: ${resolution.unresolved.join(', ')}`)
      }

      const given = asSchema(input.schema)
      const schemaFor = (name: string): SchemaNode | undefined => given ?? (name === 'reviewer' ? REVIEWER_SCHEMA : undefined)
      /** Start a native child of `as` on a finished brief; `teamName` is its name in the lead's tree. */
      const start = async (as: RoleDefinition, briefed: string, teamName?: string, ownCwd?: string, override?: { provider: string; model: string; reasoningEffort?: string }, current = settings): Promise<string> => {
        const route = resolveRole(as.name, current.subagent)
        if (route === undefined) throw new Error(`role ${as.name} is not configured`)
        // Adaptive routing (orchestrator only): an allowlisted tuple replaces this role's route for one fresh child.
        const effective = override === undefined ? route.route : { provider: override.provider, model: override.model, reasoningEffort: override.reasoningEffort }
        const effectiveThinking = override?.reasoningEffort ?? route.thinking
        const childCwd = ownCwd ?? (typeof input.cwd === 'string' && input.cwd.trim().length > 0 ? input.cwd.trim() : undefined)
        let request: Record<string, unknown>
        try {
          request = {
            prompt: [{ type: 'text', text: composePrompt(as, briefed, inheritedPolicy(current, cwdOf(exec), effective === undefined ? agentRoute(agent) : `${effective.provider}/${effective.model}`, resolve(cwdOf(exec), childCwd ?? '')), schemaFor(as.name)) }],
            parent: agent,
            signal: exec.signal,
          }
          const preset = current.subagent.presets[as.name]
          if (preset !== undefined) request.agentPreset = preset
          if (childCwd !== undefined) request.cwd = childCwd
          const maxDepth = typeof service.resolveMaxDepth === 'function' ? service.resolveMaxDepth() : undefined
          if (maxDepth !== undefined) request.maxDepth = maxDepth
          if (effective !== undefined) {
            request.agentOptions = {
              provider: effective.provider,
              model: effective.model,
              reasoningEffort: effectiveThinking,
            }
          }
          if (teamName !== undefined) request.name = teamName
        } catch (error) {
          if (override && !exec.signal.aborted) throw new BeforeActivation('could not prepare alternative', { cause: error })
          throw error
        }

        // DSH 0.2.2-rc.5 reads prompt, parent and the rest from the spec itself;
        // earlier cores read them from `request`. Sent only as `request`, every
        // delegation failed on rc.5 with "Cannot read properties of undefined
        // (reading 'id')" at the parent check, so both shapes go out.
        const activation = await service.startActivation({
          ...request,
          provider: 'spawn',
          label: labelFor(input, as),
          request,
          signal: exec.signal,
          delivery: 'parent',
        })
        const subagentId = String(activation.childId)
        logLine('subagent', `started ${as.name} ${teamName === undefined ? '' : `${teamName} `}${subagentId} via ${effective === undefined ? describeRoute(route) : `${effective.provider}/${effective.model}:${effectiveThinking}`}`)
        return subagentId
      }

      // Team-lead mode: the brief is checked, admitted against the plan, and
      // routed to a new agent, an agent of the team, its queue, or an interrupt.
      if (orchestration.active(agent) && input.runner !== 'herdr') {
        const call: TeamCall = {
          role: role.name,
          task,
          label: labelFor(input, role),
          ...(typeof input.agent === 'string' && input.agent.trim() !== '' ? { agent: input.agent.trim() } : {}),
          ...(typeof input.name === 'string' && input.name.trim() !== '' ? { name: input.name.trim() } : {}),
          ...(input.mode === 'interrupt' || input.mode === 'queue' ? { mode: input.mode } : {}),
          ...(input.priority === 'high' || input.priority === 'low' || input.priority === 'normal' ? { priority: input.priority } : {}),
          ...(input.isolate === true ? { isolate: true } : {}),
          typed: name => schemaFor(name) !== undefined,
          customCwd: typeof input.cwd === 'string' && input.cwd.trim() !== '',
          start: (name, teamName, briefed, ownCwd, routeOverride, current) => start(roleByName(name) ?? role, briefed, teamName, ownCwd, routeOverride, current),
        }
        if (call.isolate === true && typeof input.cwd === 'string' && input.cwd.trim().length > 0) throw new Error('`isolate` and `cwd` cannot be combined: the copy takes the place of your working directory.')
        return orchestration.dispatch(agent, call, exec)
      }
      if (typeof input.agent === 'string' && input.agent.trim() !== '') throw new Error('`agent` gives a brief to an agent of an orchestrator team, and this session is not in that mode (/orchestrator on). Leave it out to start a child.')

      const schema = schemaFor(role.name)
      // In team-lead mode the task must be a full brief; it gains the handoff block.
      const briefed = orchestration.brief(agent, task, schema !== undefined, role.name)
      // ... and a worker or tester waits for the user's approval of the plan it belongs to.
      await orchestration.admit(agent, role.name, task, exec)
      if (input.runner === 'herdr') {
        const pane = herdrRoute(resolution, agent)
        const prompt = composePrompt(role, briefed, inheritedPolicy(settings, cwdOf(exec), pane === undefined ? undefined : `${pane.provider}/${pane.model}`), schema)
        const cwd = typeof input.cwd === 'string' && input.cwd.trim().length > 0 ? resolve(cwdOf(exec), input.cwd.trim()) : cwdOf(exec)
        const permission: HerdrPermission = READ_ONLY_ROLES.has(role.name) || planActive(ctx, agent) ? 'read-only' : 'workspace-write'
        return runInHerdr({ role: role.name, label: labelFor(input, role), prompt, cwd, route: pane, permission, signal: exec.signal })
      }
      const subagentId = await start(role, briefed)
      return { kind: 'activation', subagentId }
    },
  })
}

function commandHandler(settings: CeulenSettings, rawInput: string, agent: AgentLike | undefined) {
  const requested = rawInput.trim().split(/\s+/).filter(Boolean)[0]
  if (requested !== undefined) {
    const role = roleByName(requested)
    if (role === undefined) return { kind: 'error' as const, text: `unknown role "${requested}"; choose one of: ${roleNames().join(', ')}` }
    return { kind: 'success' as const, text: roleDetail(settings, role).join('\n') }
  }
  return {
    kind: 'success' as const,
    text: [
      'Subagent roles (delegate tool):',
      ...roleLines(settings),
      '',
      `Parent route: ${parentRoute(agent)}`,
      `Settings: ${displayPath(settingsPath())}`,
      'Routes: subagent.roles (fast/coder/smart), subagent.models (<role> -> selector), subagent.thinking (<role> -> effort).',
      'Presets: subagent.presets (<role> -> DSH preset id); omission inherits the parent composition. /subagent <role> shows it.',
      'Native subagent, subagent_fork, and workflow remain for plain, forked, and batch delegation.',
    ].join('\n'),
  }
}

export function apply(ctx: PluginContext): void {
  if (!isModuleEnabled('subagent', loadSettingsSync())) return

  let runtime: SubagentRuntimeLike | undefined
  const orchestration = installOrchestrator(ctx, {
    resume(lead, childId, text) {
      if (typeof runtime?.sendMessage !== 'function') return Promise.reject(new Error('this host cannot message a child'))
      return runtime.sendMessage(lead, childId, [{ type: 'text', text }], { signal: new AbortController().signal })
    },
    async resolve(lead, ref, signal) {
      if (typeof runtime?.resolveName !== 'function') return undefined
      const id = await runtime.resolveName(lead, ref, signal ?? new AbortController().signal)
      return id === undefined || id === null ? undefined : String(id)
    },
    interrupt(lead, childId) {
      if (typeof runtime?.interrupt !== 'function') throw new Error('this host cannot interrupt a child')
      runtime.interrupt(childId, { kind: 'ancestor', agent: lead })
    },
    routes() {
      const settings = loadSettingsSync()
      return ROLES.map(role => {
        const resolution = resolveRole(role.name, settings.subagent)
        return `${role.name} ${resolution === undefined ? '?' : describeRoute(resolution)}`
      }).join(' · ')
    },
  })
  installNudges(ctx)
  installReadOnlyRoles(ctx)

  registerPromptSection(ctx, {
    name: 'ceulen:subagent',
    order: 115,
    text: promptText,
  })

  registerCommandSafe(ctx, {
    name: 'subagent',
    description: 'Show Ceulen subagent roles and their model routes',
    input: { hint: '[role]' },
    handler({ rawInput, agent }) {
      try {
        return commandHandler(loadSettingsSync(), rawInput, agent)
      } catch (error) {
        return { kind: 'error', text: errorMessage(error) }
      }
    },
  })

  // The reply validator rides the tools service, not the subagent service: a
  // parent can check any child text it received, and the delegate adapter has
  // no final-text hook to validate in place.
  registerToolSafe(ctx, ceulenTool({
    name: 'validate_schema',
    description: 'Validate a delegated child\'s reply against the schema you passed to delegate and return the parsed object. Fails loudly, naming the failing field — never a silent pass.',
    parameters: objectSchema({
      schema: { type: 'object', description: 'The schema passed to delegate (subset: type, required, properties, items, enum).' },
      text: { type: 'string', description: "The child's final reply text." },
    }, ['schema', 'text']),
    outputSchema: { type: 'object' },
    async execute(raw) {
      const args = raw as { schema?: unknown; text?: unknown }
      const schema = asSchema(args.schema)
      if (schema === undefined) throw new Error('schema must be an object (subset: type, required, properties, items, enum)')
      const text = typeof args.text === 'string' ? args.text : ''
      if (text.trim() === '') throw new Error("text must be the child's final reply")
      return parseTypedReply(schema, text)
    },
  }))

  let registered = false
  try {
    ctx.inject(['subagents'], child => {
      if (registered) return
      let service: SubagentRuntimeLike | undefined
      try {
        service = child.get('subagents', false) as SubagentRuntimeLike | undefined
      } catch {
        return
      }
      if (service === undefined || typeof service.startActivation !== 'function') return
      runtime = service
      const tool = registerToolSafe(child, delegateTool(service, ctx, herdrEnv() !== undefined, orchestration))
      if (tool.actual === 'delegate') registered = true
    })
  } catch {
    // Optional service: a headless composition may not mount delegation.
  }
}
