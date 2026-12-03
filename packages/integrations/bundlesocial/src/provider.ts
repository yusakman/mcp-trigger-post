import type {
  ProviderConfig,
  ProviderModule,
  PublishRequest,
  PublishResult,
  RuntimeContext,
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
import {
  BundleSocialOptionsSchema,
  type BundleSocialNetwork,
  type BundleSocialOptions,
} from "./schema";

export interface BundleSocialTargetDeps {
  /** Overrides the fetch implementation (used by tests). */
  fetch?: FetchLike;
  /** Extra HTTP tuning (retries, backoff, timeout); mainly for tests. */
  http?: Partial<Pick<HttpClientOptions, "maxRetries" | "baseRetryDelayMs" | "timeoutMs" | "sleep">>;
}

/**
 * Publishes a single post to many networks through bundle.social's `POST /api/v1/post`.
 *
 * bundle.social fans one request out to every selected network with optional per-network
 * overrides, which makes it the fan-out target for posting (category: "buffer-like").
 */
export class BundleSocialTarget implements TargetProvider {
  private readonly options: BundleSocialOptions;
  private readonly http: ReturnType<typeof createHttpClient>;
  private readonly now: () => Date;

  constructor(
    cfg: ProviderConfig<BundleSocialOptions>,
    ctx: RuntimeContext,
    deps: BundleSocialTargetDeps = {},
  ) {
    this.options = cfg.options;
    this.now = ctx.now;
    this.http = createHttpClient({
      provider: "bundlesocial",
      baseUrl: this.options.baseUrl,
      headers: { "x-api-key": requiredAuth(cfg.auth, "apiKey", "bundlesocial") },
      fetch: deps.fetch ?? ctx.fetch,
      ...(deps.http ?? {}),
    });
  }

  async publish(req: PublishRequest): Promise<PublishResult> {
    if (req.mode !== "post") {
      throw new ProviderError({
        provider: "bundlesocial",
        message: `bundlesocial target supports mode "post" only (got "${req.mode}")`,
      });
    }
    if (this.options.socialAccountTypes.length === 0) {
      throw new ProviderError({
        provider: "bundlesocial",
        message: "bundlesocial requires at least one entry in options.socialAccountTypes",
      });
    }
    if (req.dryRun === true) return { ok: true, id: "dry-run" };

    const response = await this.http.request<{ id?: string }>({
      path: "/api/v1/post",
      method: "POST",
      body: {
        teamId: this.options.teamId,
        title: this.options.title ?? deriveTitle(req.text),
        status: this.options.status,
        postDate: this.now().toISOString(),
        socialAccountTypes: this.options.socialAccountTypes,
        data: this.buildData(req.text),
      },
    });

    const id = typeof response.data?.id === "string" ? response.data.id : undefined;
    return id !== undefined ? { ok: true, id } : { ok: true };
  }

  private buildData(text: string): Record<string, Record<string, unknown>> {
    const data: Record<string, Record<string, unknown>> = {};
    for (const network of this.options.socialAccountTypes) {
      const extra = this.options.data?.[network] ?? {};
      data[network] = { text, ...extra };
    }
    return data;
  }
}

export const bundlesocialProvider: ProviderModule<BundleSocialOptions> = defineProvider({
  id: "bundlesocial",
  kind: "target",
  capabilities: ["post"],
  optionsSchema: BundleSocialOptionsSchema,
  create(cfg, ctx) {
    return new BundleSocialTarget(cfg, ctx);
  },
});

/** bundle.social requires a title; derive a short one from the post text. */
function deriveTitle(text: string): string {
  const collapsed = text.trim().replace(/\s+/g, " ");
  if (collapsed.length === 0) return "Untitled";
  return collapsed.length > 80 ? `${collapsed.slice(0, 77)}...` : collapsed;
}

export type { BundleSocialNetwork };
