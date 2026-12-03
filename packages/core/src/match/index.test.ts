import { describe, expect, it, vi } from "vitest";
import type { Logger, Post } from "../types";
import type { MatchConfig } from "../config";
import { MatchSchema } from "../config";
import { createMatcher } from "./index";
import { createLlmJudge, parseJudge, type LlmJudge } from "./llm-judge";

const noop = (): void => {};
const logger: Logger = { debug: noop, info: noop, warn: noop, error: noop };

function post(overrides: Partial<Post> = {}): Post {
  return {
    provider: "rss",
    sourceId: "1",
    url: "https://example.com/1",
    author: { id: "u1", handle: "alice" },
    text: "Acme shipped a new product today",
    createdAt: "2024-01-01T00:00:00.000Z",
    raw: {},
    ...overrides,
  };
}

function ctx(overrides: Partial<Post> = {}): { post: Post; logger: Logger } {
  return { post: post(overrides), logger };
}

function match(partial: unknown): MatchConfig {
  return MatchSchema.parse(partial);
}

describe("createMatcher / keywords", () => {
  it("matches case-insensitively on any keyword", async () => {
    const matcher = createMatcher(match({ any: [{ keywords: ["acme", "globex"] }] }));
    expect((await matcher.test(ctx())).matched).toBe(true);
    expect((await matcher.test(ctx({ text: "unrelated" }))).matched).toBe(false);
  });

  it("treats an empty config as match-everything", async () => {
    const matcher = createMatcher(match({}));
    expect((await matcher.test(ctx())).matched).toBe(true);
  });
});

describe("createMatcher / composition", () => {
  it("requires every `all` branch", async () => {
    const matcher = createMatcher(
      match({ all: [{ keywords: ["acme"] }, { language: ["en"] }] }),
    );
    expect((await matcher.test(ctx({ lang: "en" }))).matched).toBe(true);
    const wrongLang = await matcher.test(ctx({ lang: "fr" }));
    expect(wrongLang.matched).toBe(false);
    expect(wrongLang.reason).toMatch(/^all:/);
  });

  it("rejects when a `not` branch matches", async () => {
    const matcher = createMatcher(match({ not: [{ author: ["alice"] }] }));
    expect((await matcher.test(ctx())).matched).toBe(false);
    expect((await matcher.test(ctx({ author: { id: "u2", handle: "bob" } }))).matched).toBe(true);
  });

  it("passes when any `any` branch matches", async () => {
    const matcher = createMatcher(
      match({ any: [{ keywords: ["nope"] }, { regex: "shipped\\s+a" }] }),
    );
    expect((await matcher.test(ctx())).matched).toBe(true);
  });

  it("applies author, notAuthor and minScore", async () => {
    const scoped = createMatcher(
      match({ all: [{ author: ["@alice"] }, { notAuthor: ["spammer"] }, { minScore: 5 }] }),
    );
    expect((await scoped.test(ctx({ metrics: { score: 10 } }))).matched).toBe(true);
    expect((await scoped.test(ctx({ metrics: { score: 1 } }))).matched).toBe(false);
  });
});

describe("createMatcher / llm condition", () => {
  it("requires a judge when the config uses llm", () => {
    expect(() => createMatcher(match({ any: [{ llm: { prompt: "about acme?" } }] }))).toThrow(
      /requires an LLM judge/,
    );
  });

  it("uses the injected judge and its threshold", async () => {
    const judge: LlmJudge = vi.fn(async () => ({ matched: true, score: 0.4 }));
    const matcher = createMatcher(
      match({ any: [{ llm: { prompt: "about acme?", threshold: 0.7 } }] }),
      { llmJudge: judge },
    );
    const result = await matcher.test(ctx());
    expect(result.matched).toBe(false);
    expect(result.reason).toMatch(/below threshold/);
    expect(judge).toHaveBeenCalledOnce();
  });
});

describe("parseJudge", () => {
  it("reads JSON verdicts, bare answers and follow-up text", () => {
    expect(parseJudge('{"match": true, "score": 0.9}')).toEqual({ matched: true, score: 0.9 });
    expect(parseJudge("yes, it does")).toEqual({ matched: true });
    expect(parseJudge("No.").matched).toBe(false);
    expect(parseJudge('Here you go: {"score": 0.2}').matched).toBe(false);
  });
});

describe("createLlmJudge", () => {
  it("prompts the adapter and parses the reply", async () => {
    const adapter = {
      id: "stub",
      complete: vi.fn(async () => ({ text: '{"match": true, "score": 0.8}' })),
    };
    const judge = createLlmJudge(adapter);
    const result = await judge(post(), "Does it mention Acme?");
    expect(result).toEqual({ matched: true, score: 0.8 });
    expect(adapter.complete).toHaveBeenCalledOnce();
  });
});
