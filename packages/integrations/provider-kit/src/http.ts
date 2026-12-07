import { ProviderError, RateLimitError } from "./errors";

/** Anything shaped like the global `fetch` (so tests can inject a stub). */
export type FetchLike = typeof fetch;

export interface HttpResponse<T = unknown> {
  status: number;
  ok: boolean;
  headers: Headers;
  data: T;
}

export interface HttpRequestOptions {
  /** Absolute URL, or a path joined onto the client's `baseUrl`. */
  path: string;
  method?: string;
  headers?: Record<string, string>;
  query?: Record<string, string | number | boolean | undefined>;
  /** Serialised as JSON when present (see {@link form} for url-encoded bodies). */
  body?: unknown;
  /** Serialised as `application/x-www-form-urlencoded`; ignored when `body` is set. */
  form?: Record<string, string | number | boolean | undefined>;
  signal?: AbortSignal;
}

export interface HttpClientOptions {
  /** Provider id, used to tag thrown errors. */
  provider: string;
  /** Prefix for relative `path`s. */
  baseUrl?: string;
  /** Headers merged into every request (e.g. auth). */
  headers?: Record<string, string>;
  /** Fetch implementation. Defaults to the global `fetch`. */
  fetch?: FetchLike;
  timeoutMs?: number;
  /** Number of retries after the first attempt for retryable failures. */
  maxRetries?: number;
  baseRetryDelayMs?: number;
  /** Injectable for deterministic tests. */
  sleep?: (ms: number) => Promise<void>;
}

const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_RETRIES = 2;
const DEFAULT_RETRY_DELAY_MS = 500;

/**
 * A small, dependency-free HTTP client with exponential backoff, `Retry-After` support and
 * a per-request timeout. Providers should use this rather than calling `fetch` directly so
 * resilience behaviour is identical across every integration.
 */
export class HttpClient {
  private readonly provider: string;
  private readonly baseUrl: string | undefined;
  private readonly defaultHeaders: Record<string, string>;
  private readonly fetchImpl: FetchLike;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly baseRetryDelayMs: number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(options: HttpClientOptions) {
    this.provider = options.provider;
    this.baseUrl = options.baseUrl;
    this.defaultHeaders = options.headers ?? {};
    this.fetchImpl = options.fetch ?? ((...args) => fetch(...args));
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
    this.baseRetryDelayMs = options.baseRetryDelayMs ?? DEFAULT_RETRY_DELAY_MS;
    this.sleep = options.sleep ?? ((ms) => new Promise((done) => setTimeout(done, ms)));
  }

  async request<T = unknown>(req: HttpRequestOptions): Promise<HttpResponse<T>> {
    const url = this.buildUrl(req.path, req.query);
    const headers: Record<string, string> = {
      accept: "application/json",
      ...this.defaultHeaders,
      ...req.headers,
    };
    const isForm = req.body === undefined && req.form !== undefined;
    const body = serializeBody(req);
    if (body !== undefined && !hasHeader(headers, "content-type")) {
      headers["content-type"] = isForm ? "application/x-www-form-urlencoded" : "application/json";
    }
    const method = req.method ?? (body !== undefined ? "POST" : "GET");

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      let response: Response;
      const { signal, dispose } = this.makeSignal(req.signal);
      try {
        response = await this.fetchImpl(url, { method, headers, body, signal });
      } catch (error) {
        dispose();
        if (attempt < this.maxRetries) {
          await this.sleep(this.backoff(attempt));
          continue;
        }
        throw new ProviderError({
          provider: this.provider,
          message: `${this.provider} request failed: ${describe(error)}`,
          retryable: true,
          cause: error,
        });
      }
      dispose();

      const retryAfterMs = parseRetryAfter(response.headers.get("retry-after"));
      if (isRetryableStatus(response.status) && attempt < this.maxRetries) {
        await this.sleep(retryAfterMs ?? this.backoff(attempt));
        continue;
      }

      const data = await parseBody<T>(response);

      if (response.status === 429) {
        throw new RateLimitError({
          provider: this.provider,
          message: `${this.provider} rate limited the request (HTTP 429)`,
          status: response.status,
          code: extractCode(data),
          retryAfterMs,
        });
      }
      if (!response.ok) {
        throw new ProviderError({
          provider: this.provider,
          message: `${this.provider} responded with HTTP ${response.status}${errorSuffix(data)}`,
          status: response.status,
          code: extractCode(data),
          retryable: isRetryableStatus(response.status),
        });
      }
      return { status: response.status, ok: response.ok, headers: response.headers, data };
    }

    // Unreachable: the loop either returns or throws.
    throw new ProviderError({ provider: this.provider, message: `${this.provider} request failed` });
  }

  private buildUrl(path: string, query?: HttpRequestOptions["query"]): string {
    const base = /^https?:\/\//i.test(path) ? path : `${this.baseUrl ?? ""}${path}`;
    if (query === undefined) return base;
    const url = new URL(base);
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined) continue;
      url.searchParams.set(key, String(value));
    }
    return url.toString();
  }

  private backoff(attempt: number): number {
    return this.baseRetryDelayMs * 2 ** attempt;
  }

  private makeSignal(external?: AbortSignal): { signal: AbortSignal; dispose: () => void } {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error("timeout")), this.timeoutMs);
    const onAbort = (): void => controller.abort(external?.reason);
    if (external !== undefined) {
      if (external.aborted) controller.abort(external.reason);
      else external.addEventListener("abort", onAbort, { once: true });
    }
    return {
      signal: controller.signal,
      dispose: () => {
        clearTimeout(timer);
        external?.removeEventListener("abort", onAbort);
      },
    };
  }
}

export function createHttpClient(options: HttpClientOptions): HttpClient {
  return new HttpClient(options);
}

function serializeBody(req: HttpRequestOptions): string | undefined {
  if (req.body !== undefined) return JSON.stringify(req.body);
  if (req.form === undefined) return undefined;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(req.form)) {
    if (value === undefined) continue;
    params.set(key, String(value));
  }
  return params.toString();
}

function hasHeader(headers: Record<string, string>, name: string): boolean {
  const lower = name.toLowerCase();
  return Object.keys(headers).some((key) => key.toLowerCase() === lower);
}

function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

/** Parses both the delta-seconds and HTTP-date forms of `Retry-After`. */
function parseRetryAfter(value: string | null): number | undefined {
  if (value === null) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(value);
  if (!Number.isNaN(date)) return Math.max(0, date - Date.now());
  return undefined;
}

async function parseBody<T>(response: Response): Promise<T> {
  const text = await response.text();
  if (text.length === 0) return undefined as unknown as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    return text as unknown as T;
  }
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function extractCode(data: unknown): string | undefined {
  if (typeof data === "object" && data !== null) {
    const record = data as Record<string, unknown>;
    for (const key of ["code", "errorCode", "error", "type"]) {
      const value = record[key];
      if (typeof value === "string") return value;
    }
  }
  return undefined;
}

function errorSuffix(data: unknown): string {
  if (typeof data === "string") return data.length > 0 ? `: ${truncate(data)}` : "";
  if (typeof data === "object" && data !== null) {
    const record = data as Record<string, unknown>;
    const message = record["message"] ?? record["error"];
    if (typeof message === "string" && message.length > 0) return `: ${truncate(message)}`;
  }
  return "";
}

function truncate(value: string): string {
  return value.length > 300 ? `${value.slice(0, 300)}…` : value;
}
