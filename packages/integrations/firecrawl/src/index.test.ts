import { describe, expect, it, vi, type Mock } from "vitest";
import type { Logger, ProviderConfig, RuntimeContext } from "@mcp-trigger-post/core";
import { ProviderError } from "@mcp-trigger-post/provider-kit";
import { FirecrawlSource, firecrawlProvider } from "./provider";
import { firecrawlDocumentToPost, hostnameOf } from "./map";
import { FirecrawlOptionsSchema, type FirecrawlOptions } from "./schema";

const logger: Logger = { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} };

function makeContext(fetchImpl?: typeof fetch): RuntimeContext {
  return {
    env: {},
    logger,
    now: () => new Date("2026-01-01T00:00:00.000Z"),
    ...(fetchImpl !== undefined ? { fetch: fetchImpl } : {}),
  };
}

function makeConfig(options: Record<string, unknown> = {}): ProviderConfig<FirecrawlOptions> {
  return {
    id: "web",
    provider: "firecrawl",
    auth: { apiKey: "fc-test-key" },
    options: FirecrawlOptionsSchema.parse(options),
  };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

type FetchMock = Mock<(url: string, init: RequestInit) => Promise<Response>>;

/** Routes requests by URL, decoding the JSON body so tests can assert on it. */
function routedFetch(
  handler: (url: string, body: Record<string, unknown>) => Response | undefined,
): FetchMock {
  return vi.fn(async (url: string, init: RequestInit): Promise<Response> => {
    const body =
      typeof init.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {};
    const response = handler(url, body);
    if (response === undefined) throw new Error(`unexpected request: ${url}`);
    return response;
  });
}

/** Reads the JSON body of the first request whose URL matches. */
function bodyOf(fetchMock: FetchMock, suffix: string): Record<string, unknown> {
  const call = fetchMock.mock.calls.find(([url]) => url.endsWith(suffix));
  return JSON.parse((call?.[1] as RequestInit).body as string) as Record<string, unknown>;
}

describe("firecrawlProvider", () => {
  it("declares the source contract", () => {
    expect(firecrawlProvider.id).toBe("firecrawl");
    expect(firecrawlProvider.kind).toBe("source");
    expect(firecrawlProvider.capabilities).toEqual(["scan"]);
  });

  it("requires an apiKey", () => {
    const cfg = { ...makeConfig(), auth: {} };
    expect(() => new FirecrawlSource(cfg, makeContext())).toThrow(ProviderError);
  });
});

describe("FirecrawlSource.scan (scrape)", () => {
  const pages: Record<string, unknown> = {
    "https://acme.io/pricing": {
      markdown: "Acme costs $10/mo",
      metadata: { title: "Pricing — Acme", sourceURL: "https://acme.io/pricing", language: "en" },
    },
    "https://acme.io/changelog": {
      markdown: "Shipped SSO",
      metadata: { title: "Changelog — Acme", sourceURL: "https://acme.io/changelog" },
    },
  };

  it("scrapes every watched url and content-addresses each page", async () => {
    const fetchMock = routedFetch((url, body) => {
      if (url.endsWith("/v1/scrape")) return json({ success: true, data: pages[body["url"] as string] });
      return undefined;
    });
    const provider = new FirecrawlSource(
      makeConfig({ scan: "scrape", urls: Object.keys(pages) }),
      makeContext(fetchMock as unknown as typeof fetch),
    );

    const result = await provider.scan({ query: {} });

    expect(result.hasMore).toBe(false);
    expect(result.posts).toHaveLength(2);
    expect(result.posts[0]).toMatchObject({
      provider: "firecrawl",
      url: "https://acme.io/pricing",
      author: { id: "acme.io", handle: "acme.io", name: "Pricing — Acme" },
      text: "Acme costs $10/mo",
      lang: "en",
      context: { channel: "acme.io" },
    });
    expect(result.posts[0]?.sourceId).toMatch(/^https:\/\/acme\.io\/pricing#[0-9a-f]{16}$/);

    const body = bodyOf(fetchMock, "/v1/scrape");
    expect(body["url"]).toBe("https://acme.io/pricing");
    expect(body["formats"]).toEqual(["markdown"]);
    expect(body["onlyMainContent"]).toBe(true);
  });

  it("rejects a scrape scan without urls", async () => {
    const provider = new FirecrawlSource(
      makeConfig({ scan: "scrape" }),
      makeContext(routedFetch(() => undefined) as unknown as typeof fetch),
    );
    await expect(provider.scan({ query: {} })).rejects.toThrow(/requires options.urls/);
  });
});

describe("FirecrawlSource.scan (search)", () => {
  it("searches and keeps the plain url as the sourceId", async () => {
    const fetchMock = routedFetch((url) => {
      if (url.endsWith("/v1/search")) {
        return json({
          success: true,
          data: [
            {
              url: "https://news.example/acme-raises",
              title: "Acme raises",
              description: "Acme raised a round",
              markdown: "Acme raised a round led by X",
            },
          ],
        });
      }
      return undefined;
    });
    const provider = new FirecrawlSource(
      makeConfig({ scan: "search", search: { query: "acme.io", tbs: "qdr:w" } }),
      makeContext(fetchMock as unknown as typeof fetch),
    );

    const result = await provider.scan({ query: {} });

    expect(result.posts[0]).toMatchObject({
      provider: "firecrawl",
      sourceId: "https://news.example/acme-raises",
      url: "https://news.example/acme-raises",
      author: { id: "news.example", handle: "news.example", name: "Acme raises" },
      text: "Acme raised a round led by X",
    });

    const body = bodyOf(fetchMock, "/v1/search");
    expect(body["query"]).toBe("acme.io");
    expect(body["tbs"]).toBe("qdr:w");
    expect(body["limit"]).toBe(50);
    expect(body["scrapeOptions"]).toEqual({ formats: ["markdown"], onlyMainContent: true });
  });

  it("prefers a keywords query over options.search.query", async () => {
    const fetchMock = routedFetch((url) =>
      url.endsWith("/v1/search") ? json({ success: true, data: [] }) : undefined,
    );
    const provider = new FirecrawlSource(
      makeConfig({ scan: "search", search: { query: "ignored" } }),
      makeContext(fetchMock as unknown as typeof fetch),
    );

    await provider.scan({ query: { keywords: ["acme", "app"] } });

    expect(bodyOf(fetchMock, "/v1/search")["query"]).toBe("acme app");
  });

  it("rejects a search scan without a query", async () => {
    const provider = new FirecrawlSource(
      makeConfig({ scan: "search" }),
      makeContext(routedFetch(() => undefined) as unknown as typeof fetch),
    );
    await expect(provider.scan({ query: {} })).rejects.toThrow(/requires options.search.query/);
  });
});

describe("firecrawlDocumentToPost", () => {
  const now = new Date("2026-01-01T00:00:00.000Z");

  it("changing the page content changes the sourceId", () => {
    const before = firecrawlDocumentToPost(
      { markdown: "v1", metadata: { sourceURL: "https://acme.io/pricing" } },
      now,
      { changeAddressed: true },
    );
    const after = firecrawlDocumentToPost(
      { markdown: "v2", metadata: { sourceURL: "https://acme.io/pricing" } },
      now,
      { changeAddressed: true },
    );
    expect(before.sourceId).not.toBe(after.sourceId);
    expect(before.sourceId.startsWith("https://acme.io/pricing#")).toBe(true);
  });

  it("falls back to now and the hostname for a bare page", () => {
    const post = firecrawlDocumentToPost(
      { url: "https://acme.io/x", markdown: "hello" },
      now,
      { changeAddressed: false },
    );
    expect(post.sourceId).toBe("https://acme.io/x");
    expect(post.createdAt).toBe(now.toISOString());
    expect(post.author.handle).toBe("acme.io");
  });
});

describe("hostnameOf", () => {
  it("returns an empty string for malformed urls", () => {
    expect(hostnameOf("not a url")).toBe("");
  });
});
