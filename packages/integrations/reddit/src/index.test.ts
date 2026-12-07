import { describe, expect, it, vi, type Mock } from "vitest";
import type { Logger, ProviderConfig, RuntimeContext } from "@mcp-trigger-post/core";
import { ProviderError } from "@mcp-trigger-post/provider-kit";
import { RedditProvider, redditProvider } from "./provider";
import { RedditOptionsSchema, type RedditOptions } from "./schema";

const logger: Logger = { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} };

function makeContext(fetchImpl?: typeof fetch): RuntimeContext {
  return {
    env: {},
    logger,
    now: () => new Date("2026-01-01T00:00:00.000Z"),
    ...(fetchImpl !== undefined ? { fetch: fetchImpl } : {}),
  };
}

function makeConfig(
  options: Record<string, unknown> = {},
  auth: Record<string, string> = { clientId: "id", clientSecret: "secret" },
): ProviderConfig<RedditOptions> {
  return { id: "reddit", provider: "reddit", auth, options: RedditOptionsSchema.parse(options) };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function tokenResponse(): Response {
  return json({ access_token: "tok_123", expires_in: 3600, token_type: "bearer" });
}

const child = {
  kind: "t3",
  data: {
    id: "abc123",
    name: "t3_abc123",
    permalink: "/r/saas/comments/abc123/acme_launched/",
    url: "https://acme.io",
    author: "startupguy",
    author_fullname: "t2_xyz",
    title: "Acme launched",
    selftext: "Thoughts?",
    created_utc: 1_700_000_000,
    subreddit: "saas",
    score: 42,
    ups: 42,
    num_comments: 7,
  },
};

type FetchMock = Mock<(url: string, init: RequestInit) => Promise<Response>>;

function routedFetch(handlers: (url: string, init: RequestInit) => Response | undefined): FetchMock {
  return vi.fn(async (url: string, init: RequestInit): Promise<Response> => {
    const response = handlers(url, init);
    if (response === undefined) throw new Error(`unexpected request: ${url}`);
    return response;
  });
}

function formOf(init: RequestInit): URLSearchParams {
  return new URLSearchParams(String(init.body));
}

describe("redditProvider", () => {
  it("declares the source+target contract", () => {
    expect(redditProvider.id).toBe("reddit");
    expect(redditProvider.kind).toBe("both");
    expect(redditProvider.capabilities).toEqual(["scan", "post", "comment", "reply"]);
  });

  it("requires clientId and clientSecret", () => {
    expect(() => new RedditProvider(makeConfig({}, {}), makeContext())).toThrow(ProviderError);
  });
});

describe("RedditProvider.scan", () => {
  it("uses an app-only token and reads a subreddit listing", async () => {
    const fetchMock = routedFetch((url) => {
      if (url.includes("access_token")) return tokenResponse();
      if (url.includes("/r/saas/new")) return json({ data: { after: "t3_next", children: [child] } });
      return undefined;
    });
    const provider = new RedditProvider(
      makeConfig({ subreddits: ["saas"], limit: 1 }),
      makeContext(fetchMock as unknown as typeof fetch),
    );

    const result = await provider.scan({ query: {} });

    const tokenCall = fetchMock.mock.calls.find(([url]) => url.includes("access_token"));
    expect((tokenCall?.[1].headers as Record<string, string>).authorization).toMatch(/^Basic /);
    expect(formOf(tokenCall?.[1] as RequestInit).get("grant_type")).toBe("client_credentials");

    const listingCall = fetchMock.mock.calls.find(([url]) => url.includes("/r/saas/new"));
    expect(listingCall?.[0]).toContain("limit=1");
    expect(listingCall?.[0]).toContain("raw_json=1");
    expect((listingCall?.[1].headers as Record<string, string>).authorization).toBe("Bearer tok_123");

    expect(result.hasMore).toBe(true);
    expect(result.nextCursor).toBe("t3_next");
    expect(result.posts[0]).toMatchObject({
      provider: "reddit",
      sourceId: "t3_abc123",
      url: "https://www.reddit.com/r/saas/comments/abc123/acme_launched/",
      author: { id: "t2_xyz", handle: "startupguy" },
      text: "Acme launched\n\nThoughts?",
      createdAt: "2023-11-14T22:13:20.000Z",
      metrics: { likes: 42, replies: 7, score: 42 },
      context: { channel: "saas", threadId: "abc123" },
    });
  });

  it("searches site-wide when scanning without subreddits", async () => {
    const fetchMock = routedFetch((url) => {
      if (url.includes("access_token")) return tokenResponse();
      if (url.includes("/search")) return json({ data: { children: [child] } });
      return undefined;
    });
    const provider = new RedditProvider(
      makeConfig({ search: { query: "acme" } }),
      makeContext(fetchMock as unknown as typeof fetch),
    );

    await provider.scan({ query: {} });

    const searchCall = fetchMock.mock.calls.find(([url]) => url.includes("/search"));
    expect(searchCall?.[0]).toContain("q=acme");
    expect(searchCall?.[0]).toContain("sort=new");
    expect(searchCall?.[0]).not.toContain("restrict_sr");
  });

  it("restricts search to a single subreddit when one is configured", async () => {
    const fetchMock = routedFetch((url) => {
      if (url.includes("access_token")) return tokenResponse();
      if (url.includes("/r/saas/search")) return json({ data: { children: [] } });
      return undefined;
    });
    const provider = new RedditProvider(
      makeConfig({ subreddits: ["saas"], search: { query: "acme" } }),
      makeContext(fetchMock as unknown as typeof fetch),
    );

    await provider.scan({ query: {} });

    const searchCall = fetchMock.mock.calls.find(([url]) => url.includes("/r/saas/search"));
    expect(searchCall?.[0]).toContain("restrict_sr=1");
  });

  it("rejects a scan with no subreddits and no search", async () => {
    const fetchMock = routedFetch((url) => (url.includes("access_token") ? tokenResponse() : undefined));
    const provider = new RedditProvider(makeConfig({}), makeContext(fetchMock as unknown as typeof fetch));
    await expect(provider.scan({ query: {} })).rejects.toThrow(/requires options.subreddits/);
  });
});

describe("RedditProvider.publish", () => {
  it("comments on the matched submission using its fullname (user grant)", async () => {
    const fetchMock = routedFetch((url) => {
      if (url.includes("access_token")) return tokenResponse();
      if (url.includes("/api/comment")) {
        return json({
          json: {
            errors: [],
            data: { things: [{ kind: "t1", data: { name: "t1_new", permalink: "/r/saas/comments/abc123/x/new/" } }] },
          },
        });
      }
      return undefined;
    });
    const provider = new RedditProvider(
      makeConfig({}, { clientId: "id", clientSecret: "secret", username: "u", password: "p" }),
      makeContext(fetchMock as unknown as typeof fetch),
    );

    const result = await provider.publish({
      mode: "reply",
      text: "Thanks for sharing!",
      inReplyTo: { provider: "reddit", sourceId: "t3_abc123", url: "https://reddit.com/x" },
    });

    const commentCall = fetchMock.mock.calls.find(([url]) => url.includes("/api/comment"));
    const form = formOf(commentCall?.[1] as RequestInit);
    expect(form.get("thing_id")).toBe("t3_abc123");
    expect(form.get("text")).toBe("Thanks for sharing!");
    expect(form.get("api_type")).toBe("json");
    expect((commentCall?.[1].headers as Record<string, string>)["content-type"]).toBe(
      "application/x-www-form-urlencoded",
    );

    expect(result).toEqual({ ok: true, id: "t1_new", url: "https://www.reddit.com/r/saas/comments/abc123/x/new/" });
  });

  it("submits a self-post to the configured subreddit", async () => {
    const fetchMock = routedFetch((url) => {
      if (url.includes("access_token")) return tokenResponse();
      if (url.includes("/api/submit")) {
        return json({ json: { errors: [], data: { name: "t3_new", url: "https://reddit.com/r/saas/new" } } });
      }
      return undefined;
    });
    const provider = new RedditProvider(makeConfig({ subreddit: "saas" }), makeContext(fetchMock as unknown as typeof fetch));

    const result = await provider.publish({ mode: "post", text: "Hello world\nmore detail" });

    const submitCall = fetchMock.mock.calls.find(([url]) => url.includes("/api/submit"));
    const form = formOf(submitCall?.[1] as RequestInit);
    expect(form.get("sr")).toBe("saas");
    expect(form.get("kind")).toBe("self");
    expect(form.get("title")).toBe("Hello world");
    expect(form.get("text")).toBe("Hello world\nmore detail");

    expect(result).toEqual({ ok: true, id: "t3_new", url: "https://reddit.com/r/saas/new" });
  });

  it("surfaces Reddit API errors", async () => {
    const fetchMock = routedFetch((url) => {
      if (url.includes("access_token")) return tokenResponse();
      if (url.includes("/api/comment")) {
        return json({ json: { errors: [["RATELIMIT", "you are doing that too much", ""]], data: {} } });
      }
      return undefined;
    });
    const provider = new RedditProvider(makeConfig(), makeContext(fetchMock as unknown as typeof fetch));

    await expect(
      provider.publish({ mode: "comment", text: "hi", inReplyTo: { provider: "reddit", sourceId: "t3_x", url: "" } }),
    ).rejects.toThrow(/RATELIMIT: you are doing that too much/);
  });

  it("requires inReplyTo for comments", async () => {
    const fetchMock = routedFetch((url) => (url.includes("access_token") ? tokenResponse() : undefined));
    const provider = new RedditProvider(makeConfig(), makeContext(fetchMock as unknown as typeof fetch));
    await expect(provider.publish({ mode: "comment", text: "hi" })).rejects.toThrow(/requires inReplyTo.sourceId/);
  });

  it("does not call the API on a dry run", async () => {
    const fetchMock = routedFetch(() => undefined);
    const provider = new RedditProvider(makeConfig(), makeContext(fetchMock as unknown as typeof fetch));

    const result = await provider.publish({ mode: "post", text: "hi", dryRun: true });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result).toEqual({ ok: true, id: "dry-run" });
  });

  it("rejects unsupported modes", async () => {
    const provider = new RedditProvider(makeConfig(), makeContext());
    await expect(provider.publish({ mode: "dm", text: "hi" })).rejects.toThrow(/supports post, comment and reply/);
  });
});
