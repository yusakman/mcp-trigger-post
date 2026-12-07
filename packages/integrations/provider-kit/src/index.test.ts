import { describe, expect, it, vi } from "vitest";
import { defineProvider, requiredAuth } from "./define-provider";
import { ProviderError } from "./errors";
import { createHttpClient, type FetchLike, type HttpClientOptions } from "./http";

function client(fetchImpl: FetchLike, overrides: Partial<HttpClientOptions> = {}) {
  return createHttpClient({
    provider: "test",
    baseUrl: "https://api.example.com",
    fetch: fetchImpl,
    sleep: () => Promise.resolve(),
    maxRetries: 0,
    ...overrides,
  });
}

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
    ...init,
  });
}

describe("HttpClient", () => {
  it("joins the base URL, applies query, headers and a JSON body", async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => jsonResponse({ ok: true }));
    const http = client(fetchMock as unknown as FetchLike, {
      headers: { authorization: "Bearer t" },
    });

    const result = await http.request<{ ok: boolean }>({
      path: "/v1/things",
      method: "POST",
      query: { limit: 10, skip: undefined, clean: true },
      body: { hello: "world" },
    });

    expect(result.data).toEqual({ ok: true });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.example.com/v1/things?limit=10&clean=true");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer t");
    expect((init.headers as Record<string, string>)["content-type"]).toBe("application/json");
    expect(init.body).toBe(JSON.stringify({ hello: "world" }));
  });

  it("serialises a `form` body as url-encoded", async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => jsonResponse({ ok: true }));
    const http = client(fetchMock as unknown as FetchLike);

    await http.request({
      path: "/oauth/token",
      form: { grant_type: "client_credentials", scope: "read", skip: undefined },
    });

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>)["content-type"]).toBe(
      "application/x-www-form-urlencoded",
    );
    expect(init.body).toBe("grant_type=client_credentials&scope=read");
  });

  it("retries retryable failures then succeeds", async () => {
    const fetchMock = vi
      .fn<(url: string, init: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(jsonResponse({ error: "boom" }, { status: 500 }))
      .mockResolvedValueOnce(jsonResponse({ ok: true }));
    const http = client(fetchMock as unknown as FetchLike, { maxRetries: 2, baseRetryDelayMs: 1 });

    const result = await http.request<{ ok: boolean }>({ path: "/v1/x" });

    expect(result.data).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("throws RateLimitError with the parsed Retry-After", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse(
        { message: "slow down" },
        { status: 429, headers: { "content-type": "application/json", "retry-after": "2" } },
      ),
    );
    const http = client(fetchMock as unknown as FetchLike);

    await expect(http.request({ path: "/v1/x" })).rejects.toMatchObject({
      name: "RateLimitError",
      provider: "test",
      status: 429,
      retryAfterMs: 2000,
      retryable: true,
    });
  });

  it("throws a non-retryable ProviderError for 4xx with the upstream code", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ code: "bad_request" }, { status: 400 }),
    );
    const http = client(fetchMock as unknown as FetchLike);

    const error = await http.request({ path: "/v1/x" }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ProviderError);
    expect(error).toMatchObject({ status: 400, code: "bad_request", retryable: false });
  });

  it("wraps network failures as retryable ProviderErrors", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("ECONNRESET");
    });
    const http = client(fetchMock as unknown as FetchLike);

    await expect(http.request({ path: "/v1/x" })).rejects.toMatchObject({
      name: "ProviderError",
      retryable: true,
    });
  });
});

describe("defineProvider", () => {
  it("returns the module unchanged", () => {
    const module = defineProvider({
      id: "demo",
      kind: "source",
      capabilities: ["scan"],
      optionsSchema: { parse: (input) => input as Record<string, never> },
      create: () => ({ scan: async () => ({ posts: [], hasMore: false }) }),
    });
    expect(module.id).toBe("demo");
  });

  it("requiredAuth returns present values and throws for missing ones", () => {
    expect(requiredAuth({ token: "abc" }, "token", "apify")).toBe("abc");
    expect(() => requiredAuth({}, "token", "apify")).toThrow(ProviderError);
    expect(() => requiredAuth({ token: "  " }, "token", "apify")).toThrow(/Missing required auth/);
  });
});
