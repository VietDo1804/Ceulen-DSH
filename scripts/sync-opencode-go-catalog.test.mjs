import assert from 'node:assert/strict'
import { test } from 'node:test'
import { syncCatalog, syncProfile } from './sync-opencode-go-catalog.mjs'

const base = 'https://opencode.ai/inference/go/'
const bundled = { id: 'deepseek-v4-pro', provider: 'opencode-go', api: 'openai-completions', baseUrl: `${base}openai/v1`, compat: { supportsStore: false } }
const feed = (id, transport, path = 'openai/v1') => ({
  id, name: id, recommended_api: transport, api: { [transport]: { base_url: base + path } },
  limit: { context: 1_000_000, output: 65_536 }, modalities: { input: ['text', 'image/png'] },
})
const catalog = () => ({ 'openai-completions': { 'chat:deepseek-v4-pro': bundled } })

test('rebuilds missing Go entries after reinstall and preserves native metadata', () => {
  const chat = [feed('deepseek-v4-pro', 'chat-completions'), feed('new-chat', 'chat-completions'), feed('new-responses', 'responses'), feed('new-messages', 'messages', 'anthropic/v1')]
  const result = syncCatalog(catalog(), chat)
  assert.equal(result['openai-completions']['chat:deepseek-v4-pro'], bundled)
  assert.equal(result['openai-completions']['chat:new-chat'].baseUrl, `${base}openai/v1`)
  assert.equal(result['openai-responses']['chat:new-responses'].api, 'openai-responses')
  assert.equal(result['anthropic-messages']['chat:new-messages'].baseUrl, `${base}anthropic`)
  const snapshot = structuredClone(result)
  assert.deepEqual(syncCatalog(result, chat), snapshot)
})

test('rejects unrecognized transports and off-provider endpoints', () => {
  assert.throws(() => syncCatalog(catalog(), [feed('new-model', 'interactions')]), /No supported official transport/)
  const bad = feed('new-model', 'responses')
  bad.api.responses.base_url = 'https://example.org/inference/go/openai/v1'
  assert.throws(() => syncCatalog(catalog(), [bad]), /No supported official transport/)
})

test('replaces only the marked bare model list and refuses hand-edited entries', () => {
  const profile = `      opencode-go:
        apiKeyEnv: OPENCODE_GO_API_KEY
        # literal $& belongs to the user
        # Official Go chat catalog snapshot (2026-12-07); bare IDs keep bundled routing.
        models:
          - id: deepseek-v4-pro
          - id: retired
      deepseek:
        models:
          - id: retired
`
  const ids = ['first-new', 'deepseek-v4-pro']
  const result = syncProfile(profile, ids)
  assert.equal(result, profile.replace(' (2026-12-07)', '').replace('          - id: retired\n', '          - id: first-new\n'))
  assert.equal(syncProfile(result, ids), result)
  for (const gap of ['', '\n        # user comment\n']) {
    const custom = profile.replace('          - id: retired', `          - id: retired\n${gap}            name: User override`)
    assert.throws(() => syncProfile(custom, ids), /refusing to overwrite custom data/)
  }
  const unmanaged = profile.replace(/.*# Official Go chat catalog snapshot.*\n/, '')
  assert.equal(syncProfile(unmanaged, ids), unmanaged)
})
