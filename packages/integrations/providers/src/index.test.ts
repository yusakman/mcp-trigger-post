import { describe, expect, it } from "vitest";
import { createRegistry, loadProviderModules } from "@mcp-trigger-post/core";
import { builtinProviderMap, builtinProviders } from "./index";

const IDS = ["rss", "apify", "firecrawl", "bundlesocial", "bluesky", "reddit"];

describe("built-in providers", () => {
  it("exposes the official integrations", () => {
    expect(builtinProviders.map((provider) => provider.id)).toEqual(IDS);
    expect(Object.keys(builtinProviderMap)).toEqual(IDS);
  });

  it("registers without conflicts", () => {
    const registry = createRegistry(builtinProviders);
    expect(registry.list().map((provider) => provider.id)).toEqual(IDS);
    expect(registry.get("rss").kind).toBe("source");
    expect(registry.get("apify").kind).toBe("source");
    expect(registry.get("firecrawl").kind).toBe("source");
    expect(registry.get("bundlesocial").kind).toBe("target");
    expect(registry.get("bluesky").kind).toBe("both");
    expect(registry.get("reddit").kind).toBe("both");
  });

  it("resolves through the loader without an npm lookup", async () => {
    const modules = await loadProviderModules(IDS, { builtins: builtinProviderMap });
    expect(modules.map((module) => module.id)).toEqual(IDS);
  });
});
