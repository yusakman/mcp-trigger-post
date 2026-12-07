import type {
  Logger,
  Post,
  ProviderConfig,
  ProviderModule,
  PublishRequest,
  PublishResult,
  RuntimeContext,
  ScanRequest,
  ScanResult,
  SourceProvider,
  TargetProvider,
} from "@mcp-trigger-post/core";
import {
  createHttpClient,
  defineProvider,
  ProviderError,
  requiredAuth,
  type FetchLike,
  type HttpClientOptions,
} from "@mcp-trigger-post/provider-kit";
import { RedditAuth } from "./auth";
import { childToPost, type RedditThing } from "./map";
import { RedditOptionsSchema, type RedditOptions } from "./schema";

export interface RedditProviderDeps {
  /** Overrides the fetch implementation (used by tests). */
  fetch?: FetchLike;
  /** Extra HTTP tuning (retries, backoff, timeout); mainly for tests. */
  http?: Partial<Pick<HttpClientOptions, "maxRetries" | "baseRetryDelayMs" | "timeoutMs" | "sleep">>;
}

interface RedditListing {
  data?: { after?: string | null; children?: RedditThing[] };
}

interface RedditApiResponse {
  json?: {
    errors?: unknown[];
    data?: { name?: string; id?: string; url?: string; things?: RedditThing[] };
  };
}

/**
 * Reddit provider. Scans subreddit listings or search, and publishes self-posts or comments.
 *
 * Scanning works with an app-only (`client_credentials`) token; posting and commenting need a
 * user-context grant, so configure `username`/`password` (or a `refreshToken`) on the target.
 */
export class RedditProvider implements SourceProvider, TargetProvider {
  private readonly options: RedditOptions;
  private readonly logger: Logger;
  private readonly now: () => Date;
  private readonly http: ReturnType<typeof createHttpClient>;
  private readonly auth: RedditAuth;

  constructor(cfg: ProviderConfig<RedditOptions>, ctx: RuntimeContext, deps: RedditProviderDeps = {}) {
    this.options = cfg.options;
    this.logger = ctx.logger;
    this.now = ctx.now;
    this.http = createHttpClient({
      provider: "reddit",
      baseUrl: this.options.baseUrl,
      fetch: deps.fetch ?? ctx.fetch,
      ...(deps.http ?? {}),
    });
    this.auth = new RedditAuth(this.http, {
      clientId: requiredAuth(cfg.auth, "clientId", "reddit"),
      clientSecret: requiredAuth(cfg.auth, "clientSecret", "reddit"),
      ...(cfg.auth["username"] !== undefined ? { username: cfg.auth["username"] } : {}),
      ...(cfg.auth["password"] !== undefined ? { password: cfg.auth["password"] } : {}),
      ...(cfg.auth["refreshToken"] !== undefined ? { refreshToken: cfg.auth["refreshToken"] } : {}),
      tokenUrl: this.options.tokenUrl,
      userAgent: this.options.userAgent,
      now: ctx.now,
    });
  }

  async scan(req: ScanRequest): Promise<ScanResult> {
    const token = await this.auth.getToken();
    const limit = req.limit ?? this.options.limit;
    const { path, query } = this.buildScan(req);

    const response = await this.http.request<RedditListing>({
      path,
      query: {
        ...query,
        limit,
        raw_json: 1,
        ...(req.cursor !== undefined ? { after: req.cursor } : {}),
      },
      headers: this.headers(token),
    });

    const children = response.data?.data?.children ?? [];
    const posts = children
      .map((child) => childToPost(child, this.now()))
      .filter((post): post is Post => post !== undefined);
    const nextCursor = response.data?.data?.after ?? undefined;
    const hasMore = nextCursor !== undefined && children.length >= limit;

    this.logger.debug(`reddit scan ${path} returned ${posts.length} posts`, { path });

    return hasMore ? { posts, hasMore: true, nextCursor } : { posts, hasMore: false };
  }

  async publish(req: PublishRequest): Promise<PublishResult> {
    if (req.mode !== "post" && req.mode !== "comment" && req.mode !== "reply") {
      throw new ProviderError({
        provider: "reddit",
        message: `reddit supports post, comment and reply (got "${req.mode}")`,
      });
    }
    if (req.dryRun === true) return { ok: true, id: "dry-run" };

    const token = await this.auth.getToken();
    if (req.mode === "comment" || req.mode === "reply") return this.comment(req, token);
    return this.submit(req, token);
  }

  private async comment(req: PublishRequest, token: string): Promise<PublishResult> {
    const thingId = req.inReplyTo?.sourceId;
    if (thingId === undefined || thingId.length === 0) {
      throw new ProviderError({
        provider: "reddit",
        message: "reddit comment/reply requires inReplyTo.sourceId (a t3_/t1_ fullname)",
      });
    }

    const response = await this.http.request<RedditApiResponse>({
      path: "/api/comment",
      method: "POST",
      headers: this.headers(token),
      form: { api_type: "json", raw_json: 1, thing_id: thingId, text: req.text },
    });
    this.throwOnApiErrors(response.data);

    const data = response.data.json?.data?.things?.[0]?.data;
    return {
      ok: true,
      ...(data?.name !== undefined ? { id: data.name } : {}),
      ...(data?.permalink !== undefined ? { url: `https://www.reddit.com${data.permalink}` } : {}),
    };
  }

  private async submit(req: PublishRequest, token: string): Promise<PublishResult> {
    const subreddit = req.channel ?? this.options.subreddit ?? this.options.subreddits[0];
    if (subreddit === undefined || subreddit.length === 0) {
      throw new ProviderError({
        provider: "reddit",
        message: "reddit post requires options.subreddit (or subreddits[0]) or a channel",
      });
    }

    const response = await this.http.request<RedditApiResponse>({
      path: "/api/submit",
      method: "POST",
      headers: this.headers(token),
      form: {
        api_type: "json",
        raw_json: 1,
        sr: subreddit,
        kind: "self",
        title: deriveTitle(req.text),
        text: req.text,
      },
    });
    this.throwOnApiErrors(response.data);

    const data = response.data.json?.data;
    return {
      ok: true,
      ...(data?.name !== undefined ? { id: data.name } : {}),
      ...(data?.url !== undefined ? { url: data.url } : {}),
    };
  }

  private buildScan(req: ScanRequest): { path: string; query: Record<string, string | number> } {
    const search = this.options.search;
    const query = req.query.keywords?.join(" ") ?? search?.query;
    const subreddits = req.query.channels ?? this.options.subreddits;

    if (query !== undefined && query.trim() !== "") {
      const sort = search?.sort ?? "new";
      if (subreddits.length === 1 && subreddits[0] !== undefined) {
        return {
          path: `/r/${subreddits[0]}/search`,
          query: { q: query, restrict_sr: 1, sort, t: search?.time ?? "week" },
        };
      }
      return { path: "/search", query: { q: query, sort, t: search?.time ?? "week" } };
    }

    if (subreddits.length === 0) {
      throw new ProviderError({
        provider: "reddit",
        message: "scan requires options.subreddits (listings) or options.search (search)",
      });
    }
    return { path: `/r/${subreddits.join("+")}/${this.options.sort}`, query: {} };
  }

  private headers(token: string): Record<string, string> {
    return { authorization: `Bearer ${token}`, "user-agent": this.options.userAgent };
  }

  private throwOnApiErrors(data: RedditApiResponse): void {
    const errors = data.json?.errors ?? [];
    if (errors.length === 0) return;
    const message = errors
      .map((error) =>
        Array.isArray(error)
          ? error.filter((part): part is string => typeof part === "string").join(": ")
          : String(error),
      )
      .join("; ");
    throw new ProviderError({ provider: "reddit", message: `Reddit rejected the request: ${message}` });
  }
}

export const redditProvider: ProviderModule<RedditOptions> = defineProvider({
  id: "reddit",
  kind: "both",
  capabilities: ["scan", "post", "comment", "reply"],
  optionsSchema: RedditOptionsSchema,
  create(cfg, ctx) {
    return new RedditProvider(cfg, ctx);
  },
});

/** Reddit requires a non-empty title ≤ 300 chars; derive one from the first line. */
function deriveTitle(text: string): string {
  const firstLine = text
    .split("\n")
    .map((line) => line.trim())
    .find((line) => line.length > 0);
  const title = firstLine ?? "Untitled";
  return title.length > 300 ? title.slice(0, 297) + "..." : title;
}
