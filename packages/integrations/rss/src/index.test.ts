import { describe, expect, it, vi } from "vitest";
import type { Logger, ProviderConfig, RuntimeContext } from "@mcp-trigger-post/core";
import { ProviderError } from "@mcp-trigger-post/provider-kit";
import { RssSource, rssProvider } from "./provider";
import { RssOptionsSchema, type RssOptions } from "./schema";
import { parseFeed, toPlainText } from "./parse";

const logger: Logger = { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} };

function makeContext(fetchImpl?: typeof fetch): RuntimeContext {
  return {
    env: {},
    logger,
    now: () => new Date("2024-05-01T00:00:00.000Z"),
    ...(fetchImpl !== undefined ? { fetch: fetchImpl } : {}),
  };
}

function makeConfig(options: Partial<RssOptions>): ProviderConfig<RssOptions> {
  return {
    id: "rss-blogs",
    provider: "rss",
    auth: {},
    options: RssOptionsSchema.parse({ feeds: ["https://example.com/feed.xml"], ...options }),
  };
}

function xmlResponse(body: string): Response {
  return new Response(body, { status: 200, headers: { "content-type": "application/rss+xml" } });
}

const RSS_2_0 = `<?xml version="1.0"?>
<rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <channel>
    <title>Acme Blog</title>
    <item>
      <title>Acme &amp; the thing</title>
      <link>https://example.com/p1</link>
      <guid isPermaLink="false">post-1</guid>
      <description><![CDATA[<p>Acme shipped <b>something</b> today.</p>]]></description>
      <pubDate>Mon, 01 Apr 2024 12:00:00 GMT</pubDate>
      <dc:creator>alice</dc:creator>
    </item>
  </channel>
</rss>`;

const ATOM = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Acme Atom</title>
  <entry>
    <id>tag:example.com,2024:2</id>
    <title>Hello Acme</title>
    <link rel="alternate" href="https://example.com/p2"/>
    <link rel="self" href="https://example.com/p2.json"/>
    <summary>A short summary about Acme.</summary>
    <published>2024-03-02T08:30:00Z</published>
    <author><name>Bob</name><email>bob@example.com</email></author>
  </entry>
</feed>`;

describe("parseFeed", () => {
  it("reads RSS 2.0 items, unwrapping CDATA and decoding entities", () => {
    const feed = parseFeed(RSS_2_0);
    expect(feed.title).toBe("Acme Blog");
    expect(feed.entries).toHaveLength(1);
    expect(feed.entries[0]).toMatchObject({
      id: "post-1",
      title: "Acme & the thing",
      url: "https://example.com/p1",
      authorName: "alice",
      date: "2024-04-01T12:00:00.000Z",
    });
    expect(feed.entries[0]?.text).toContain("Acme shipped something today.");
  });

  it("reads Atom entries, choosing the alternate link and author", () => {
    const feed = parseFeed(ATOM);
    expect(feed.title).toBe("Acme Atom");
    expect(feed.entries[0]).toMatchObject({
      id: "tag:example.com,2024:2",
      url: "https://example.com/p2",
      authorName: "Bob",
      authorId: "bob@example.com",
      date: "2024-03-02T08:30:00.000Z",
    });
    expect(feed.entries[0]?.text).toContain("Hello Acme");
    expect(feed.entries[0]?.text).toContain("A short summary about Acme.");
  });

  it("collapses markup and whitespace to plain text", () => {
    expect(toPlainText("<p>a&nbsp; &amp; b</p>\n  <span>c</span>")).toBe("a & b c");
  });
});

describe("rssProvider", () => {
  it("declares the source contract", () => {
    expect(rssProvider.id).toBe("rss");
    expect(rssProvider.kind).toBe("source");
    expect(rssProvider.capabilities).toEqual(["scan"]);
  });
});

describe("RssSource.scan", () => {
  it("fetches feeds with a feed Accept header and namespaces sourceId by feed", async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => xmlResponse(RSS_2_0));
    const source = new RssSource(makeConfig({}), makeContext(fetchMock as unknown as typeof fetch));

    const result = await source.scan({ query: {} });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://example.com/feed.xml");
    expect((init.headers as Record<string, string>).accept).toContain("application/rss+xml");

    expect(result.hasMore).toBe(false);
    expect(result.posts).toHaveLength(1);
    expect(result.posts[0]).toMatchObject({
      provider: "rss",
      sourceId: "https://example.com/feed.xml#post-1",
      text: expect.stringContaining("Acme shipped something today."),
      author: { id: "alice", handle: "alice" },
      context: { channel: "Acme Blog" },
    });
  });

  it("caps the number of posts across feeds", async () => {
    const fetchMock = vi.fn(async () => xmlResponse(ATOM));
    const source = new RssSource(
      makeConfig({ feeds: ["https://a/feed", "https://b/feed"], maxItems: 1 }),
      makeContext(fetchMock as unknown as typeof fetch),
    );

    const result = await source.scan({ query: {} });
    expect(result.posts).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("sends a configured user-agent", async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => xmlResponse(RSS_2_0));
    const source = new RssSource(
      makeConfig({ userAgent: "mcp-trigger-post/0.0.0" }),
      makeContext(fetchMock as unknown as typeof fetch),
    );
    await source.scan({ query: {} });
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect((init.headers as Record<string, string>)["user-agent"]).toBe("mcp-trigger-post/0.0.0");
  });

  it("surfaces HTTP failures as ProviderError", async () => {
    const fetchMock = vi.fn(
      async () => new Response("nope", { status: 500, headers: { "content-type": "text/plain" } }),
    );
    const source = new RssSource(makeConfig({}), makeContext(fetchMock as unknown as typeof fetch), {
      http: { maxRetries: 0 },
    });
    await expect(source.scan({ query: {} })).rejects.toBeInstanceOf(ProviderError);
  });
});
