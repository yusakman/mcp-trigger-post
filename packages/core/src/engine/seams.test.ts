import { describe, expect, it } from "vitest";
import { ConfigSchema, TriggerSchema } from "../config/schema";
import { createRegistry } from "../providers/registry";
import { SqliteStore } from "../store/sqlite";
import type { Logger, Post, ProviderConfig, ProviderModule, ScanResult } from "../types";
import { createEngine } from "./runner";

const noop = (): void => {};
const logger: Logger = { debug: noop, info: noop, warn: noop, error: noop };

function baseConfig() {
  return ConfigSchema.parse({
    version: 1,
    sources: { feed: { provider: "fake-src", auth: { token: "plain" }, options: {} } },
    targets: { out: { provider: "fake-dst", options: {} } },
    triggers: [],
  });
}

function capturingSource(captured: ProviderConfig[]): ProviderModule {
  return {
    id: "fake-src",
    kind: "source",
    capabilities: ["scan"],
    optionsSchema: { parse: (input) => input },
    create(cfg): { scan(): Promise<ScanResult> } {
      captured.push(cfg);
      return { scan: async (): Promise<ScanResult> => ({ posts: [] as Post[], hasMore: false }) };
    },
  };
}

describe("engine config-source + credential seams", () => {
  it("uses an injected persistence instead of a config file", async () => {
    const writes: string[] = [];
    const engine = createEngine({
      config: baseConfig(),
      registry: createRegistry([capturingSource([])]),
      store: new SqliteStore(),
      logger,
      persist: {
        upsert: (trigger) => {
          writes.push(`upsert:${trigger.name}`);
        },
        remove: (name) => {
          writes.push(`remove:${name}`);
          return true;
        },
      },
    });

    await engine.upsertTrigger({
      name: "releases",
      enabled: true,
      sources: ["feed"],
      every: "1h",
      match: {},
      action: { target: "out", mode: "post", replyTo: "none" },
    });
    expect(writes).toEqual(["upsert:releases"]);
    expect(engine.listTriggers()).toContain("releases");

    expect(await engine.deleteTrigger("releases")).toBe(true);
    expect(writes).toEqual(["upsert:releases", "remove:releases"]);
    expect(engine.listTriggers()).not.toContain("releases");

    await engine.close();
  });

  it("still requires persistence to persist triggers", async () => {
    const engine = createEngine({
      config: baseConfig(),
      registry: createRegistry([capturingSource([])]),
      store: new SqliteStore(),
      logger,
    });
    await expect(
      engine.upsertTrigger({
        name: "releases",
        enabled: true,
        sources: ["feed"],
        every: "1h",
        match: {},
        action: { target: "out", mode: "post", replyTo: "none" },
      }),
    ).rejects.toThrow(/config path or persistence/);
    await engine.close();
  });

  it("resolves endpoint auth through the injected resolver", async () => {
    const captured: ProviderConfig[] = [];
    const engine = createEngine({
      config: baseConfig(),
      registry: createRegistry([capturingSource(captured)]),
      store: new SqliteStore(),
      logger,
      resolveAuth: (endpoint) => ({ token: `decrypted:${endpoint.provider}` }),
    });

    await engine.testSource("feed");
    expect(captured[0]?.auth).toEqual({ token: "decrypted:fake-src" });
    await engine.close();
  });

  it("falls back to the endpoint's own auth without a resolver", async () => {
    const captured: ProviderConfig[] = [];
    const engine = createEngine({
      config: baseConfig(),
      registry: createRegistry([capturingSource(captured)]),
      store: new SqliteStore(),
      logger,
    });

    await engine.testSource("feed");
    expect(captured[0]?.auth).toEqual({ token: "plain" });
    await engine.close();
  });
});

describe("repost publish mode", () => {
  it("is accepted by the trigger schema", () => {
    const trigger = TriggerSchema.parse({
      name: "share",
      sources: ["feed"],
      every: "30m",
      action: { target: "out", mode: "repost" },
    });
    expect(trigger.action.mode).toBe("repost");
  });
});
