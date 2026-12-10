import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { chmodSync, existsSync, readFileSync, readdirSync, realpathSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const feedURL = 'https://opencode.ai/inference/go/v1/models'
const marker = '# Official Go chat catalog snapshot'
const managed = /^ {8}# Official Go chat catalog snapshot(?: \(\d{4}-\d{2}-\d{2}\))?; bare IDs keep bundled routing\.\r?\n {8}models:\r?\n(?: {10}- id: [a-z0-9][a-z0-9._-]*\r?\n)+/m
const route = /^ {6}opencode-go:\r?\n(?:(?: {8,}[^\r\n]*|[ \t]*)\r?\n)*/m
const origin = 'https://opencode.ai/inference/go/'
// Anthropic's SDK appends /v1/messages itself; the Go feed includes /v1.
const transports = {
  'chat-completions': ['openai-completions', 'openai/v1', 'openai/v1'],
  responses: ['openai-responses', 'openai/v1', 'openai/v1'],
  messages: ['anthropic-messages', 'anthropic/v1', 'anthropic'],
  'generate-content': ['google-generative-ai', 'google/v1beta', 'google/v1beta'],
}

export async function fetchGoChat() {
  const response = await fetch(feedURL, { redirect: 'error', signal: AbortSignal.timeout(10_000) })
  assert(response.ok, `Go catalog HTTP ${response.status}`)
  const { data } = await response.json()
  const chat = data.filter(model => model.type === 'chat')
  assert(chat.length, 'Go catalog returned no chat models')
  const ids = new Set()
  for (const { id } of chat) {
    assert(typeof id === 'string' && /^[a-z0-9][a-z0-9._-]*$/.test(id) && !ids.has(id), `Invalid or duplicate Go chat ID: ${id}`)
    ids.add(id)
  }
  return chat
}

function offered(model, key) {
  const spec = Object.hasOwn(transports, key) && transports[key]
  return spec && model.api?.[key]?.base_url === origin + spec[1] ? [spec[0], origin + spec[2]] : undefined
}

function generatedModel(model, api, baseUrl) {
  const { id, name, limit, capabilities, modalities, cost } = model
  assert(typeof name === 'string' && name.trim(), `No display name for ${id}`)
  assert(Number.isSafeInteger(limit?.context) && limit.context > 0, `Invalid context window for ${id}`)
  assert(Number.isSafeInteger(limit.output) && limit.output > 0, `Invalid output limit for ${id}`)
  const reasoning = capabilities?.reasoning
  const price = value => Number.isFinite(value) && value >= 0 ? value : 0
  return {
    id, name, api, baseUrl, type: 'chat', provider: 'opencode-go', ceulenGoSync: true,
    contextWindow: limit.context,
    // ponytail: cap new models at the old companion route's default until pi-ai ships tuned limits.
    maxTokens: Math.min(32_768, limit.output),
    reasoning: reasoning?.supported === true,
    input: modalities?.input?.some(value => value.startsWith('image/')) ? ['text', 'image'] : ['text'],
    ...(reasoning?.effort?.length ? { thinkingLevelMap: Object.fromEntries(['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'].map(level => {
      const effort = level === 'off' && reasoning?.effort?.includes('none') ? 'none' : level
      return [level, reasoning?.effort?.includes(effort) ? effort : null]
    })) } : {}),
    cost: {
      input: price(cost?.text?.input?.price), output: price(cost?.text?.output?.price),
      cacheRead: price(cost?.text?.input?.cache?.read), cacheWrite: price(cost?.text?.input?.cache?.write),
    },
    ...(api === 'openai-completions' ? { compat: { supportsStore: false, maxTokensField: 'max_tokens' } } : {}),
  }
}

export function syncCatalog(catalog, chat) {
  assert(catalog['openai-completions']?.['chat:deepseek-v4-pro']?.provider === 'opencode-go', 'Unrecognized installed pi-ai Go catalog layout')
  for (const model of chat) {
    const key = `chat:${model.id}`
    const groups = Object.values(catalog).filter(group => Object.hasOwn(group, key))
    assert(groups.length <= 1, `Duplicate installed Go chat ID: ${model.id}`)
    const existing = groups[0]?.[key]
    const choices = [...new Set([model.recommended_api, ...Object.keys(transports)])].flatMap(protocol => {
      const choice = offered(model, protocol)
      return choice ? [choice] : []
    })
    if (existing && !existing.ceulenGoSync && choices.some(([api, url]) => api === existing.api && url === existing.baseUrl)) continue
    assert(choices.length, `No supported official transport for ${model.id}; inspect the Go feed before updating`)
    const [api, baseUrl] = choices[0]
    catalog[api] ??= {}
    const group = catalog[api]
    group[key] = generatedModel(model, api, baseUrl)
    if (groups[0] && groups[0] !== group) delete groups[0][key]
  }
  return catalog
}

export function syncProfile(text, ids) {
  if (!text.includes(marker)) return text
  const block = text.match(route)?.[0]
  const match = block?.match(managed)
  // Blank lines and comments do not end a YAML collection; the next field does.
  const tail = match && block.slice(match.index + match[0].length).split(/^ {8}[^ #\t\r\n]/m, 1)[0]
  assert(match && !/^ {9,}\S/m.test(tail), 'Go snapshot marker must precede a bare models list under opencode-go; refusing to overwrite custom data')
  assert(!/^ {6}opencode-go-(?:chat|responses):/m.test(text), 'Remove the old Go companion routes before synchronizing')
  const eol = match[0].includes('\r\n') ? '\r\n' : '\n'
  const oldIds = [...match[0].matchAll(/- id: (.+)\r?$/gm)].map(([, id]) => id)
  const ordered = [...new Set([...oldIds.filter(id => ids.includes(id)), ...ids])]
  const replacement = [`        ${marker}; bare IDs keep bundled routing.`, '        models:', ...ordered.map(id => `          - id: ${id}`), ''].join(eol)
  return text.replace(block, () => block.replace(match[0], replacement))
}

function replaceFile(path, contents) {
  const mode = statSync(path).mode & 0o777
  const temporary = `${path}.${randomUUID()}.tmp`
  writeFileSync(temporary, contents, { mode, flag: 'wx' })
  try {
    chmodSync(temporary, mode)
    renameSync(temporary, path)
  } finally {
    if (existsSync(temporary)) unlinkSync(temporary)
  }
}

async function main() {
  const dshHome = process.env.DSH_HOME?.trim() || join(homedir(), '.dsh')
  const profiles = join(dshHome, 'profiles')
  const paths = (existsSync(profiles) ? readdirSync(profiles).map(name => join(profiles, name, 'cordis.patch.yml')) : [])
  paths.push(join(homedir(), '.hermes', 'dsh-acp-route.yml'))
  const configs = [...new Set(paths.filter(existsSync).map(path => realpathSync(path)))].map(path => [path, readFileSync(path, 'utf8')])
    .filter(([, text]) => text.includes(marker))
  if (!configs.length) {
    console.log('OpenCode Go: no managed model snapshots; skipped.')
    return
  }
  const dsh = process.argv[2]
  assert(dsh && process.argv.length === 3, 'Usage: node --experimental-import-meta-resolve scripts/sync-opencode-go-catalog.mjs "$(command -v dsh)"')
  const core = join(dirname(dirname(realpathSync(dsh))), 'package.json')
  assert.equal(JSON.parse(readFileSync(core, 'utf8')).name, '@deepseek-ai/dsh', 'Expected the installed npm DSH entrypoint')
  const adapter = createRequire(core).resolve('@deepseek-ai/dsh-llm-pi-ai/package.json')
  const entry = import.meta.resolve('@earendil-works/pi-ai/providers/all', pathToFileURL(adapter).href)
  const catalogPath = realpathSync(fileURLToPath(new URL('./data/opencode-go.json', entry)))
  const chat = await fetchGoChat()
  const ids = chat.map(model => model.id)
  const current = readFileSync(catalogPath, 'utf8')
  const catalog = JSON.parse(current)
  const before = JSON.stringify(catalog)
  const after = JSON.stringify(syncCatalog(catalog, chat))
  const changed = configs.map(([path, text]) => [path, text, syncProfile(text, ids)]).filter(([, text, next]) => text !== next)
  // Validate all plans first, then install transport metadata before any profile uses it.
  for (const [path, text] of [[catalogPath, current], ...configs]) {
    assert(readFileSync(path, 'utf8') === text, `${path} changed during sync; retry`)
  }
  if (after !== before) replaceFile(catalogPath, `${after}\n`)
  for (const [path, , next] of changed) replaceFile(path, next)
  console.log(`OpenCode Go: ${ids.length} chat models; ${configs.length} managed configs, ${changed.length} changed; installed catalog ${after === before ? 'unchanged' : 'updated'}.`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  await main()
}
