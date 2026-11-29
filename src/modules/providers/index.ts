import type { PluginContext } from '../../core/types.js'
import { credential } from '../../core/credentials.js'
import { isModuleEnabled, loadSettingsSync } from '../../core/settings.js'
import { registerCommandSafe } from '../../core/tools.js'

export const name = 'ceulen-providers'
export const inject = ['commands', 'llm']

function routes(ctx: PluginContext): string[] {
  try {
    const list = ctx.llm?.listProviders?.() ?? []
    return list.map(entry => {
      if (typeof entry === 'string') return entry
      const record = entry as { id?: string; name?: string }
      return record.id !== undefined ? `${record.id}${record.name !== undefined && record.name !== record.id ? ` (${record.name})` : ''}` : String(entry)
    })
  } catch {
    return []
  }
}

function zaiText(ctx: PluginContext): string {
  const key = credential('ZAI_ANTHROPIC_API_KEY', 'ZAI_API_KEY')
  return [
    'Z.AI provider (configuration, not a ported adapter)',
    `ZAI key: ${key.value !== undefined ? `set (${key.source === 'dsh-credential' ? 'credential store' : 'env'})` : 'unset'}`,
    `registered routes: ${routes(ctx).join(', ') || '(none)'}`,
    '',
    'Declare the pi-ai catalog route in the profile patch (then restart dsh):',
    '',
    '- id: llm-pi-ai',
    '  config:',
    '    providers:',
    '      zai:',
    '        apiKeyEnv: ZAI_ANTHROPIC_API_KEY',
    '',
    'The installed pi-ai catalog supplies the GLM models, endpoint and reasoning levels, so /model lists them without a models: list.',
    'DSH does not expose ZCode request signing or an explicit prompt-cache switch; use the route as-is.',
  ].join('\n')
}

export function apply(ctx: PluginContext): void {
  if (!isModuleEnabled('zai', loadSettingsSync())) return
  registerCommandSafe(ctx, {
    name: 'zai',
    description: 'Show the Z.AI route/env and the llm-pi-ai recipe',
    handler() {
      return { kind: 'success', text: zaiText(ctx) }
    },
  })
}
