import { describe, expect, it, vi, type Mock } from "vitest";
import type { Logger, ProviderConfig, RuntimeContext } from "@mcp-trigger-post/core";
import { ProviderError } from "@mcp-trigger-post/provider-kit";
import { BlueskyProvider, blueskyProvider } from "./provider";
import { detectFacets } from "./map";
import { BlueskyOptionsSchema, type BlueskyOptions } from "./schema";

const logger: Logger = { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} };

function makeContext(fetchImpl?: typeof fetch): RuntimeContext {
  return {
    env: {},
    logger,
    now: () => new Date("2026-01-01T00:00:00.000Z"),
    ...(fetchImpl !== undefined ? { fetch: fetchImpl } : {}),
  };
}

function makeConfig(options: Record<string, unknown> = {}): ProviderConfig<BlueskyOptions> {
  return {
    id: "bsky",
    provider: "bluesky",
    auth: { identifier: "me.test", password: "app-password" },
    options: BlueskyOptionsSchema.parse(options),
  };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function jwt(exp = 9_999_999_999): string {
  const encode = (value: unknown): string =>
    Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${encode({ alg: "none" })}.${encode({ exp })}.signature`;
}

function session(overrides: Record<string, unknown> = {}): Response {
  return json({
    accessJwt: jwt(),
    refreshJwt: "refresh-token",
    did: "did:plc:me",
    handle: "me.test",
    ...overrides,
  });
}

const postView = {
  uri: "at://did:plc:author/app.bsky.feed.post/3kabc",
  cid: "bafy-post",
  author: { did: "did:plc:author", handle: "alice.test", displayName: "Alice" },
  record: { text: "Acme shipped a thing", createdAt: "2025-12-31T10:00:00.000Z", langs: ["en"] },
  likeCount: 12,
  replyCount: 3,
  repostCount: 1,
};

type FetchMock = Mock<(url: string, init: RequestInit) => Promise<Response>>;

/** Routes requests so tests only stub the calls they exercise. */
function routedFetch(handlers: (url: string) => Response | undefined): FetchMock {
  return vi.fn(async (url: string, _init: RequestInit): Promise<Response> => {
    const response = handlers(url);
    if (response === undefined) throw new Error(`unexpected request: ${url}`);
    return response;
  });
}

describe("blueskyProvider", () => {
  it("declares the source+target contract", () => {
    expect(blueskyProvider.id).toBe("bluesky");
    expect(blueskyProvider.kind).toBe("both");
    expect(blueskyProvider.capabilities).toEqual(["scan", "post", "reply", "quote"]);
  });

  it("requires identifier and password", () => {
    const cfg = { ...makeConfig(), auth: {} };
    expect(() => new BlueskyProvider(cfg, makeContext())).toThrow(ProviderError);
  });
});

describe("BlueskyProvider.scan", () => {
  it("logs in, searches and normalises posts", async () => {
    const fetchMock = routedFetch((url) => {
      if (url.includes("createSession")) return session();
      if (url.includes("app.bsky.feed.searchPosts")) {
        return json({ posts: [postView], cursor: "next-page" });
      }
      return undefined;
    });
    const provider = new BlueskyProvider(
      makeConfig({ scan: "search", search: { query: "acme" } }),
      makeContext(fetchMock as unknown as typeof fetch),
    );

    const result = await provider.scan({ query: {} });

    const searchCall = fetchMock.mock.calls.find(([url]) => url.includes("searchPosts"));
    expect(searchCall?.[0]).toContain("https://public.api.bsky.app/xrpc/app.bsky.feed.searchPosts");
    expect(searchCall?.[0]).toContain("q=acme");
    expect(searchCall?.[0]).toContain("limit=50");

    expect(result.hasMore).toBe(true);
    expect(result.nextCursor).toBe("next-page");
    expect(result.posts[0]).toMatchObject({
      provider: "bluesky",
      sourceId: postView.uri,
      url: "https://bsky.app/profile/alice.test/post/3kabc",
      author: { id: "did:plc:author", handle: "alice.test", name: "Alice" },
      text: "Acme shipped a thing",
      createdAt: "2025-12-31T10:00:00.000Z",
      lang: "en",
      metrics: { likes: 12, replies: 3, reposts: 1 },
    });
  });

  it("rejects search scans without a query", async () => {
    const provider = new BlueskyProvider(
      makeConfig({ scan: "search" }),
      makeContext(routedFetch(() => undefined) as unknown as typeof fetch),
    );
    await expect(provider.scan({ query: {} })).rejects.toThrow(/requires options.search.query/);
  });

  it("filters mentions notifications by reason", async () => {
    const fetchMock = routedFetch((url) => {
      if (url.includes("createSession")) return session();
      if (url.includes("listNotifications")) {
        return json({
          notifications: [
            { ...postView, reason: "like" },
            { ...postView, uri: postView.uri.replace("3kabc", "3kdef"), reason: "mention" },
          ],
        });
      }
      return undefined;
    });
    const provider = new BlueskyProvider(
      makeConfig({ scan: "mentions" }),
      makeContext(fetchMock as unknown as typeof fetch),
    );

    const result = await provider.scan({ query: {} });
    expect(result.posts.map((post) => post.sourceId)).toEqual([
      "at://did:plc:author/app.bsky.feed.post/3kdef",
    ]);
  });
});

describe("BlueskyProvider.publish", () => {
  it("creates a top-level post with link facets", async () => {
    const fetchMock = routedFetch((url) => {
      if (url.includes("createSession")) return session();
      if (url.includes("createRecord")) {
        return json({ uri: "at://did:plc:me/app.bsky.feed.post/3knew", cid: "bafy-new" });
      }
      return undefined;
    });
    const provider = new BlueskyProvider(
      makeConfig({ langs: ["en"] }),
      makeContext(fetchMock as unknown as typeof fetch),
    );

    const result = await provider.publish({ mode: "post", text: "Hello https://acme.io/world" });

    expect(result).toEqual({
      ok: true,
      id: "at://did:plc:me/app.bsky.feed.post/3knew",
      url: "https://bsky.app/profile/me.test/post/3knew",
    });

    const createCall = fetchMock.mock.calls.find(([url]) => url.includes("createRecord"));
    const body = JSON.parse((createCall?.[1] as RequestInit).body as string) as Record<string, unknown>;
    expect(body["repo"]).toBe("did:plc:me");
    expect(body["collection"]).toBe("app.bsky.feed.post");
    const record = body["record"] as Record<string, unknown>;
    expect(record["text"]).toBe("Hello https://acme.io/world");
    expect(record["langs"]).toEqual(["en"]);
    expect(record["facets"]).toEqual([
      {
        index: { byteStart: 6, byteEnd: 27 },
        features: [{ $type: "app.bsky.richtext.facet#link", uri: "https://acme.io/world" }],
      },
    ]);
  });

  it("resolves the parent and sets the reply refs", async () => {
    const parentUri = "at://did:plc:author/app.bsky.feed.post/3kabc";
    const fetchMock = routedFetch((url) => {
      if (url.includes("createSession")) return session();
      if (url.includes("getRecord")) {
        return json({ uri: parentUri, cid: "bafy-parent", value: { text: "hi" } });
      }
      if (url.includes("createRecord")) {
        return json({ uri: "at://did:plc:me/app.bsky.feed.post/3kreply", cid: "bafy-reply" });
      }
      return undefined;
    });
    const provider = new BlueskyProvider(makeConfig(), makeContext(fetchMock as unknown as typeof fetch));

    await provider.publish({
      mode: "reply",
      text: "Thanks!",
      inReplyTo: { provider: "bluesky", sourceId: parentUri, url: "https://bsky.app/x" },
    });

    const createCall = fetchMock.mock.calls.find(([url]) => url.includes("createRecord"));
    const body = JSON.parse((createCall?.[1] as RequestInit).body as string) as {
      record: { reply: { root: unknown; parent: unknown } };
    };
    const ref = { uri: parentUri, cid: "bafy-parent" };
    expect(body.record.reply).toEqual({ root: ref, parent: ref });
  });

  it("does not call the API on a dry run", async () => {
    const fetchMock = routedFetch(() => undefined);
    const provider = new BlueskyProvider(makeConfig(), makeContext(fetchMock as unknown as typeof fetch));

    const result = await provider.publish({ mode: "post", text: "hi", dryRun: true });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result).toEqual({ ok: true, id: "dry-run" });
  });

  it("rejects unsupported modes", async () => {
    const provider = new BlueskyProvider(makeConfig(), makeContext());
    await expect(provider.publish({ mode: "dm", text: "hi" })).rejects.toThrow(/supports post, reply and quote/);
  });
});

describe("detectFacets", () => {
  it("emits UTF-8 byte offsets for links", () => {
    const facets = detectFacets("café → https://acme.io");
    expect(facets).toHaveLength(1);
    expect(facets[0]?.features[0]).toEqual({
      $type: "app.bsky.richtext.facet#link",
      uri: "https://acme.io",
    });
  });

  it("returns nothing when there are no links", () => {
    expect(detectFacets("just text")).toEqual([]);
  });
});
