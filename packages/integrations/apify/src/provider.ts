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
  requiredAuth,
  type FetchLike,
  type HttpClientOptions,
} from "@mcp-trigger-post/provider-kit";
import { itemToPost } from "./map";
import { ApifyOptionsSchema, type ApifyOptions } from "./schema";

const APIFY_BASE_URL = "https://api.apify.com";

export interface ApifySourceDeps {
  /** Overrides the fetch implementation (used by tests). */
  fetch?: FetchLike;
  /** Extra HTTP tuning (retries, backoff, timeout); mainly for tests. */
  http?: Partial<Pick<HttpClientOptions, "maxRetries" | "baseRetryDelayMs" | "timeoutMs" | "sleep">>;
}

/**
 * Runs an Apify Actor/task synchronously and normalises its dataset items into `Post`s.
 *
 * Uses `POST /v2/{actors|actor-tasks}/:id/run-sync-get-dataset-items`, which is the
 * recommended endpoint for runs that finish within the 300s synchronous limit.
 */
export class ApifySource implements SourceProvider {
  private readonly options: ApifyOptions;
  private readonly http: ReturnType<typeof createHttpClient>;
  private readonly logger: Logger;
  private readonly now: () => Date;

  constructor(cfg: ProviderConfig<ApifyOptions>, ctx: RuntimeContext, deps: ApifySourceDeps = {}) {
    this.options = cfg.options;
    this.logger = ctx.logger;
    this.now = ctx.now;
    this.http = createHttpClient({
      provider: "apify",
      baseUrl: APIFY_BASE_URL,
      headers: { authorization: `Bearer ${requiredAuth(cfg.auth, "token", "apify")}` },
      fetch: deps.fetch ?? ctx.fetch,
      ...(deps.http ?? {}),
    });
  }

  async scan(req: ScanRequest): Promise<ScanResult> {
    const offset = parseCursor(req.cursor);
    const limit = req.limit ?? this.options.maxItems;
    const collection = this.options.task ? "actor-tasks" : "actors";
    const actorId = encodeURIComponent(this.options.actorId);

    const response = await this.http.request<unknown[]>({
      path: `/v2/${collection}/${actorId}/run-sync-get-dataset-items`,
      method: "POST",
      query: {
        format: "json",
        clean: true,
        desc: this.options.order === "desc",
        offset,
        limit,
      },
      body: this.options.input,
    });

    const items = Array.isArray(response.data) ? response.data : [];
    const posts = items.map((item, index) =>
      itemToPost(item, offset + index, this.options.map, this.now()),
    );
    const hasMore = limit !== undefined && items.length >= limit;
    const nextCursor = hasMore ? String(offset + items.length) : undefined;

    this.logger.debug(`apify scan returned ${posts.length} items`, {
      actorId: this.options.actorId,
      offset,
    });

    return { posts, hasMore, ...(nextCursor !== undefined ? { nextCursor } : {}) };
  }
}

export const apifyProvider: ProviderModule<ApifyOptions> = defineProvider({
  id: "apify",
  kind: "source",
  capabilities: ["scan"],
  optionsSchema: ApifyOptionsSchema,
  create(cfg, ctx) {
    return new ApifySource(cfg, ctx);
  },
});

function parseCursor(cursor?: string): number {
  if (cursor === undefined || cursor === "") return 0;
  const value = Number(cursor);
  return Number.isInteger(value) && value >= 0 ? value : 0;
}
