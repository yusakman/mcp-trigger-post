import type {
  Logger,
  ProviderConfig,
  ProviderModule,
  RuntimeContext,
  ScanRequest,
  ScanResult,
  SourceProvider,
} from "@mcp-trigger-post/core";
import {
  createHttpClient,
  defineProvider,
  ProviderError,
  requiredAuth,
  type FetchLike,
  type HttpClientOptions,
} from "@mcp-trigger-post/provider-kit";
import { firecrawlDocumentToPost, type FirecrawlDocument } from "./map";
import { FirecrawlOptionsSchema, type FirecrawlOptions } from "./schema";

export interface FirecrawlSourceDeps {
  /** Overrides the fetch implementation (used by tests). */
  fetch?: FetchLike;
  /** Extra HTTP tuning (retries, backoff, timeout); mainly for tests. */
  http?: Partial<Pick<HttpClientOptions, "maxRetries" | "baseRetryDelayMs" | "timeoutMs" | "sleep">>;
}

interface ScrapeResponse {
  success?: boolean;
  data?: FirecrawlDocument;
}

interface SearchResponse {
  success?: boolean;
  data?: FirecrawlDocument[];
}

/**
 * Firecrawl source provider: scrape a watchlist of pages or run a web search, normalising
 * each page into a canonical `Post`.
 *
 * Scrapes are full each tick (the engine dedupes); in `scrape` mode the `sourceId` carries a
 * content hash so a *changed* page fires as a new post, which is what makes "watch this page"
 * triggers work. In `search` mode the id is the plain URL, so each hit is acted on at most once.
 */
export class FirecrawlSource implements SourceProvider {
  private readonly options: FirecrawlOptions;
  private readonly logger: Logger;
  private readonly now: () => Date;
  private readonly http: ReturnType<typeof createHttpClient>;

  constructor(cfg: ProviderConfig<FirecrawlOptions>, ctx: RuntimeContext, deps: FirecrawlSourceDeps = {}) {
    this.options = cfg.options;
    this.logger = ctx.logger;
    this.now = ctx.now;
    this.http = createHttpClient({
      provider: "firecrawl",
      baseUrl: this.options.baseUrl,
      headers: { authorization: `Bearer ${requiredAuth(cfg.auth, "apiKey", "firecrawl")}` },
      fetch: deps.fetch ?? ctx.fetch,
      ...(deps.http ?? {}),
    });
  }

  async scan(req: ScanRequest): Promise<ScanResult> {
    switch (this.options.scan) {
      case "scrape":
        return this.scrape();
      case "search":
        return this.search(req);
    }
  }

  private async scrape(): Promise<ScanResult> {
    if (this.options.urls.length === 0) {
      throw new ProviderError({
        provider: "firecrawl",
        message: 'scan "scrape" requires options.urls (a list of pages to watch)',
      });
    }
    const urls = this.options.urls.slice(0, this.options.limit);
    const posts = [];
    for (const url of urls) {
      const doc = await this.scrapeUrl(url);
      if (doc !== undefined) {
        posts.push(firecrawlDocumentToPost(doc, this.now(), { changeAddressed: true }));
      }
    }
    this.logger.debug(`firecrawl scraped ${posts.length}/${urls.length} urls`);
    return { posts, hasMore: false };
  }

  private async scrapeUrl(url: string): Promise<FirecrawlDocument | undefined> {
    const response = await this.http.request<ScrapeResponse>({
      path: "/v1/scrape",
      method: "POST",
      body: {
        url,
        formats: this.options.formats,
        onlyMainContent: this.options.onlyMainContent,
      },
    });
    const data = response.data.data;
    if (data === undefined || data === null) return undefined;
    return { ...data, url: data.url ?? data.metadata?.sourceURL ?? url };
  }

  private async search(req: ScanRequest): Promise<ScanResult> {
    const search = this.options.search;
    const query = req.query.keywords?.join(" ") ?? search?.query;
    if (query === undefined || query.trim() === "") {
      throw new ProviderError({
        provider: "firecrawl",
        message: 'scan "search" requires options.search.query (or a keywords query)',
      });
    }
    const response = await this.http.request<SearchResponse>({
      path: "/v1/search",
      method: "POST",
      body: {
        query,
        limit: req.limit ?? search?.limit ?? this.options.limit,
        ...(search?.tbs !== undefined ? { tbs: search.tbs } : {}),
        ...(search?.location !== undefined ? { location: search.location } : {}),
        scrapeOptions: {
          formats: this.options.formats,
          onlyMainContent: this.options.onlyMainContent,
        },
      },
    });
    const results = Array.isArray(response.data.data) ? response.data.data : [];
    const posts = results.map((doc) =>
      firecrawlDocumentToPost(doc, this.now(), { changeAddressed: false }),
    );
    this.logger.debug(`firecrawl search "${query}" returned ${posts.length} results`);
    return { posts, hasMore: false };
  }
}

export const firecrawlProvider: ProviderModule<FirecrawlOptions> = defineProvider({
  id: "firecrawl",
  kind: "source",
  capabilities: ["scan"],
  optionsSchema: FirecrawlOptionsSchema,
  create(cfg, ctx) {
    return new FirecrawlSource(cfg, ctx);
  },
});
