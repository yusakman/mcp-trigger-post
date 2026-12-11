import { describe, expect, it } from "vitest";
import { ConfigSchema, type Config } from "../config";
import { createRegistry } from "../providers/registry";
import { SqliteStore } from "../store/sqlite";
import type { LlmAdapter } from "../llm/types";
import type {
  Logger,
  Post,
  ProviderModule,
  PublishRequest,
  PublishResult,
  ScanResult,
} from "../types";
import { draftReply, renderTemplate } from "./reply";
import { createEngine } from "./runner";

const noop = (): void => {};
const logger: Logger = { debug: noop, info: noop, warn: noop, error: noop };

function makePost(overrides: Partial<Post> = {}): Post {
  return {
    provider: "fake-src",
    sourceId: "p1",
    url: "https://example.com/p1",
    author: { id: "u1", handle: "alice" },
    text: "Acme shipped something",
    createdAt: "2024-01-01T00:00:00.000Z",
    raw: {},
    ...overrides,
  };
}

function fakeSource(result: ScanResult | (() => Promise<ScanResult>)): ProviderModule {
  return {
    id: "fake-src",
    kind: "source",
    capabilities: ["scan"],
    optionsSchema: { parse: (input) => input },
    create: () => ({
      scan: async () => (typeof result === "function" ? result() : result),
    }),
  };
}

function fakeTarget(published: PublishRequest[], result?: PublishResult): ProviderModule {
  return {
    id: "fake-dst",
    kind: "target",
    capabilities: ["post", "reply"],
    optionsSchema: { parse: (input) => input },
    create: () => ({
      publish: async (req) => {
        published.push(req);
        return result ?? { ok: true, url: "https://target.example/1", id: "t1" };
      },
    }),
  };
}

function makeConfig(overrides: Record<string, unknown> = {}): Config {
  return ConfigSchema.parse({
    version: 1,
    sources: { feed: { provider: "fake-src", options: {} } },
    targets: { out: { provider: "fake-dst", options: {} } },
    triggers: [
      {
        name: "brand",
        sources: ["feed"],
        every: "5m",
        match: { any: [{ keywords: ["acme"] }] },
        action: { target: "out", mode: "reply", llm: { template: "Re: {{text}}" } },
      },
    ],
    ...overrides,
  });
}

function setup(options: {
  posts: Post[];
  config?: Config;
  targetResult?: PublishResult;
  now?: () => Date;
}) {
  const published: PublishRequest[] = [];
  const registry = createRegistry([fakeSource({ posts: options.posts, hasMore: false }), fakeTarget(published, options.targetResult)]);
  const store = new SqliteStore();
  const config = options.config ?? makeConfig();
  const llm: LlmAdapter = { id: "stub", complete: async () => ({ text: "llm reply" }) };
  const engine = createEngine({
    config,
    registry,
    store,
    logger,
    llm,
    ...(options.now !== undefined ? { now: options.now } : {}),
  });
  return { engine, store, published, config };
}

describe("createEngine / runTrigger (approval)", () => {
  it("queues a pending action for each match and dedupes on the next run", async () => {
    const { engine, store } = setup({ posts: [makePost(), makePost({ sourceId: "p2", text: "nothing here" })] });

    const first = await engine.runTrigger("brand");
    expect(first).toMatchObject({ scanned: 2, matched: 1, actions: 1, dryRun: false });

    const pending = await store.listPending();
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({
      triggerId: "brand",
      provider: "fake-src",
      sourceId: "p1",
      targetId: "out",
      mode: "reply",
      status: "pending",
      replyText: expect.stringContaining("Re: Acme"),
    });

    const second = await engine.runTrigger("brand");
    expect(second).toMatchObject({ scanned: 2, matched: 0, actions: 0 });
  });

  it("records a rate event and author cooldown when policy asks for it", async () => {
    const config = makeConfig({
      defaults: { policy: { mode: "approval", cooldownPerAuthor: "7d" } },
    });
    const now = () => new Date("2024-05-01T00:00:00.000Z");
    const { engine, store } = setup({ posts: [makePost()], config, now });

    await engine.runTrigger("brand");
    expect(await store.countRateEvents("brand", "2024-04-01T00:00:00.000Z")).toBe(1);
    expect(await store.getAuthorCooldown("brand", "fake-src", "u1")).toBe("2024-05-01T00:00:00.000Z");
  });

  it("does not touch the store in dry-run mode", async () => {
    const { engine, store } = setup({ posts: [makePost()] });
    const summary = await engine.runTrigger("brand", { dryRun: true });
    expect(summary).toMatchObject({ matched: 1, actions: 1, dryRun: true });
    expect(await store.listPending()).toHaveLength(0);
    expect(await store.hasSeen("brand", "fake-src", "p1")).toBe(false);
  });
});

describe("createEngine / runTrigger (auto)", () => {
  it("posts immediately through the target", async () => {
    const config = makeConfig({
      triggers: [
        {
          name: "brand",
          sources: ["feed"],
          every: "5m",
          match: { any: [{ keywords: ["acme"] }] },
          action: {
            target: "out",
            mode: "reply",
            policy: { mode: "auto" },
            llm: { template: "Re: {{text}}" },
          },
        },
      ],
    });
    const { engine, store, published } = setup({ posts: [makePost()], config });

    const summary = await engine.runTrigger("brand");
    expect(summary.actions).toBe(1);
    expect(published).toHaveLength(1);
    expect(published[0]).toMatchObject({
      mode: "reply",
      text: "Re: Acme shipped something",
      inReplyTo: { provider: "fake-src", sourceId: "p1", url: "https://example.com/p1" },
    });

    const record = await store.findAction("brand", "fake-src", "p1");
    expect(record?.status).toBe("posted");
    expect(record?.postedAt).not.toBeNull();
    expect(await store.listPending()).toHaveLength(0);
  });

  it("marks the action failed when the target errors", async () => {
    const config = makeConfig({
      triggers: [
        {
          name: "brand",
          sources: ["feed"],
          every: "5m",
          match: { any: [{ keywords: ["acme"] }] },
          action: { target: "out", mode: "reply", policy: { mode: "auto" }, llm: { template: "hi" } },
        },
      ],
    });
    const { engine, store, published } = setup({
      posts: [makePost()],
      config,
      targetResult: { ok: false, error: "boom" },
    });
    await engine.runTrigger("brand");
    expect(published).toHaveLength(1);
    const record = await store.findAction("brand", "fake-src", "p1");
    expect(record?.status).toBe("failed");
    expect(record?.error).toBe("boom");
  });
});

describe("createEngine / policy block", () => {
  it("records a blocked action and never queues it", async () => {
    const config = makeConfig({
      triggers: [
        {
          name: "brand",
          sources: ["feed"],
          every: "5m",
          match: { any: [{ keywords: ["acme"] }] },
          action: {
            target: "out",
            mode: "reply",
            policy: { mode: "auto", blockIf: ["acme"] },
            llm: { template: "hi" },
          },
        },
      ],
    });
    const { engine, store } = setup({ posts: [makePost()], config });
    const summary = await engine.runTrigger("brand");
    expect(summary.actions).toBe(0);
    expect(await store.listPending()).toHaveLength(0);
  });
});

describe("createEngine / approve and reject", () => {
  it("approves a pending action by posting it", async () => {
    const { engine, store, published } = setup({ posts: [makePost()] });
    await engine.runTrigger("brand");
    const pending = await store.listPending();
    expect(pending).toHaveLength(1);

    const approved = await engine.approve(pending[0]!.id);
    expect(approved.status).toBe("posted");
    expect(approved.postedAt).not.toBeNull();
    expect(published).toHaveLength(1);
    expect(await store.listPending()).toHaveLength(0);
  });

  it("rejects a pending action", async () => {
    const { engine, store } = setup({ posts: [makePost()] });
    await engine.runTrigger("brand");
    const pending = await store.listPending();
    const rejected = await engine.reject(pending[0]!.id, "not relevant");
    expect(rejected.status).toBe("rejected");
    expect(rejected.error).toBe("not relevant");
    expect(await store.listPending()).toHaveLength(0);
  });
});

describe("createEngine / errors and guards", () => {
  it("collects source errors instead of failing the run", async () => {
    const registry = createRegistry([
      {
        id: "fake-src",
        kind: "source",
        capabilities: ["scan"],
        optionsSchema: { parse: (input) => input },
        create: () => ({
          scan: async () => {
            throw new Error("upstream down");
          },
        }),
      },
      fakeTarget([]),
    ]);
    const store = new SqliteStore();
    const engine = createEngine({ config: makeConfig(), registry, store, logger });
    const summary = await engine.runTrigger("brand");
    expect(summary.errors).toHaveLength(1);
    expect(summary.errors[0]).toMatch(/upstream down/);
  });

  it("throws for unknown triggers and non-pending approvals", async () => {
    const { engine } = setup({ posts: [] });
    await expect(engine.runTrigger("missing")).rejects.toThrow(/Unknown trigger/);
    await expect(engine.reject("nope")).rejects.toThrow(/Unknown action/);
  });
});

describe("draftReply", () => {
  it("renders a static template and respects maxChars", async () => {
    const config = makeConfig();
    const action = config.triggers[0]!.action;
    const llm: LlmAdapter = { id: "stub", complete: async () => ({ text: "unused" }) };

    const rendered = await draftReply({ action, post: makePost(), llm });
    expect(rendered).toBe("Re: Acme shipped something");

    const capped = await draftReply({
      action: { ...action, llm: { template: "{{text}}", maxChars: 4 } },
      post: makePost(),
      llm,
    });
    expect(capped).toBe("Acme");
  });

  it("calls the model when no template is set", async () => {
    const config = makeConfig();
    const action = config.triggers[0]!.action;
    const llm: LlmAdapter = { id: "stub", complete: async () => ({ text: "  model reply  " }) };
    expect(await draftReply({ action, post: makePost(), llm: llm })).toBe("Re: Acme shipped something");
    expect(await draftReply({ action: { ...action, llm: undefined }, post: makePost(), llm })).toBe(
      "model reply",
    );
  });

  it("substitutes the known placeholders", () => {
    expect(renderTemplate("{{author}} @ {{url}}", makePost())).toBe(
      "alice @ https://example.com/p1",
    );
  });
});
