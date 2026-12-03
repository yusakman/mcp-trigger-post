import { describe, expect, it, vi } from "vitest";
import type { Logger, ProviderConfig, RuntimeContext } from "@mcp-trigger-post/core";
import { ProviderError, RateLimitError } from "@mcp-trigger-post/provider-kit";
import { ApifySource, apifyProvider } from "./provider";
import { ApifyOptionsSchema, type ApifyOptions } from "./schema";

const logger: Logger = { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} };

function makeContext(fetchImpl?: typeof fetch): RuntimeContext {
  return {
    env: {},
    logger,
    now: () => new Date("2024-01-01T00:00:00.000Z"),
    ...(fetchImpl !== undefined ? { fetch: fetchImpl } : {}),
  };
}

function makeConfig(options: Partial<ApifyOptions>): ProviderConfig<ApifyOptions> {
  return {
    id: "apify-news",
    provider: "apify",
    auth: { token: "secret-token" },
    options: ApifyOptionsSchema.parse({ actorId: "user~actor", ...options }),
  };
}

function itemsResponse(items: unknown[]): Response {
  return new Response(JSON.stringify(items), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

describe("apifyProvider", () => {
  it("declares the source contract", () => {
    expect(apifyProvider.id).toBe("apify");
    expect(apifyProvider.kind).toBe("source");
    expect(apifyProvider.capabilities).toEqual(["scan"]);
  });

  it("requires an auth token", () => {
    const cfg = { ...makeConfig({}), auth: {} };
    expect(() => new ApifySource(cfg, makeContext())).toThrow(ProviderError);
  });
});

describe("ApifySource.scan", () => {
  it("calls run-sync-get-dataset-items with auth, input and query, then maps items", async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) =>
      itemsResponse([
        {
          id: "p1",
          url: "https://example.com/p1",
          text: "Acme shipped a thing",
          createdAt: "2024-02-02T10:00:00.000Z",
          author: { id: "u1", username: "alice", name: "Alice" },
          likes: 12,
        },
      ]),
    );
    const source = new ApifySource(
      makeConfig({ input: { query: "acme" } }),
      makeContext(fetchMock as unknown as typeof fetch),
    );

    const result = await source.scan({ query: {} });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("/v2/actors/user~actor/run-sync-get-dataset-items");
    expect(url).toContain("desc=true");
    expect(url).toContain("clean=true");
    expect(url).toContain("format=json");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer secret-token");
    expect(init.body).toBe(JSON.stringify({ query: "acme" }));

    expect(result.hasMore).toBe(false);
    expect(result.posts).toHaveLength(1);
    expect(result.posts[0]).toMatchObject({
      provider: "apify",
      sourceId: "p1",
      text: "Acme shipped a thing",
      author: { id: "u1", handle: "alice", name: "Alice" },
      metrics: { likes: 12 },
    });
    expect(result.posts[0]?.raw).toEqual(expect.objectContaining({ id: "p1" }));
  });

  it("uses actor-tasks when task=true and paginates via cursor", async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) =>
      itemsResponse([{ id: "a" }, { id: "b" }]),
    );
    const source = new ApifySource(
      makeConfig({ task: true, input: {}, maxItems: 2, map: ApifyOptionsSchema.parse({ actorId: "x" }).map }),
      makeContext(fetchMock as unknown as typeof fetch),
    );

    const result = await source.scan({ query: {}, cursor: "40" });

    const [url] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("/v2/actor-tasks/user~actor/run-sync-get-dataset-items");
    expect(url).toContain("offset=40");
    expect(url).toContain("limit=2");
    expect(result.hasMore).toBe(true);
    expect(result.nextCursor).toBe("42");
    expect(result.posts.map((post) => post.sourceId)).toEqual(["a", "b"]);
  });

  it("honours a custom field mapping", async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) =>
      itemsResponse([{ pk: 7, permalink: "https://x/7", body: "hi", username: "bob", at: "2024-03-03" }]),
    );
    const source = new ApifySource(
      makeConfig({
        map: {
          sourceId: "pk",
          url: "permalink",
          text: "body",
          createdAt: "at",
          authorId: "username",
          authorHandle: "username",
          authorName: "",
          lang: "",
          channel: "",
          likes: "",
          replies: "",
          reposts: "",
          score: "",
        },
      }),
      makeContext(fetchMock as unknown as typeof fetch),
    );

    const result = await source.scan({ query: {} });
    expect(result.posts[0]).toMatchObject({
      sourceId: "7",
      url: "https://x/7",
      text: "hi",
      createdAt: "2024-03-03",
      author: { id: "bob", handle: "bob" },
    });
    expect(result.posts[0]?.metrics).toBeUndefined();
  });

  it("surfaces upstream rate limits as RateLimitError", async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ error: "rate limited" }), {
          status: 429,
          headers: { "content-type": "application/json", "retry-after": "5" },
        }),
    );
    const source = new ApifySource(makeConfig({}), makeContext(fetchMock as unknown as typeof fetch), {
      http: { sleep: () => Promise.resolve(), baseRetryDelayMs: 1 },
    });

    await expect(source.scan({ query: {} })).rejects.toBeInstanceOf(RateLimitError);
  });
});
