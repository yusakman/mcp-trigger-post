import { readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { loadConfig } from "@mcp-trigger-post/core";

/**
 * Keeps every example honest: each `examples/<name>/triggers.yaml` must parse, interpolate
 * `${VAR}` and validate against the v1 config schema. Stub credentials stand in for the
 * environment so strict interpolation has something to resolve — this asserts the *shape*
 * of the examples, not that they can reach any network.
 */
const EXAMPLES_DIR = fileURLToPath(new URL(".", import.meta.url));

const STUB_ENV: Record<string, string> = {
  OPENAI_API_KEY: "sk-test",
  ANTHROPIC_API_KEY: "sk-ant-test",
  FIRECRAWL_API_KEY: "fc-test",
  BUNDLESOCIAL_API_KEY: "bs-test",
  BUNDLESOCIAL_TEAM_ID: "team-test",
  REDDIT_CLIENT_ID: "reddit-id",
  REDDIT_CLIENT_SECRET: "reddit-secret",
  REDDIT_USERNAME: "reddit-user",
  REDDIT_PASSWORD: "reddit-pass",
  BSKY_HANDLE: "me.test",
  BSKY_APP_PASSWORD: "app-password",
};

function exampleConfigs(): string[] {
  return readdirSync(EXAMPLES_DIR)
    .filter((entry) => statSync(join(EXAMPLES_DIR, entry)).isDirectory())
    .map((entry) => join(EXAMPLES_DIR, entry, "triggers.yaml"))
    .filter((file) => {
      try {
        return statSync(file).isFile();
      } catch {
        return false;
      }
    });
}

describe("examples", () => {
  const configs = exampleConfigs();

  it("ships at least one example", () => {
    expect(configs.length).toBeGreaterThan(0);
  });

  for (const file of configs) {
    it(`loads ${relative(EXAMPLES_DIR, file)}`, () => {
      const config = loadConfig(file, { env: STUB_ENV });
      expect(config.version).toBe(1);
      expect(config.triggers.length).toBeGreaterThan(0);
    });
  }
});
