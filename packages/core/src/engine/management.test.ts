import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../config/loader";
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
import { createEngine } from "./runner";

const noop = (): void => {};
const logger: Logger = { debug: noop, info: noop, warn: noop, error: noop };

const CONFIG = `# engine management tests
version: 1
sources:
  feed: { provider: fake-src, options: {} }
targets:
  out: { provider: fake-dst, options: {} }
triggers:
  - name: brand
    every: 5m
    sources: [feed]
    match: { any: [{ keywords: [acme] }] }
    action: { target: out, mode: reply, llm: { template: "Re: {{text}}" } }
`;

function makePost(overrides: Partial<Post> = {}): Post {
  return {
    provider: "fake-src",
    sourceId: "p1",
    url: "https://example.com/p1",
    author: { id: "u1", handle: "alice" },
    text: "Acme shipped something",
    createdAt: "2024-01-01T00:00:00.000Z",
    raw: { big: "payload" },
    ...overrides,
  };
}

function fakeSource(posts: Post[]): ProviderModule {
  return {
    id: "fake-src",
    kind: "source",
    capabilities: ["scan"],
    optionsSchema: { parse: (input) => input },
    create: () => ({ scan: async (): Promise<ScanResult> => ({ posts, hasMore: false }) }),
  };
}

function fakeTarget(published: PublishRequest[]): ProviderModule {
  return {
    id: "fake-dst",
    kind: "target",
    capabilities: ["post", "reply"],
    optionsSchema: { parse: (input) => input },
    create: () => ({
      publish: async (req): Promise<PublishResult> => {
        published.push(req);
        return { ok: true, url: "https://target.example/1", id: "t1" };
      },
    }),
  };
}

function setup(options: { posts?: Post[]; configPath?: boolean } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "mtp-engine-"));
  const configPath = join(dir, "triggers.yaml");
  writeFileSync(configPath, CONFIG, "utf8");

  const published: PublishRequest[] = [];
  const registry = createRegistry([fakeSource(options.posts ?? [makePost()]), fakeTarget(published)]);
  const store = new SqliteStore();
  const config = loadConfig(configPath);
  const llm: LlmAdapter = { id: "stub", complete: async () => ({ text: "model reply" }) };
  const engine = createEngine({
    config,
    registry,
    store,
    logger,
    llm,
    ...(options.configPath === false ? {} : { configPath }),
  });
  return { engine, store, published, configPath };
}

describe("engine trigger management", () => {
  it("gets a trigger by name", () => {
    const { engine } = setup();
    expect(engine.getTrigger("brand")?.action.mode).toBe("reply");
    expect(engine.getTrigger("missing")).toBeUndefined();
  });

  it("upserts a new trigger, persists it and updates the in-memory config", () => {
    const { engine, configPath } = setup();
    const created = engine.upsertTrigger({
      name: "releases",
      enabled: true,
      sources: ["feed"],
      every: "1h",
      match: {},
      action: { target: "out", mode: "post", replyTo: "none" },
    });

    expect(created.name).toBe("releases");
    expect(engine.listTriggers()).toContain("releases");

    const text = readFileSync(configPath, "utf8");
    expect(text).toContain("# engine management tests");
    expect(text).toContain("name: releases");
    expect(text.match(/name: brand/g)).toHaveLength(1);
  });

  it("replaces an existing trigger without duplicating it", () => {
    const { engine } = setup();
    engine.upsertTrigger({
      name: "brand",
      enabled: true,
      sources: ["feed"],
      every: "30m",
      match: {},
      action: { target: "out", mode: "quote", replyTo: "none" },
    });
    expect(engine.listTriggers().filter((name) => name === "brand")).toHaveLength(1);
    expect(engine.getTrigger("brand")?.every).toBe("30m");
  });

  it("rejects triggers that reference unknown sources or targets", () => {
    const { engine } = setup();
    expect(() =>
      engine.upsertTrigger({
        name: "bad",
        enabled: true,
        sources: ["nope"],
        every: "5m",
        match: {},
        action: { target: "out", mode: "reply", replyTo: "original" },
      }),
    ).toThrow(/unknown source/);
    expect(() =>
      engine.upsertTrigger({
        name: "bad",
        enabled: true,
        sources: ["feed"],
        every: "5m",
        match: {},
        action: { target: "nope", mode: "reply", replyTo: "original" },
      }),
    ).toThrow(/unknown target/);
  });

  it("deletes a trigger and reports whether it existed", () => {
    const { engine, configPath } = setup();
    expect(engine.deleteTrigger("brand")).toBe(true);
    expect(engine.deleteTrigger("brand")).toBe(false);
    expect(engine.listTriggers()).not.toContain("brand");
    expect(readFileSync(configPath, "utf8")).not.toContain("name: brand");
  });

  it("refuses to persist when created without a config path", () => {
    const { engine } = setup({ configPath: false });
    expect(() => engine.deleteTrigger("brand")).toThrow(/config path/);
  });
});

describe("engine sources, drafts and status", () => {
  it("testSource scans without deduping or advancing the cursor", async () => {
    const { engine, store } = setup();
    const result = await engine.testSource("feed", { keywords: ["acme"] });
    expect(result.posts).toHaveLength(1);
    expect(store.hasSeen("brand", "fake-src", "p1")).toBe(false);
    expect(store.getCursor("fake-src", "feed")).toBeUndefined();
    await expect(engine.testSource("missing")).rejects.toThrow(/Unknown source/);
  });

  it("returns the stored draft and regenerates on demand", async () => {
    const { engine } = setup();
    await engine.runTrigger("brand");
    const action = engine.listPending()[0]!;

    expect(await engine.draftReply(action.id)).toBe("Re: Acme shipped something");
    expect(await engine.draftReply(action.id, { regenerate: true })).toBe(
      "Re: Acme shipped something",
    );
  });

  it("edits a pending reply, then approves it with the edited text", async () => {
    const { engine, published } = setup();
    await engine.runTrigger("brand");
    const action = engine.listPending()[0]!;

    const edited = engine.editAction(action.id, "hand-written reply");
    expect(edited.replyText).toBe("hand-written reply");

    const approved = await engine.approve(action.id);
    expect(approved.status).toBe("posted");
    expect(published[0]?.text).toBe("hand-written reply");
    expect(() => engine.editAction(action.id, "too late")).toThrow(/only pending/);
  });

  it("reports pending count, rate budget and the last run", async () => {
    const { engine } = setup();
    const before = engine.getStatus();
    expect(before.pending).toBe(0);
    expect(before.rateBudget.brand).toEqual({ usedLastHour: 0, usedLastDay: 0 });

    await engine.runTrigger("brand");

    const after = engine.getStatus();
    expect(after.pending).toBe(1);
    expect(after.rateBudget.brand?.usedLastHour).toBe(1);
    expect(after.triggers[0]?.lastRun?.summary.matched).toBe(1);
    expect(engine.listActions()).toHaveLength(1);
  });
});
