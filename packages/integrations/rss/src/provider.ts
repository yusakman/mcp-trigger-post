import type {
  Logger,
  Post,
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
  type FetchLike,
  type HttpClientOptions,
} from "@mcp-trigger-post/provider-kit";
import { entryToPost } from "./map";
import { parseFeed } from "./parse";
import { RssOptionsSchema, type RssOptions } from "./schema";

const FEED_ACCEPT =
  "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8";

export interface RssSourceDeps {
  /** Overrides the fetch implementation (used by tests). */
  fetch?: FetchLike;
  /** Extra HTTP tuning (retries, backoff, timeout); mainly for tests. */
  http?: Partial<Pick<HttpClientOptions, "maxRetries" | "baseRetryDelayMs" | "timeoutMs" | "sleep">>;
}

/**
 * Polls one or more RSS/Atom feeds and normalises their entries into `Post`s.
 *
 * Feeds are naturally bounded, so a scan returns the whole feed with `hasMore: false`;
 * re-runs are cheap because the engine dedupes by `sourceId` before matching.
 */
export class RssSource implements SourceProvider {
  private readonly options: RssOptions;
  private readonly http: ReturnType<typeof createHttpClient>;
  private readonly logger: Logger;
  private readonly now: () => Date;

  constructor(cfg: ProviderConfig<RssOptions>, ctx: RuntimeContext, deps: RssSourceDeps = {}) {
    this.options = cfg.options;
    this.logger = ctx.logger;
    this.now = ctx.now;
    this.http = createHttpClient({
      provider: "rss",
      headers: this.options.userAgent !== undefined ? { "user-agent": this.options.userAgent } : {},
      fetch: deps.fetch ?? ctx.fetch,
      ...(deps.http ?? {}),
    });
  }

  async scan(req: ScanRequest): Promise<ScanResult> {
    const now = this.now();
    const cap = req.limit ?? this.options.maxItems;
    const posts: Post[] = [];

    for (const feedUrl of this.options.feeds) {
      if (cap !== undefined && posts.length >= cap) break;

      const response = await this.http.request<string>({
        path: feedUrl,
        headers: { accept: FEED_ACCEPT },
      });
      const xml = typeof response.data === "string" ? response.data : "";
      const feed = parseFeed(xml);

      for (const entry of feed.entries) {
        if (cap !== undefined && posts.length >= cap) break;
        posts.push(entryToPost(entry, feedUrl, feed.title, now));
      }

      this.logger.debug(`rss scan ${feedUrl}: ${feed.entries.length} entries`, { feed: feedUrl });
    }

    return { posts, hasMore: false };
  }
}

export const rssProvider: ProviderModule<RssOptions> = defineProvider({
  id: "rss",
  kind: "source",
  capabilities: ["scan"],
  optionsSchema: RssOptionsSchema,
  create(cfg, ctx) {
    return new RssSource(cfg, ctx);
  },
});
