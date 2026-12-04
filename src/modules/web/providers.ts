import type { PluginContext } from '../../core/types.js'
import { credential } from '../../core/credentials.js'
import { errorMessage } from '../../core/tools.js'
import { logLine } from '../../core/log.js'
import { createFallbackFetchProvider, FALLBACK_FETCH_PROVIDER_ID } from './fetch.js'
import type { BraveResponse, WebSearchProviderLike, WebSearchServiceLike } from './types.js'
import { deepSearch } from './deep-search.js'

type SearchRequest = Parameters<WebSearchProviderLike['search']>[0]
type SearchResult = Awaited<ReturnType<WebSearchProviderLike['search']>>

/** Brave answers in about a second; a call still open after this has failed. */
const BRAVE_TIMEOUT_MS = 15_000
/**
 * A 429 is the plan's per-second limit, hit when one web_search call sends
 * several queries at once; it is no outage, so it is retried before any
 * fallback. Each pause is spread over a second so those queries do not all
 * come back together and collide again.
 */
const BRAVE_RATE_RETRIES = 4
const BRAVE_RETRY_MS = 1_100
const BRAVE_RETRY_SPREAD_MS = 900
/** No further 429 retry once Brave has taken this long. */
const BRAVE_PHASE_MS = 20_000
/**
 * What one query may take in all, Brave and fallback together. DSH stops a
 * web_search call at 60 s in every stock profile (tool-web searchTimeoutMs);
 * past that the model gets a bare timeout with neither failure named.
 */
const SEARCH_BUDGET_MS = 55_000
/** With less than this left, a deep search would only be cut off, and billed. */
const DEEP_SEARCH_MIN_MS = 10_000

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted === true) {
      reject(signal.reason)
      return
    }
    const stop = (): void => {
      clearTimeout(timer)
      reject(signal?.reason)
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', stop)
      resolve()
    }, ms)
    signal?.addEventListener('abort', stop, { once: true })
  })
}

/** One Brave query, with a 429 retried a few times; throws a short reason on any failure. */
async function braveSearch(key: string, request: SearchRequest, signal: AbortSignal | undefined): Promise<SearchResult> {
  const count = Math.min(20, Math.max(1, request.maxResults ?? 8))
  const url = new URL('https://api.search.brave.com/res/v1/web/search')
  url.searchParams.set('q', request.query)
  url.searchParams.set('count', String(count))
  const started = Date.now()
  for (let attempt = 0; ; attempt++) {
    const timeout = AbortSignal.timeout(BRAVE_TIMEOUT_MS)
    let response: Response
    let data: BraveResponse | undefined
    try {
      response = await fetch(url, {
        headers: { Accept: 'application/json', 'X-Subscription-Token': key },
        signal: signal === undefined ? timeout : AbortSignal.any([signal, timeout]),
      })
      // The body is read under the same timeout: a reply cut off half-way is a failure too.
      if (response.ok) data = (await response.json()) as BraveResponse
      // Not awaited: the error body is of no use, and a cancel can wait on the other reader.
      else void response.body?.cancel().catch(() => undefined)
    } catch (error) {
      if (signal?.aborted === true) throw error
      throw new Error(timeout.aborted ? `Brave Search gave no answer within ${BRAVE_TIMEOUT_MS / 1000} s` : `Brave Search request failed: ${errorMessage(error)}`)
    }
    if (response.status === 429 && attempt < BRAVE_RATE_RETRIES && Date.now() - started < BRAVE_PHASE_MS) {
      await sleep(BRAVE_RETRY_MS + Math.floor(Math.random() * BRAVE_RETRY_SPREAD_MS), signal)
      continue
    }
    if (!response.ok) throw new Error(`Brave Search failed: HTTP ${response.status} ${response.statusText}`.trim())
    const sources = (data?.web?.results ?? [])
      .slice(0, count)
      .flatMap(result => {
        if (result.url === undefined || result.url.length === 0) return []
        return [{
          url: result.url,
          ...(result.title ? { title: result.title } : {}),
          ...(result.description ? { snippet: result.description } : {}),
          ...(result.page_age ? { publishedAt: result.page_age } : {}),
        }]
      })
    return { sources, truncated: false }
  }
}

/**
 * The query Brave failed on, answered by DeepSeek deep search in the time the
 * query has left. Without a DeepSeek key, or when that fails too, the Brave
 * error stands.
 */
async function deepSearchFallback(request: SearchRequest, braveError: unknown, started: number, signal: AbortSignal | undefined): Promise<SearchResult> {
  const reason = errorMessage(braveError)
  if (credential('DEEPSEEK_API_KEY').value === undefined) throw braveError
  const left = SEARCH_BUDGET_MS - (Date.now() - started)
  if (left < DEEP_SEARCH_MIN_MS) {
    logLine('web', `${reason}; no time left for the deep search fallback`)
    throw new Error(`${reason}; no time was left for the DeepSeek deep search fallback`)
  }
  const fallbackStarted = Date.now()
  logLine('web', `${reason}; deep search fallback for ${JSON.stringify(request.query.slice(0, 120))}`)
  try {
    const deep = await deepSearch({ question: request.query, timeoutMs: left, ...(signal === undefined ? {} : { signal }) })
    logLine('web', `deep search fallback answered in ${((Date.now() - fallbackStarted) / 1000).toFixed(1)} s ${deep.usage}`)
    return {
      content: `${reason}, so DeepSeek deep search answered this query instead:\n\n${deep.answer}\n\n${deep.usage}`,
      sources: deep.sources.slice(0, Math.min(20, Math.max(1, request.maxResults ?? 8))),
      truncated: false,
    }
  } catch (error) {
    if (signal?.aborted === true) throw error
    logLine('web', `deep search fallback failed: ${errorMessage(error)}`)
    throw new Error(`${reason}; the DeepSeek deep search fallback failed too: ${errorMessage(error)}`)
  }
}

/** Whether each optional provider registered; web_status reads this. */
export const webProviders = { brave: false, fallback: false }

/** Model routes DeepSeek serves itself; their searches cost nothing extra on `deepseek-official`. */
const DEEPSEEK_MODEL_ROUTES: ReadonlySet<string> = new Set(['deepseek-official', 'deepseek-account'])
const DEEPSEEK_SEARCH_IDS = ['deepseek-official', 'deepseek-search-api'] as const

/** The search providers to try when Brave has no key, best first; empty when there is none. */
export type SearchFallback = (llmProvider?: string) => WebSearchProviderLike[]

function usableProvider(web: WebSearchServiceLike | undefined, id: string): WebSearchProviderLike | undefined {
  const registry = web?.searchProviders
  if (!(registry instanceof Map)) return undefined
  const provider = registry.get(id) as WebSearchProviderLike | undefined
  try {
    return typeof provider?.search === 'function' && provider.available() ? provider : undefined
  } catch {
    return undefined
  }
}

/**
 * DeepSeek's own search, in the order the web service picks it when no
 * provider is pinned: Messages search on a DeepSeek model route (no per-search
 * charge), the Search API on every other route. A profile pinned to `brave`
 * with no Brave key would otherwise have no search at all.
 *
 * The registry is the service's own map, not a documented seam: when a core
 * release hides it this returns nothing and Brave is a plain keyed provider
 * again.
 */
export function deepSeekSearch(ctx: PluginContext): SearchFallback {
  return llmProvider => {
    const web = ctx.get('web', false) as WebSearchServiceLike | undefined
    const first = llmProvider !== undefined && DEEPSEEK_MODEL_ROUTES.has(llmProvider) ? 'deepseek-official' : 'deepseek-search-api'
    const order = [first, ...DEEPSEEK_SEARCH_IDS.filter(id => id !== first)]
    return order.flatMap(id => usableProvider(web, id) ?? [])
  }
}

/** A provider without `ready` has nothing to check; one that throws is not ready. */
async function isReady(provider: WebSearchProviderLike, llmProvider: string | undefined): Promise<boolean> {
  try {
    return provider.ready === undefined ? true : await provider.ready(llmProvider)
  } catch {
    return false
  }
}

/** The first fallback provider with a credential for this route. */
async function readyFallback(fallback: SearchFallback | undefined, llmProvider: string | undefined): Promise<WebSearchProviderLike | undefined> {
  for (const provider of fallback?.(llmProvider) ?? []) if (await isReady(provider, llmProvider)) return provider
  return undefined
}

/**
 * The Brave Search provider: keyed from the credential store, never settings.
 * Without a key it hands the search to the first `fallback` provider that has
 * a credential, and reports itself not ready when there is none, so the web
 * service keeps `web_search` away from the model instead of letting it fail.
 * With a key, a query Brave fails on (HTTP error, network error, 15 s timeout;
 * a 429 only after its retries) goes to DeepSeek deep search when
 * DEEPSEEK_API_KEY is set.
 */
export function createBraveProvider(fallback?: SearchFallback): WebSearchProviderLike {
  return {
    id: 'brave',
    // No route is known here; any usable DeepSeek search keeps the pin working.
    available: () => credential('BRAVE_API_KEY').value !== undefined || (fallback?.() ?? []).length > 0,
    ready: async llmProvider => credential('BRAVE_API_KEY').value !== undefined || await readyFallback(fallback, llmProvider) !== undefined,
    async search(request, signal) {
      const key = credential('BRAVE_API_KEY').value
      if (key === undefined) {
        const other = await readyFallback(fallback, request.llmProvider)
        if (other !== undefined) return await other.search(request, signal)
        throw new Error('BRAVE_API_KEY is not configured (env or the DSH credential store), and DeepSeek\'s own search has no credential for this route')
      }
      const started = Date.now()
      try {
        return await braveSearch(key, request, signal)
      } catch (error) {
        if (signal?.aborted === true) throw error
        return await deepSearchFallback(request, error, started, signal)
      }
    },
  }
}

export function registerBrave(ctx: PluginContext): void {
  try {
    const web = ctx.get('web', false) as WebSearchServiceLike | undefined
    if (typeof web?.registerSearchProvider !== 'function') {
      logLine('web', 'web service is not mounted; Brave search provider was not registered')
      return
    }
    ctx.effect(() => web.registerSearchProvider!(createBraveProvider(deepSeekSearch(ctx))), 'ceulen brave search provider')
    webProviders.brave = true
    logLine('web', 'brave search provider registered')
  } catch (error) {
    logLine('web', `Brave search provider registration failed: ${errorMessage(error)}`)
  }
}

export function registerFetchFallback(ctx: PluginContext): void {
  try {
    const web = ctx.get('web', false) as WebSearchServiceLike | undefined
    if (typeof web?.registerFetchProvider !== 'function') {
      logLine('web', 'web service is not mounted; fetch fallback provider was not registered')
      return
    }
    ctx.effect(() => web.registerFetchProvider!(createFallbackFetchProvider()), 'ceulen fetch fallback provider')
    webProviders.fallback = true
    logLine('web', `fetch fallback provider registered (${FALLBACK_FETCH_PROVIDER_ID})`)
  } catch (error) {
    logLine('web', `Fetch fallback provider registration failed: ${errorMessage(error)}`)
  }
}

/** The search provider the profile pins, read the way the web service reads it. */
function pinnedSearchProvider(web: WebSearchServiceLike | undefined): string | undefined {
  const text = (value: unknown): string | undefined => (typeof value === 'string' && value.length > 0 ? value : undefined)
  try {
    const cell = web?.config?.searchProvider as { get?: () => unknown } | string | undefined
    const value = typeof cell === 'object' && cell !== null && typeof cell.get === 'function' ? cell.get() : cell
    return text(value) ?? text(web?.searchProviderEnv)
  } catch {
    return undefined
  }
}

/** One line on what `web_search` will use, for web_status and /web-status. */
export async function searchStatus(ctx: PluginContext): Promise<string> {
  const web = ctx.get('web', false) as WebSearchServiceLike | undefined
  const configured = pinnedSearchProvider(web)
  const keyed = credential('BRAVE_API_KEY').value !== undefined
  const pin = configured === undefined ? 'no provider pinned' : `pinned to ${configured}`
  if (configured === 'brave') {
    if (keyed) return `search: ${pin}, Brave key set; a failed Brave query goes to DeepSeek deep search: ${credential('DEEPSEEK_API_KEY').value === undefined ? 'off (no DEEPSEEK_API_KEY)' : 'on (DEEPSEEK_API_KEY set; each fallback is billed in DeepSeek tokens)'}`
    return await readyFallback(deepSeekSearch(ctx), undefined) !== undefined
      ? `search: ${pin}, no Brave key: searches go to DeepSeek's own search`
      : `search: ${pin}, no Brave key and no DeepSeek search with a credential: web_search is not offered. Add a key, or remove the pin.`
  }
  if (configured !== undefined) return `search: ${pin}`
  return `search: ${pin}: DeepSeek's own search runs when it is usable${keyed ? ' (the Brave key is unused; pin web.searchProvider=brave to search with Brave)' : ''}, otherwise the one usable provider`
}
