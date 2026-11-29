import type { PluginContext } from '../../core/types.js'
import { registerCommandSafe } from '../../core/tools.js'

/**
 * Compat fields a thinking-plus-tools loop needs. The DeepSeek API returns a
 * 400 without them, and the 400 reads as a model failure: pin them here so
 * `/ceulen doctor` can name the missing field instead of costing a session.
 */
export const TOOL_LOOP_COMPAT_FIELDS = [
  'supportsToolChoice',
  'requiresReasoningContentForToolCalls',
  'requiresAssistantContentForToolCalls',
] as const

export const DEEPSEEK_COMPAT: Record<(typeof TOOL_LOOP_COMPAT_FIELDS)[number], boolean> = {
  supportsToolChoice: false,
  requiresReasoningContentForToolCalls: true,
  requiresAssistantContentForToolCalls: true,
}

/** Pinned tool-loop compat: a route names one by provider id. */
const COMPAT: Record<string, Record<string, boolean>> = { deepseek: DEEPSEEK_COMPAT }

export interface CompatReport {
  route: string
  provider: string
  model?: string
  /** Declared flags (a boolean is present even when false). */
  present: string[]
  /** Required flags the recipe does not declare. */
  missing: string[]
  /** False when no recipe is pinned for the provider. */
  known: boolean
}

function splitRoute(route: string): { provider: string; model?: string } {
  const slash = route.indexOf('/')
  if (slash <= 0) return { provider: route.trim() }
  return { provider: route.slice(0, slash), model: route.slice(slash + 1) }
}

/**
 * Missing compat fields for one route. `compat` is injectable so a doctor test
 * (or a hand-written profile recipe) can check an incomplete set.
 */
export function compatReport(route: string, compat: Record<string, unknown> | undefined = COMPAT[splitRoute(route).provider]): CompatReport {
  const { provider, model } = splitRoute(route)
  const present = TOOL_LOOP_COMPAT_FIELDS.filter(field => typeof compat?.[field] === 'boolean')
  const missing = TOOL_LOOP_COMPAT_FIELDS.filter(field => typeof compat?.[field] !== 'boolean')
  return { route, provider, ...(model === undefined ? {} : { model }), present, missing, known: compat !== undefined }
}

/** One doctor line: route, flags present, flags missing (named). */
export function formatCompat(report: CompatReport): string {
  if (!report.known) return `compat: ${report.route}  no pinned recipe (expected: ${TOOL_LOOP_COMPAT_FIELDS.join(', ')})`
  const flags = `${report.present.length}/${TOOL_LOOP_COMPAT_FIELDS.length}`
  return report.missing.length === 0
    ? `compat: ${report.route}  flags ${flags}  missing: (none)`
    : `compat: ${report.route}  flags ${flags}  missing: ${report.missing.join(', ')}`
}

function deepseekText(): string {
  return [
    'DeepSeek provider recipe (configuration, not a ported adapter)',
    'The thinking-plus-tools loop needs three compat fields or the API returns 400:',
    ...TOOL_LOOP_COMPAT_FIELDS.map(field => `  ${field}: ${String(DEEPSEEK_COMPAT[field])}`),
    '',
    'Declare the route in the profile patch (then /reload):',
    '',
    '- id: llm-pi-ai',
    '  config:',
    '    providers:',
    '      deepseek:',
    '        api: openai-completions',
    '        baseURL: https://api.deepseek.com',
    '        apiKeyEnv: DEEPSEEK_API_KEY',
    '        compat:',
    ...TOOL_LOOP_COMPAT_FIELDS.map(field => `          ${field}: ${String(DEEPSEEK_COMPAT[field])}`),
    '',
    'Use /provider-compat <provider/model> to check a route; /ceulen doctor prints every route.',
  ].join('\n')
}

/** `/provider-compat`: the same check `/ceulen doctor` runs, for one route, with the recipe under it. */
export function registerProviderCompat(ctx: PluginContext): void {
  registerCommandSafe(ctx, {
    name: 'provider-compat',
    description: 'Show the tool-loop compat flags for a route (default: the session route)',
    input: { hint: '[provider/model]' },
    handler({ rawInput, agent }) {
      const requested = rawInput.trim()
      const route = requested.length > 0
        ? requested
        : agent?.options.provider !== undefined && agent.options.model !== undefined
          ? `${agent.options.provider}/${agent.options.model}`
          : 'deepseek'
      return { kind: 'success', text: `${formatCompat(compatReport(route))}\n\n${deepseekText()}` }
    },
  })
}
