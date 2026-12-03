import { describe, expect, it } from "vitest";
import { createRegistry, loadProviderModules } from "@mcp-trigger-post/core";
import { builtinProviderMap, builtinProviders } from "./index";

describe("built-in providers", () => {
  it("exposes apify and bundlesocial", () => {
    expect(builtinProviders.map((provider) => provider.id)).toEqual(["apify", "bundlesocial"]);
    expect(Object.keys(builtinProviderMap)).toEqual(["apify", "bundlesocial"]);
  });

  it("registers without conflicts", () => {
    const registry = createRegistry(builtinProviders);
    expect(registry.list().map((provider) => provider.id)).toEqual(["apify", "bundlesocial"]);
    expect(registry.get("apify").kind).toBe("source");
    expect(registry.get("bundlesocial").kind).toBe("target");
  });

  it("resolves through the loader without an npm lookup", async () => {
    const modules = await loadProviderModules(["apify", "bundlesocial"], {
      builtins: builtinProviderMap,
    });
    expect(modules.map((module) => module.id)).toEqual(["apify", "bundlesocial"]);
  });
});
