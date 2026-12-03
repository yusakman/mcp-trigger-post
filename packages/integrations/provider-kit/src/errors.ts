/**
 * Error types shared by every provider. Provider code should throw these so the engine can
 * classify a failure (retry vs. give up) without knowing anything network-specific.
 */

export interface ProviderErrorOptions {
  /** Provider module id, e.g. "apify". */
  provider: string;
  message: string;
  /** HTTP status, when the failure came from a response. */
  status?: number;
  /** Machine-readable code from the upstream API, when available. */
  code?: string;
  /** Whether the caller may retry the same request. Defaults to `false`. */
  retryable?: boolean;
  cause?: unknown;
}

export class ProviderError extends Error {
  readonly provider: string;
  readonly status: number | undefined;
  readonly code: string | undefined;
  readonly retryable: boolean;

  constructor(options: ProviderErrorOptions) {
    super(options.message);
    this.name = "ProviderError";
    this.provider = options.provider;
    this.status = options.status;
    this.code = options.code;
    this.retryable = options.retryable ?? false;
    if (options.cause !== undefined) this.cause = options.cause;
  }
}

export interface RateLimitErrorOptions extends Omit<ProviderErrorOptions, "retryable"> {
  /** Milliseconds to wait before retrying, derived from `Retry-After` when present. */
  retryAfterMs?: number;
}

export class RateLimitError extends ProviderError {
  readonly retryAfterMs: number | undefined;

  constructor(options: RateLimitErrorOptions) {
    super({ ...options, retryable: true });
    this.name = "RateLimitError";
    this.retryAfterMs = options.retryAfterMs;
  }
}
