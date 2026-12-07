import type { ProviderConfig, RuntimeContext } from "@mcp-trigger-post/core";
import {
  createHttpClient,
  ProviderError,
  requiredAuth,
  type FetchLike,
  type HttpClientOptions,
} from "@mcp-trigger-post/provider-kit";
import type { BlueskyOptions } from "./schema";

/** A live AT Protocol session, cached until it nears expiry. */
export interface BlueskySession {
  accessJwt: string;
  refreshJwt: string;
  did: string;
  handle: string;
  /** Epoch milliseconds after which the access token should be treated as stale. */
  expiresAt: number;
}

export interface BlueskySessionDeps {
  /** Overrides the fetch implementation (used by tests). */
  fetch?: FetchLike;
  /** Extra HTTP tuning (retries, backoff, timeout); mainly for tests. */
  http?: Partial<Pick<HttpClientOptions, "maxRetries" | "baseRetryDelayMs" | "timeoutMs" | "sleep">>;
}

interface SessionResponse {
  accessJwt?: string;
  refreshJwt?: string;
  did?: string;
  handle?: string;
}

/** Refresh the access token this long before it actually expires. */
const EXPIRY_SKEW_MS = 60_000;
const FALLBACK_TTL_MS = 2 * 3_600_000;

/**
 * Owns the `createSession` / `refreshSession` dance so both the scan and publish paths share
 * one authenticated identity. Sessions are keyed off the access token's own `exp` claim, so
 * a long-running worker refreshes before the token lapses.
 */
export class BlueskySessionManager {
  private readonly identifier: string;
  private readonly password: string;
  private readonly http: ReturnType<typeof createHttpClient>;
  private readonly now: () => Date;
  private session: BlueskySession | undefined;

  constructor(cfg: ProviderConfig<BlueskyOptions>, ctx: RuntimeContext, deps: BlueskySessionDeps = {}) {
    this.identifier = requiredAuth(cfg.auth, "identifier", "bluesky");
    this.password = requiredAuth(cfg.auth, "password", "bluesky");
    this.now = ctx.now;
    this.http = createHttpClient({
      provider: "bluesky",
      baseUrl: cfg.options.pdsUrl,
      fetch: deps.fetch ?? ctx.fetch,
      ...(deps.http ?? {}),
    });
  }

  async authorize(): Promise<BlueskySession> {
    const current = this.session;
    if (current !== undefined && current.expiresAt - EXPIRY_SKEW_MS > this.now().getTime()) {
      return current;
    }
    if (current !== undefined) {
      try {
        return await this.refresh(current);
      } catch {
        // The refresh token may itself have lapsed; fall back to a fresh login.
      }
    }
    return this.login();
  }

  private async login(): Promise<BlueskySession> {
    const response = await this.http.request<SessionResponse>({
      path: "/xrpc/com.atproto.server.createSession",
      method: "POST",
      body: { identifier: this.identifier, password: this.password },
    });
    return this.store(response.data);
  }

  private async refresh(previous: BlueskySession): Promise<BlueskySession> {
    const response = await this.http.request<SessionResponse>({
      path: "/xrpc/com.atproto.server.refreshSession",
      method: "POST",
      headers: { authorization: `Bearer ${previous.refreshJwt}` },
    });
    return this.store(response.data);
  }

  private store(data: SessionResponse): BlueskySession {
    if (typeof data.accessJwt !== "string" || data.accessJwt.length === 0 || typeof data.did !== "string") {
      throw new ProviderError({
        provider: "bluesky",
        message: "Bluesky session response was missing an access token or DID",
      });
    }
    const session: BlueskySession = {
      accessJwt: data.accessJwt,
      refreshJwt: data.refreshJwt ?? "",
      did: data.did,
      handle: data.handle ?? data.did,
      expiresAt: jwtExpiry(data.accessJwt) ?? this.now().getTime() + FALLBACK_TTL_MS,
    };
    this.session = session;
    return session;
  }
}

/** Reads the `exp` claim (ms) out of a compact JWT without verifying it. */
function jwtExpiry(token: string): number | undefined {
  const segment = token.split(".")[1];
  if (segment === undefined) return undefined;
  try {
    const payload = JSON.parse(Buffer.from(segment, "base64url").toString("utf8")) as {
      exp?: unknown;
    };
    return typeof payload.exp === "number" ? payload.exp * 1000 : undefined;
  } catch {
    return undefined;
  }
}
