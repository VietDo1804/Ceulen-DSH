export interface WebFetchResult {
  url: string
  statusCode: number
  body: { kind: 'html' | 'text'; content: string }
  truncated: boolean
}

export interface WebLike {
  fetch(request: { url: string; signal?: AbortSignal }): Promise<WebFetchResult>
}

export interface WebSearchProviderLike {
  readonly id: string
  available(): boolean
  /** Whether a search for a model request on this route has a credential to send; absent means yes. */
  ready?(llmProvider?: string): boolean | Promise<boolean>
  search(request: { query: string; maxResults?: number; llmProvider?: string }, signal?: AbortSignal): Promise<{
    /** Text web_search shows above the sources (the deep-search fallback's answer). */
    content?: string
    sources: Array<{ url: string; title?: string; snippet?: string; publishedAt?: string }>
    truncated: boolean
  }>
}

export interface WebFetchProviderLike {
  readonly id: string
  available(): boolean
  fetch(request: { url: string }, signal?: AbortSignal): Promise<WebFetchResult>
}

export interface WebSearchServiceLike extends WebLike {
  /** The service's provider registry and selection config; read defensively, they are not a documented seam. */
  readonly searchProviders?: unknown
  /** `searchProvider` is a live setting cell on the real service (`.get()`), a plain string in older cores. */
  readonly config?: { searchProvider?: unknown }
  readonly searchProviderEnv?: unknown
  registerSearchProvider?(provider: WebSearchProviderLike): () => void
  registerFetchProvider?(provider: WebFetchProviderLike): () => void
}

export interface BraveResponse {
  web?: { results?: Array<{ title?: string; url?: string; description?: string; page_age?: string }> }
}
