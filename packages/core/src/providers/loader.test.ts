import { describe, expect, it, vi } from "vitest";
import type { ProviderModule } from "../types";
import { isProviderModule, loadProviderModules } from "./loader";

function fakeProvider(id: string): ProviderModule {
  return {
    id,
    kind: "source",
    capabilities: ["scan"],
    optionsSchema: { parse: (input) => input },
    create: () => ({ scan: async () => ({ posts: [], hasMore: false }) }),
  };
}

describe("isProviderModule", () => {
  it("accepts valid modules and rejects everything else", () => {
    expect(isProviderModule(fakeProvider("x"))).toBe(true);
    expect(isProviderModule({ id: "x" })).toBe(false);
    expect(isProviderModule({ id: "x", kind: "bad" })).toBe(false);
    expect(isProviderModule(null)).toBe(false);
    expect(isProviderModule("reddit")).toBe(false);
  });
});

describe("loadProviderModules", () => {
  it("prefers builtins and never calls the importer for them", async () => {
    const importer = vi.fn();
    const modules = await loadProviderModules(["reddit"], {
      builtins: { reddit: fakeProvider("reddit") },
      importer,
    });

    expect(modules.map((m) => m.id)).toEqual(["reddit"]);
    expect(importer).not.toHaveBeenCalled();
  });

  it("resolves npm-style modules via the importer (default export)", async () => {
    const importer = vi.fn(async () => ({ default: fakeProvider("mastodon") }));
    const modules = await loadProviderModules(["mastodon"], { importer });

    expect(modules.map((m) => m.id)).toEqual(["mastodon"]);
    expect(importer).toHaveBeenCalledWith("mastodon");
  });

  it("accepts a module exported directly", async () => {
    const importer = async () => fakeProvider("threads");
    const modules = await loadProviderModules(["threads"], { importer });
    expect(modules[0]?.id).toBe("threads");
  });

  it("throws when a module has no valid export", async () => {
    const importer = async () => ({ nope: true });
    await expect(loadProviderModules(["broken"], { importer })).rejects.toThrow(
      /does not export a valid ProviderModule/,
    );
  });
});
