import type {
  InReplyToRef,
  Logger,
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
  type FetchLike,
  type HttpClientOptions,
} from "@mcp-trigger-post/provider-kit";
import {
  buildPostUri,
  detectFacets,
  extractPostView,
  parseAtUri,
  postUrl,
  postViewToPost,
  type BlueskyPostView,
  type StrongRef,
} from "./map";
import { BlueskyOptionsSchema, type BlueskyOptions } from "./schema";
import {
  BlueskySessionManager,
  type BlueskySession,
  type BlueskySessionDeps,
} from "./session";

export interface BlueskyProviderDeps extends BlueskySessionDeps {
  /** Overrides the fetch implementation (used by tests). */
  fetch?: FetchLike;
  /** Extra HTTP tuning (retries, backoff, timeout); mainly for tests. */
  http?: Partial<Pick<HttpClientOptions, "maxRetries" | "baseRetryDelayMs" | "timeoutMs" | "sleep">>;
}

const POST_COLLECTION = "app.bsky.feed.post";

/**
 * Bluesky (AT Protocol) provider. Scans public/author/timeline/mention feeds and publishes
 * posts, replies and quotes through the user's PDS.
 *
 * Auth is a handle (or DID) plus an **app password** — no OAuth dance, which is why Bluesky
 * is the first scan+post integration after the reference RSS source.
 */
export class BlueskyProvider implements SourceProvider, TargetProvider {
  private readonly options: BlueskyOptions;
  private readonly logger: Logger;
  private readonly now: () => Date;
  private readonly http: ReturnType<typeof createHttpClient>;
  private readonly session: BlueskySessionManager;

  constructor(
    cfg: ProviderConfig<BlueskyOptions>,
    ctx: RuntimeContext,
    deps: BlueskyProviderDeps = {},
  ) {
    this.options = cfg.options;
    this.logger = ctx.logger;
    this.now = ctx.now;
    this.http = createHttpClient({
      provider: "bluesky",
      baseUrl: this.options.pdsUrl,
      fetch: deps.fetch ?? ctx.fetch,
      ...(deps.http ?? {}),
    });
    this.session = new BlueskySessionManager(cfg, ctx, deps);
  }

  async scan(req: ScanRequest): Promise<ScanResult> {
    switch (this.options.scan) {
      case "search":
        return this.search(req);
      case "author":
        return this.authorFeed(req);
      case "timeline":
        return this.timeline(req);
      case "mentions":
        return this.mentions(req);
    }
  }

  async publish(req: PublishRequest): Promise<PublishResult> {
    if (req.mode !== "post" && req.mode !== "reply" && req.mode !== "comment" && req.mode !== "quote") {
      throw new ProviderError({
        provider: "bluesky",
        message: `bluesky supports post, reply and quote (got "${req.mode}")`,
      });
    }
    if (req.dryRun === true) return { ok: true, id: "dry-run" };

    const session = await this.session.authorize();
    const headers = { authorization: `Bearer ${session.accessJwt}` };

    const record: Record<string, unknown> = {
      text: req.text,
      createdAt: this.now().toISOString(),
    };
    if (this.options.langs.length > 0) record["langs"] = this.options.langs;
    const facets = detectFacets(req.text);
    if (facets.length > 0) record["facets"] = facets;

    if (req.mode === "reply" || req.mode === "comment") {
      if (req.inReplyTo === undefined) {
        throw new ProviderError({ provider: "bluesky", message: `${req.mode} requires inReplyTo` });
      }
      const { ref, root } = await this.resolveParent(req.inReplyTo, session, headers);
      record["reply"] = { root: root ?? ref, parent: ref };
    } else if (req.mode === "quote") {
      if (req.inReplyTo === undefined) {
        throw new ProviderError({ provider: "bluesky", message: "quote requires inReplyTo" });
      }
      const { ref } = await this.resolveParent(req.inReplyTo, session, headers);
      record["embed"] = { $type: "app.bsky.embed.record", record: ref };
    }

    const response = await this.http.request<{ uri?: string }>({
      path: "/xrpc/com.atproto.repo.createRecord",
      method: "POST",
      headers,
      body: { repo: session.did, collection: POST_COLLECTION, record, validate: true },
    });

    const uri = response.data.uri;
    if (uri === undefined) {
      throw new ProviderError({ provider: "bluesky", message: "createRecord returned no uri" });
    }
    return { ok: true, id: uri, url: postUrl(uri, session.handle) };
  }

  private async search(req: ScanRequest): Promise<ScanResult> {
    const query = req.query.keywords?.join(" ") ?? this.options.search?.query;
    if (query === undefined || query.trim() === "") {
      throw new ProviderError({
        provider: "bluesky",
        message: 'scan "search" requires options.search.query (or a keywords query)',
      });
    }
    const search = this.options.search;
    const response = await this.http.request<{ posts?: BlueskyPostView[]; cursor?: string }>({
      path: `${this.options.appviewUrl}/xrpc/app.bsky.feed.searchPosts`,
      query: {
        q: query,
        limit: req.limit ?? this.options.limit,
        cursor: req.cursor,
        sort: search?.sort,
        lang: search?.lang,
        since: req.query.since ?? search?.since,
        until: search?.until,
      },
      headers: await this.authHeaders(),
    });
    const entries = response.data.posts ?? [];
    this.logger.debug(`bluesky search "${query}" returned ${entries.length} posts`);
    return this.toResult(entries, response.data.cursor);
  }

  private async authorFeed(req: ScanRequest): Promise<ScanResult> {
    const actor = req.query.accounts?.[0] ?? this.options.actor;
    if (actor === undefined) {
      throw new ProviderError({
        provider: "bluesky",
        message: 'scan "author" requires options.actor (or an accounts query)',
      });
    }
    const response = await this.http.request<{ feed?: unknown[]; cursor?: string }>({
      path: `${this.options.appviewUrl}/xrpc/app.bsky.feed.getAuthorFeed`,
      query: {
        actor,
        limit: req.limit ?? this.options.limit,
        cursor: req.cursor,
        filter: this.options.filter,
      },
      headers: await this.authHeaders(),
    });
    return this.toResult(response.data.feed ?? [], response.data.cursor);
  }

  private async timeline(req: ScanRequest): Promise<ScanResult> {
    const response = await this.http.request<{ feed?: unknown[]; cursor?: string }>({
      path: "/xrpc/app.bsky.feed.getTimeline",
      query: { limit: req.limit ?? this.options.limit, cursor: req.cursor },
      headers: await this.authHeaders(),
    });
    return this.toResult(response.data.feed ?? [], response.data.cursor);
  }

  private async mentions(req: ScanRequest): Promise<ScanResult> {
    const response = await this.http.request<{ notifications?: unknown[]; cursor?: string }>({
      path: "/xrpc/app.bsky.notification.listNotifications",
      query: { limit: req.limit ?? this.options.limit, cursor: req.cursor },
      headers: await this.authHeaders(),
    });
    const notifications = (response.data.notifications ?? []).filter(isMention);
    return this.toResult(notifications, response.data.cursor);
  }

  private toResult(entries: unknown[], cursor?: string): ScanResult {
    const posts = entries
      .map(extractPostView)
      .filter((view): view is BlueskyPostView => view !== undefined)
      .map((view) => postViewToPost(view, this.now()));
    return cursor !== undefined && cursor !== ""
      ? { posts, hasMore: true, nextCursor: cursor }
      : { posts, hasMore: false };
  }

  private async authHeaders(): Promise<Record<string, string>> {
    const session = await this.session.authorize();
    return { authorization: `Bearer ${session.accessJwt}` };
  }

  /**
   * Resolves the `parent` strong ref (uri + cid) for a reply. The engine only hands us the
   * post's `sourceId`, so we refetch the record to obtain its cid — and, when the parent is
   * itself a reply, the thread `root` so our reply threads correctly.
   */
  private async resolveParent(
    ref: InReplyToRef,
    session: BlueskySession,
    headers: Record<string, string>,
  ): Promise<{ ref: StrongRef; root?: StrongRef }> {
    const uri = normalizeUri(ref.sourceId, session.did);
    const { did, rkey } = parseAtUri(uri);
    const response = await this.http.request<{
      uri?: string;
      cid?: string;
      value?: { reply?: { root?: StrongRef } };
    }>({
      path: "/xrpc/com.atproto.repo.getRecord",
      query: { repo: did, collection: POST_COLLECTION, rkey },
      headers,
    });
    const cid = response.data.cid;
    if (cid === undefined) {
      throw new ProviderError({
        provider: "bluesky",
        message: `could not resolve the post being replied to: ${uri}`,
      });
    }
    const root = response.data.value?.reply?.root;
    return {
      ref: { uri: response.data.uri ?? uri, cid },
      ...(root !== undefined ? { root } : {}),
    };
  }
}

export const blueskyProvider: ProviderModule<BlueskyOptions> = defineProvider({
  id: "bluesky",
  kind: "both",
  capabilities: ["scan", "post", "reply", "quote"],
  optionsSchema: BlueskyOptionsSchema,
  create(cfg, ctx) {
    return new BlueskyProvider(cfg, ctx);
  },
});

/** Accepts a full `at://` URI or a bare record key (resolved against `did`). */
function normalizeUri(sourceId: string, did: string): string {
  if (sourceId.startsWith("at://")) return sourceId;
  if (sourceId.length === 0 || did.length === 0) {
    throw new ProviderError({
      provider: "bluesky",
      message: "inReplyTo.sourceId must be an at:// URI or a record key",
    });
  }
  return buildPostUri(did, sourceId);
}

function isMention(entry: unknown): boolean {
  if (typeof entry !== "object" || entry === null) return false;
  const reason = (entry as Record<string, unknown>)["reason"];
  return reason === "mention" || reason === "reply" || reason === "quote";
}
