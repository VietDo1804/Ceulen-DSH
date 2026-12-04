/**
 * DeepSeek deep search, the fallback behind Brave: when Brave Search fails
 * (HTTP error, network error, timeout), the Brave provider sends that query to
 * DeepSeek's search-while-thinking instead. DeepSeek runs the whole search
 * loop on its side (search, open page, find in page, up to ~20 calls) and
 * returns an answer; web_search shows that answer above the sources it read.
 *
 * Not a tool of its own: measured 2026-12-04 against Brave on four research
 * questions, it gave the same facts in equal or more time, cost 70k-350k
 * DeepSeek tokens a question, and the model re-checked its answers anyway.
 * Brave stays the first choice; this only keeps search working when Brave
 * does not.
 *
 * Only api.deepseek.com serves the `deepseek_web_search` server tool:
 * opencode-go accepted it on 2026-12-04 and dropped it silently, so this
 * always calls DeepSeek directly with DEEPSEEK_API_KEY, whatever route the
 * session runs on.
 */
import { credential } from '../../core/credentials.js'

export const DEEP_SEARCH_ENDPOINT = 'https://api.deepseek.com/chat/completions'
export const DEEP_SEARCH_MODEL = 'deepseek-flash'
/** Thinking tokens count against this; 2000 ran out before any answer. */
const DEEP_SEARCH_MAX_TOKENS = 16_000
/**
 * The longest one deep search may run. The Brave provider passes less: what
 * is left of the 60 s DSH gives a web_search call. A fallback query took
 * 3-8 s on 2026-12-04; a broad research question 10-55 s.
 */
export const DEEP_SEARCH_TIMEOUT_MS = 50_000
const MAX_SOURCES = 8

interface SearchSource { url?: unknown; title?: unknown; snippet?: unknown; published_at?: unknown }
interface ServerCall { action?: { type?: unknown; url?: unknown }; sources?: SearchSource[]; page?: SearchSource }
interface ServerStep { calls?: ServerCall[] }
interface Annotation extends SearchSource { type?: unknown; url_citation?: SearchSource }
interface DeepSearchReply {
  choices?: Array<{
    finish_reason?: unknown
    message?: { content?: unknown; server_tool_calls?: ServerStep[]; annotations?: Annotation[] }
  }>
  usage?: {
    prompt_tokens?: unknown
    completion_tokens?: unknown
    prompt_cache_hit_tokens?: unknown
    server_tool_use?: { tool_search?: unknown; tool_fetch?: unknown }
  }
  error?: { message?: unknown }
}

export interface DeepSearchOptions {
  question: string
  signal?: AbortSignal
  /** Time limit for this call; never more than DEEP_SEARCH_TIMEOUT_MS. */
  timeoutMs?: number
  now?: Date
}

export interface DeepSearchSource { url: string; title?: string; snippet?: string; publishedAt?: string }

export interface DeepSearchResult {
  answer: string
  sources: DeepSearchSource[]
  /** One line: searches, pages read, tokens. */
  usage: string
}

/** The system message: the model's own sense of "today" was 18 months stale. */
export function deepSearchSystemPrompt(now: Date): string {
  const today = now.toISOString().slice(0, 10)
  return [
    `Today is ${today} (UTC). Use this date for anything "latest", "current" or "recent", and prefer sources published close to it.`,
    'Search the web as much as the question needs, then answer briefly and factually.',
    'Give dates and version numbers exactly as the sources state them, and put the source URL next to each key fact.',
    'Say plainly when the sources disagree or do not answer the question.',
  ].join('\n')
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined
}

/** Tracking parameters search results carry (`?trk=…`, `?source=post_page…`, `utm_*`). */
const TRACKING_PARAM = /^(utm_\w+|trk|source|ref_src|fbclid|gclid)$/

/** The URL without its fragment and tracking parameters; anything unparsable as it came. */
export function cleanSourceUrl(raw: string): string {
  try {
    const url = new URL(raw)
    url.hash = ''
    for (const key of [...url.searchParams.keys()]) if (TRACKING_PARAM.test(key)) url.searchParams.delete(key)
    return url.href
  } catch {
    return raw
  }
}

function list<T>(value: T[] | undefined): T[] {
  return Array.isArray(value) ? value.filter(item => typeof item === 'object' && item !== null) : []
}

/** Pages DeepSeek opened first, then citations, then the top hits of each search. */
export function deepSearchSources(reply: DeepSearchReply): DeepSearchSource[] {
  const message = list(reply.choices)[0]?.message
  const opened: SearchSource[] = []
  const hits: SearchSource[] = []
  for (const step of list(message?.server_tool_calls)) {
    for (const call of list(step.calls)) {
      if (call.action?.type === 'open_page') opened.push(call.page ?? { url: call.action.url })
      else for (const source of list(call.sources).slice(0, 3)) hits.push(source)
    }
  }
  const cited = list(message?.annotations).map(note => note.url_citation ?? note)
  const seen = new Set<string>()
  const out: DeepSearchSource[] = []
  for (const source of [...opened, ...cited, ...hits]) {
    const found = text(source.url)
    if (found === undefined) continue
    const url = cleanSourceUrl(found)
    if (seen.has(url)) continue
    seen.add(url)
    const title = text(source.title)
    const snippet = text(source.snippet)
    const publishedAt = text(source.published_at)
    out.push({ url, ...(title === undefined ? {} : { title }), ...(snippet === undefined ? {} : { snippet }), ...(publishedAt === undefined ? {} : { publishedAt }) })
    if (out.length >= MAX_SOURCES) break
  }
  return out
}

function count(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

/** Answer, sources and a usage line; throws on anything that is not an answer. */
export function parseDeepSearch(reply: DeepSearchReply): DeepSearchResult {
  const choice = list(reply.choices)[0]
  const answer = text(choice?.message?.content)
  if (choice?.finish_reason === 'content_filter') throw new Error('DeepSeek refused to answer this query (content_filter).')
  if (choice?.finish_reason === 'length') throw new Error('DeepSeek ran out of output tokens before finishing the answer.')
  if (answer === undefined) throw new Error('DeepSeek returned no answer text.')
  const usage = reply.usage
  const tools = usage?.server_tool_use
  return {
    answer,
    sources: deepSearchSources(reply),
    usage: `[DeepSeek ${DEEP_SEARCH_MODEL}: ${count(tools?.tool_search)} searches, ${count(tools?.tool_fetch)} pages; ${count(usage?.prompt_tokens)} in (${count(usage?.prompt_cache_hit_tokens)} cached), ${count(usage?.completion_tokens)} out]`,
  }
}

function describeHttpError(status: number, payload: DeepSearchReply | undefined): string {
  const detail = text(payload?.error?.message)
  const hint = status === 401
    ? ' Check DEEPSEEK_API_KEY.'
    : status === 402
      ? ' The DeepSeek account has no balance left.'
      : status === 429
        ? ' Rate limited; retry later.'
        : ''
  return `DeepSeek deep search failed: HTTP ${status}${detail === undefined ? '' : ` (${detail})`}.${hint}`
}

export async function deepSearch(options: DeepSearchOptions): Promise<DeepSearchResult> {
  const key = credential('DEEPSEEK_API_KEY').value
  if (key === undefined) throw new Error('DeepSeek deep search needs DEEPSEEK_API_KEY (env or the DSH credential store).')
  const question = options.question.trim()
  if (question.length === 0) throw new Error('DeepSeek deep search needs a query.')
  const limit = Math.max(1, Math.min(DEEP_SEARCH_TIMEOUT_MS, Math.round(options.timeoutMs ?? DEEP_SEARCH_TIMEOUT_MS)))
  const timeout = AbortSignal.timeout(limit)
  let response: Response
  let payload: DeepSearchReply | undefined
  try {
    response = await fetch(DEEP_SEARCH_ENDPOINT, {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model: DEEP_SEARCH_MODEL,
        max_tokens: DEEP_SEARCH_MAX_TOKENS,
        stream: false,
        thinking: { type: 'enabled' },
        tools: [{ type: 'deepseek_web_search' }],
        messages: [
          { role: 'system', content: deepSearchSystemPrompt(options.now ?? new Date()) },
          { role: 'user', content: `Web search query: ${question}\n\nFind what this query is looking for and answer it.` },
        ],
      }),
      signal: options.signal === undefined ? timeout : AbortSignal.any([options.signal, timeout]),
    })
    // DeepSeek sends the status line early and the body when the search is
    // done, so the time limit and a stop from the caller usually land here.
    payload = await response.json().catch((error: unknown) => {
      if (timeout.aborted || options.signal?.aborted === true) throw error
      return undefined
    }) as DeepSearchReply | undefined
  } catch (error) {
    if (options.signal?.aborted === true) throw error
    if (timeout.aborted) throw new Error(`DeepSeek deep search gave no answer within ${Math.round(limit / 1000)} s.`)
    throw new Error(`DeepSeek deep search request failed: ${error instanceof Error ? error.message : String(error)}`)
  }
  if (!response.ok) throw new Error(describeHttpError(response.status, payload))
  if (typeof payload !== 'object' || payload === null) throw new Error('DeepSeek deep search returned a body that is not a JSON object.')
  return parseDeepSearch(payload)
}
