import assert from 'node:assert/strict'
import { setTimeout as pause } from 'node:timers/promises'
import { credential } from '../lib/core/credentials.js'

// ponytail: fixed public corpus and three repeats; this is a smoke benchmark, not a crawler.
const cases = process.argv.includes('--canonical') ? [
  ['Live NASA article', 'https://science.nasa.gov/missions/webb/nasas-webb-takes-star-filled-portrait-of-pillars-of-creation/', 'NASA Webb Takes Star-Filled Portrait of Pillars of Creation', ['near-infrared', 'eagle nebula', 'protostars']],
  ['Live RFC PDF', 'https://www.rfc-editor.org/rfc/rfc9110.pdf', 'RFC 9110 HTTP Semantics PDF', ['field names', 'content negotiation', 'idempotent']],
] : [
  ['Static', 'https://example.com/', 'Example Domain', ['example domain', 'documentation']],
  ['Encyclopedia', 'https://en.wikipedia.org/wiki/Capybara', 'Capybara', ['hydrochoerus hydrochaeris', 'south america', 'rodent']],
  ['Docs', 'https://docs.python.org/3/library/functools.html', 'Python functools', ['lru_cache', 'singledispatch', 'total_ordering']],
  ['API reference', 'https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API', 'MDN Fetch API', ['fetch', 'request', 'response', 'cors']],
  ['News release', 'https://www.nasa.gov/news-release/nasas-webb-takes-star-filled-portrait-of-pillars-of-creation/', 'NASA Webb Takes Star-Filled Portrait of Pillars of Creation', ['near-infrared', 'eagle nebula', 'protostars']],
  ['GitHub README', 'https://github.com/psf/requests', 'Python Requests GitHub', ['http for humans', 'pip install requests', 'apache']],
  ['Public agency', 'https://www.who.int/news-room/fact-sheets/detail/measles', 'WHO Measles fact sheet', ['paramyxovirus', 'vaccination', 'pneumonia']],
  ['PDF', 'https://www.rfc-editor.org/rfc/pdfrfc/rfc9110.txt.pdf', 'RFC 9110 HTTP Semantics PDF', ['field names', 'content negotiation', 'idempotent']],
]
const urls = { deepseek: 'https://api.deepseek.com/v1/tools/fetch', brave: 'https://api.search.brave.com/res/v1/llm/context' }
const norm = (s) => { const u = new URL(s); return u.host.toLowerCase() + u.pathname.replace(/\/+$/, '') + u.search }
const countWords = (text) => text.trim().split(/\s+/).filter(Boolean).length
assert.equal(norm('https://Example.com/page/#section'), norm('http://example.com/page'))
assert.notEqual(norm('https://example.com/page?one'), norm('https://example.com/page?two'))
assert.equal(countWords('   '), 0)
if (process.argv.includes('--self-test')) process.exit(0)

const keys = { deepseek: credential('DEEPSEEK_API_KEY').value, brave: credential('BRAVE_API_KEY').value }
for (const [provider, key] of Object.entries(keys)) assert.ok(key, `${provider} API key is not available`)
const results = []
async function sample(provider, round, [label, url, title, anchors]) {
  const query = `${title} site:${new URL(url).hostname}`
  const headers = { accept: 'application/json', 'content-type': 'application/json', ...(provider === 'deepseek' ? { authorization: `Bearer ${keys.deepseek}` } : { 'x-subscription-token': keys.brave }) }
  const body = JSON.stringify(provider === 'deepseek' ? { url } : { q: query, count: 20, spellcheck: false, enable_local: false })
  const start = performance.now()
  const row = { provider, round, label, url, ...(provider === 'brave' ? { query } : {}), status: null }
  try {
    const response = await fetch(urls[provider], { method: 'POST', headers, body, signal: AbortSignal.timeout(20_000) })
    row.status = response.status
    const raw = await response.text()
    row.ms = Math.round(performance.now() - start)
    const data = JSON.parse(raw)
    if (response.ok) {
      const candidates = provider === 'brave' ? (data.grounding?.generic ?? []) : []
      const exact = candidates.filter(x => { try { return norm(x.url) === norm(url) } catch { return false } })
      const text = provider === 'deepseek' ? (typeof data.content === 'string' ? data.content : '') : exact.flatMap(x => x.snippets ?? []).join('\n')
      if (provider === 'brave') {
        row.exactMatch = exact.length > 0
        row.sourceCount = candidates.length
        row.firstSources = candidates.slice(0, 4).map(x => x.url)
        row.nearMatches = candidates.filter(x => { try { return new URL(x.url).hostname === new URL(url).hostname } catch { return false } }).slice(0, 8).map(x => x.url)
      }
      row.words = countWords(text)
      row.anchors = anchors.filter(a => text.toLowerCase().replace(/\s+/g, ' ').includes(a))
      row.anchorTotal = anchors.length
      row.sample = text.slice(0, 350)
    } else {
      row.error = String(data.error?.detail ?? data.error?.message ?? data.message ?? data.detail ?? response.statusText).slice(0, 240)
    }
  } catch (error) {
    row.ms ??= Math.round(performance.now() - start)
    row.error = `${error.name}: ${error.message}`
  }
  results.push(row)
}
const startedAt = new Date().toISOString()
for (let round = 1; round <= 3; round++) {
  for (const [i, item] of cases.entries()) {
    for (const provider of (i + round) % 2 ? ['deepseek', 'brave'] : ['brave', 'deepseek']) {
      await sample(provider, round, item)
      await pause(250)
    }
  }
}
process.stdout.write(JSON.stringify({ startedAt, endedAt: new Date().toISOString(), cases, results }, null, 2) + '\n')
