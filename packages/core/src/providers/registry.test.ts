import { describe, expect, it } from "vitest";
import type { ProviderModule } from "../types";
import { createRegistry, ProviderRegistry } from "./registry";

function fakeProvider(id: string): ProviderModule {
  return {
    id,
    kind: "source",
    capabilities: ["scan"],
    optionsSchema: { parse: (input) => input },
    create: () => ({ scan: async () => ({ posts: [], hasMore: false }) }),
  };
}

describe("ProviderRegistry", () => {
  it("registers, retrieves and lists providers", () => {
    const registry = new ProviderRegistry().register(fakeProvider("reddit")).register(
      fakeProvider("bluesky"),
    );

    expect(registry.has("reddit")).toBe(true);
    expect(registry.has("nope")).toBe(false);
    expect(registry.get("reddit").id).toBe("reddit");
    expect(registry.ids()).toEqual(["reddit", "bluesky"]);
    expect(registry.list()).toEqual([
      { id: "reddit", kind: "source", capabilities: ["scan"] },
      { id: "bluesky", kind: "source", capabilities: ["scan"] },
    ]);
  });

  it("rejects duplicate ids", () => {
    const registry = new ProviderRegistry().register(fakeProvider("reddit"));
    expect(() => registry.register(fakeProvider("reddit"))).toThrow(/already registered/);
  });

  it("throws a helpful error for unknown providers", () => {
    const registry = createRegistry([fakeProvider("reddit")]);
    expect(() => registry.get("missing")).toThrow(/Unknown provider "missing".*reddit/);
  });

  it("createRegistry builds from a module list", () => {
    expect(createRegistry([fakeProvider("a"), fakeProvider("b")]).ids()).toEqual(["a", "b"]);
    expect(createRegistry().ids()).toEqual([]);
  });
});
