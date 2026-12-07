import { ProviderError, type HttpClient } from "@mcp-trigger-post/provider-kit";

/** Resolved OAuth inputs for {@link RedditAuth}. */
export interface RedditAuthOptions {
  clientId: string;
  clientSecret: string;
  /** Present for user-context grants (needed to post/comment). */
  username?: string;
  password?: string;
  /** Alternative to username/password; the long-lived grant Reddit recommends. */
  refreshToken?: string;
  tokenUrl: string;
  userAgent: string;
  now: () => Date;
}

interface TokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
  message?: string;
}

/** Refresh this long before the token's stated expiry. */
const EXPIRY_SKEW_MS = 60_000;

/**
 * Fetches and caches the Reddit OAuth2 token. Prefers the strongest configured grant:
 * `refresh_token` → `password` → `client_credentials`. The same token serves both scanning
 * and acting; a `client_credentials` token simply cannot post (Reddit returns 403).
 */
export class RedditAuth {
  private readonly http: HttpClient;
  private readonly options: RedditAuthOptions;
  private token: { value: string; expiresAt: number } | undefined;

  constructor(http: HttpClient, options: RedditAuthOptions) {
    this.http = http;
    this.options = options;
  }

  /** Whether the configured grant can act as a user (post/comment). */
  canActAsUser(): boolean {
    return (
      (this.options.username !== undefined && this.options.password !== undefined) ||
      this.options.refreshToken !== undefined
    );
  }

  async getToken(): Promise<string> {
    const current = this.token;
    if (current !== undefined && current.expiresAt - EXPIRY_SKEW_MS > this.options.now().getTime()) {
      return current.value;
    }
    return this.requestToken();
  }

  private async requestToken(): Promise<string> {
    const response = await this.http.request<TokenResponse>({
      path: this.options.tokenUrl,
      method: "POST",
      headers: {
        authorization: `Basic ${basicAuth(this.options.clientId, this.options.clientSecret)}`,
        "user-agent": this.options.userAgent,
      },
      form: this.grant(),
    });

    const token = response.data.access_token;
    if (token === undefined || token.length === 0) {
      throw new ProviderError({
        provider: "reddit",
        message: `Reddit OAuth token request failed${describeError(response.data)}`,
      });
    }
    const ttlMs = (response.data.expires_in ?? 3_600) * 1000;
    this.token = { value: token, expiresAt: this.options.now().getTime() + ttlMs };
    return token;
  }

  private grant(): Record<string, string> {
    const { refreshToken, username, password } = this.options;
    if (refreshToken !== undefined && refreshToken.length > 0) {
      return { grant_type: "refresh_token", refresh_token: refreshToken };
    }
    if (username !== undefined && password !== undefined) {
      return { grant_type: "password", username, password };
    }
    return { grant_type: "client_credentials" };
  }
}

function basicAuth(clientId: string, clientSecret: string): string {
  return Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
}

function describeError(data: TokenResponse): string {
  const detail = data.error ?? data.message;
  return detail !== undefined && detail.length > 0 ? `: ${detail}` : "";
}
