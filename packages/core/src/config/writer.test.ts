import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { TriggerSchema } from "./schema";
import { deleteTriggerInFile, upsertTriggerInFile } from "./writer";

const BASE = `# managed by mcp-trigger-post
version: 1

sources:
  feed: { provider: rss, options: { feeds: ["https://example.com/rss"] } }

targets:
  out: { provider: bundlesocial, auth: { token: "\${TOKEN}" } }

# the triggers we care about
triggers:
  # first
  - name: mentions
    every: 5m
    sources: [feed]
    match: { any: [{ keywords: [acme] }] }
    action: { target: out, mode: reply, llm: { template: "hi" } }
`;

function tempConfig(contents = BASE, ext = "yaml"): string {
  const dir = mkdtempSync(join(tmpdir(), "mtp-"));
  const path = join(dir, `triggers.${ext}`);
  writeFileSync(path, contents, "utf8");
  return path;
}

function read(path: string): string {
  return readFileSync(path, "utf8");
}

describe("upsertTriggerInFile", () => {
  it("appends a new trigger and preserves comments and other sections", () => {
    const path = tempConfig();
    const trigger = TriggerSchema.parse({
      name: "releases",
      every: "1h",
      sources: ["feed"],
      action: { target: "out", mode: "post" },
    });

    upsertTriggerInFile(path, trigger);
    const text = read(path);

    expect(text).toContain("# managed by mcp-trigger-post");
    expect(text).toContain("# the triggers we care about");
    expect(text).toContain("# first");
    expect(text).toContain("name: releases");
    expect(text).toContain("mode: post");
    expect(text.match(/name: mentions/g)).toHaveLength(1);
  });

  it("replaces an existing trigger in place (no duplicate)", () => {
    const path = tempConfig();
    const updated = TriggerSchema.parse({
      name: "mentions",
      every: "10m",
      sources: ["feed"],
      action: { target: "out", mode: "quote", llm: { template: "updated" } },
    });

    upsertTriggerInFile(path, updated);
    const text = read(path);

    expect(text.match(/name: mentions/g)).toHaveLength(1);
    expect(text).toContain("every: 10m");
    expect(text).toContain("mode: quote");
    expect(text).not.toContain("every: 5m");
  });

  it("writes JSON configs too", () => {
    const path = tempConfig(
      JSON.stringify({ version: 1, sources: {}, targets: {}, triggers: [] }),
      "json",
    );
    upsertTriggerInFile(path, TriggerSchema.parse({
      name: "a",
      schedule: "*/5 * * * *",
      sources: ["feed"],
      action: { target: "out" },
    }));
    const parsed = JSON.parse(read(path)) as { triggers: Array<{ name: string }> };
    expect(parsed.triggers).toHaveLength(1);
    expect(parsed.triggers[0]?.name).toBe("a");
  });
});

describe("deleteTriggerInFile", () => {
  it("removes only the matching trigger", () => {
    const path = tempConfig();
    upsertTriggerInFile(path, TriggerSchema.parse({
      name: "releases",
      every: "1h",
      sources: ["feed"],
      action: { target: "out" },
    }));

    expect(deleteTriggerInFile(path, "releases")).toBe(true);
    const text = read(path);
    expect(text).not.toContain("name: releases");
    expect(text).toContain("name: mentions");
    expect(text).toContain("# managed by mcp-trigger-post");
  });

  it("returns false when the trigger is absent", () => {
    const path = tempConfig();
    expect(deleteTriggerInFile(path, "nope")).toBe(false);
  });
});
