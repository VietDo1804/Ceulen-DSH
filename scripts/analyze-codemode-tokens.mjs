// Measure what codemode saves against direct tool calls, from DSH session logs.
// Usage: node scripts/analyze-codemode-tokens.mjs [dir]
// `dir` is a sessions root, one project's folder or one session folder; default: $DSH_HOME/sessions (every project).
// Reads only counts, sizes and token usage: no prompt or result text is printed. Logs are multi-frame zstd, so it needs zstdcat.
//
// The counts are exact: a codemode result carries the list of calls its script made (`meta.calls`).
// The comparison is an estimate: it assumes the model would have made the same calls directly, at the
// calls-per-step rate measured in the sessions that never used codemode.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const root = process.argv[2] || `${process.env.DSH_HOME || `${process.env.HOME}/.dsh`}/sessions`
const LIKE = new Set(['bash', 'read', 'grep', 'glob']) // the tools both ways use most, for a like-for-like size

function logs(dir, depth = 0) {
  const entries = fs.readdirSync(dir, { withFileTypes: true })
  const own = entries.filter(e => e.isFile() && e.name.endsWith('.jsonl.zstd')).map(e => path.join(dir, e.name))
  if (own.length > 0 || depth >= 2) return own.slice(0, 1)
  return entries.filter(e => e.isDirectory()).flatMap(e => logs(path.join(dir, e.name), depth + 1))
}

function readSession(file) {
  let text
  try { text = execFileSync('zstdcat', [file], { maxBuffer: 1 << 30 }).toString() } catch { return undefined }
  const s = { created: 0, fake: false, steps: new Map(), calls: [] }
  const pending = new Map()
  for (const line of text.split('\n')) {
    if (!line) continue
    let e
    try { e = JSON.parse(line) } catch { continue }
    const d = e.data ?? {}
    const key = `${d.turn ?? 0}:${d.step ?? 0}`
    if (e.type === 'assistant/message') {
      const u = d.usage ?? d.message?.usage ?? {}
      if (d.message?.source?.provider === 'fake') s.fake = true
      s.created ||= e.time
      // inputTokens leaves cache reads out, so a step's context is the two together.
      s.steps.set(key, { context: (u.inputTokens ?? 0) + (u.cacheReadTokens ?? 0), cached: u.cacheReadTokens ?? 0 })
    } else if (e.type === 'tool/call') {
      pending.set(d.callId, { name: d.name, key, args: (d.arguments ?? '').length })
    } else if (e.type === 'tool/result') {
      const call = pending.get(d.message?.toolCallId)
      if (!call) continue
      const chars = (d.message?.content ?? []).reduce((n, part) => n + (part.type === 'text' ? (part.text ?? '').length : 0), 0)
      const nested = call.name === 'codemode' && Array.isArray(d.meta?.calls) ? d.meta.calls.map(c => c.name) : undefined
      s.calls.push({ ...call, chars, nested, error: d.message?.isError === true })
    }
  }
  return s.steps.size > 0 && !s.fake ? s : undefined
}

const sum = values => values.reduce((a, b) => a + b, 0)
const mean = values => (values.length ? sum(values) / values.length : 0)
const median = values => (values.length ? [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] : 0)
const n = value => Math.round(value).toLocaleString('en-US')
const pct = (part, whole) => `${whole ? Math.round((part / whole) * 100) : 0}%`
const day = ms => new Date(ms).toISOString().slice(0, 10)
const tokens = value => (value >= 1e9 ? `${(value / 1e9).toFixed(2)}B` : value >= 1e6 ? `${(value / 1e6).toFixed(1)}M` : n(value))

const sessions = logs(root).map(readSession).filter(Boolean)
if (sessions.length === 0) { console.log(`no session logs under ${root}`); process.exit(0) }
const isScript = call => call.nested !== undefined
const withCodemode = sessions.filter(s => s.calls.some(isScript))
const without = sessions.filter(s => !s.calls.some(c => c.name === 'codemode'))
const scripts = sessions.flatMap(s => s.calls.filter(isScript).map(call => ({ ...call, context: s.steps.get(call.key)?.context ?? 0 })))
const direct = sessions.flatMap(s => s.calls.filter(c => c.name !== 'codemode'))
const created = sessions.map(s => s.created).sort((a, b) => a - b)

console.log(`sessions: ${n(sessions.length)} (${day(created[0])} to ${day(created.at(-1))}), ${n(withCodemode.length)} used codemode`)
if (scripts.length === 0) { console.log('no codemode call with a call list in these logs'); process.exit(0) }

const perScript = scripts.map(s => s.nested.length)
const largest = scripts.reduce((a, b) => (b.nested.length > a.nested.length ? b : a))
console.log(`scripts: ${n(scripts.length)} ran ${n(sum(perScript))} tool calls (median ${median(perScript)}, mean ${mean(perScript).toFixed(2)}, ${pct(perScript.filter(x => x >= 2).length, scripts.length)} ran two or more)`)
console.log(`largest script: ${largest.nested.length} calls (${[...new Set(largest.nested)].join(', ')}), ${n(largest.chars)} characters returned`)

// Direct calling: how many calls a model puts in one step when it has no codemode call in the session.
const directSteps = sessions => new Set(sessions.flatMap((s, i) => s.calls.filter(c => c.name !== 'codemode').map(c => `${i}/${c.key}`))).size
const directCalls = sum(without.map(s => s.calls.length))
const rate = directSteps(without) > 0 ? directCalls / directSteps(without) : 1
console.log(directCalls > 0 ? `direct calls: ${rate.toFixed(2)} per model step in the ${n(without.length)} sessions without codemode (${n(directCalls)} calls)` : 'direct calls: no session without codemode here, so one call per model step is assumed')

const extra = script => Math.max(0, script.nested.length / rate - 1) // steps the same calls would add
const taken = sum(withCodemode.map(s => s.steps.size))
const spared = sum(scripts.map(extra))
console.log(`model steps: ${n(taken)} taken in the codemode sessions; the same calls made directly add about ${n(spared)} (${pct(spared, taken + spared)} fewer steps with codemode)`)

const sent = sum(withCodemode.flatMap(s => [...s.steps.values()].map(step => step.context)))
const cached = sum(withCodemode.flatMap(s => [...s.steps.values()].map(step => step.cached)))
const notSent = sum(scripts.map(script => script.context * extra(script)))
console.log(`context a script's step carried: median ${n(median(scripts.map(s => s.context)))} input tokens, mean ${n(mean(scripts.map(s => s.context)))}`)
console.log(`input tokens: ${tokens(sent)} sent in the codemode sessions (${pct(cached, sent)} read from cache); at least ${tokens(notSent)} more with the same calls made directly (${pct(notSent, sent + notSent)} fewer with codemode)`)

const ran = scripts.filter(s => s.nested.length > 0 && !s.error)
console.log(`script result: median ${n(median(ran.map(s => s.chars)))} characters, ${pct(ran.filter(s => s.chars <= 6200).length, ran.length)} within the 6k budget`)
console.log(`script text: median ${n(median(ran.map(s => s.args)))} characters, ${n(sum(ran.map(s => s.args)) / sum(ran.map(s => s.nested.length)))} per call it makes`)

const likeDirect = direct.filter(c => LIKE.has(c.name) && !c.error)
const likeScripts = ran.filter(s => s.nested.every(name => LIKE.has(name)))
const likeCalls = sum(likeScripts.map(s => s.nested.length))
console.log(`bash, read, grep and glob only, per call: direct ${n(mean(likeDirect.map(c => c.chars)))} characters reach the model (median ${n(median(likeDirect.map(c => c.chars)))}, arguments ${n(mean(likeDirect.map(c => c.args)))}); through a script ${n(sum(likeScripts.map(s => s.chars)) / likeCalls)} (median script ${n(median(likeScripts.map(s => s.chars / s.nested.length)))} per call)`)
