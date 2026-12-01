import { describe, expect, it } from "vitest";
import { MissingEnvVarError } from "./interpolate";
import { ConfigError, detectFormat, loadConfigFromString } from "./loader";

const VALID_YAML = `
version: 1
sources:
  rss-blogs:
    provider: rss
    options:
      feeds: ["https://news.ycombinator.com/rss"]
targets:
  my-bluesky:
    provider: bluesky
    auth:
      handle: "\${BSKY_HANDLE}"
      password: "\${BSKY_PASSWORD}"
triggers:
  - name: brand-mentions
    sources: [rss-blogs]
    every: 5m
    action:
      target: my-bluesky
      llm:
        persona: "Friendly Acme founder."
`;

const ENV = { BSKY_HANDLE: "acme.bsky.social", BSKY_PASSWORD: "app-password" };

describe("detectFormat", () => {
  it("maps extensions to formats", () => {
    expect(detectFormat("triggers.yaml")).toBe("yaml");
    expect(detectFormat("triggers.yml")).toBe("yaml");
    expect(detectFormat("triggers.json")).toBe("json");
    expect(detectFormat("TRIGGERS.JSON")).toBe("json");
  });
});

describe("loadConfigFromString", () => {
  it("parses YAML, interpolates env refs and applies defaults", () => {
    const config = loadConfigFromString(VALID_YAML, "yaml", { env: ENV });

    expect(config.version).toBe(1);
    expect(config.targets["my-bluesky"]?.auth.password).toBe("app-password");
    expect(config.targets["my-bluesky"]?.enabled).toBe(true);
    expect(config.sources["rss-blogs"]?.options).toEqual({
      feeds: ["https://news.ycombinator.com/rss"],
    });

    const trigger = config.triggers[0];
    expect(trigger?.name).toBe("brand-mentions");
    expect(trigger?.enabled).toBe(true);
    expect(trigger?.match).toEqual({});
    expect(trigger?.action.mode).toBe("reply");
    expect(trigger?.action.replyTo).toBe("original");
    expect(config.defaults.policy.mode).toBe("approval");
    expect(config.defaults.storage.driver).toBe("sqlite");
  });

  it("parses the JSON format", () => {
    const json = JSON.stringify({
      version: 1,
      triggers: [{ name: "t", sources: ["s"], schedule: "* * * * *", action: { target: "x" } }],
    });
    const config = loadConfigFromString(json, "json", { env: {} });
    expect(config.triggers[0]?.schedule).toBe("* * * * *");
    expect(config.triggers[0]?.action.replyTo).toBe("original");
  });

  it("throws ConfigError listing every schema issue", () => {
    try {
      loadConfigFromString("version: 2\n", "yaml", { env: {} });
      throw new Error("expected ConfigError");
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      const issues = (error as ConfigError).issues ?? [];
      expect(issues.length).toBeGreaterThan(0);
      expect(issues.join("\n")).toContain("version");
    }
  });

  it("flags a trigger with neither schedule nor every", () => {
    const yaml = `
version: 1
triggers:
  - name: bad
    sources: [s]
    action:
      target: x
`;
    expect(() => loadConfigFromString(yaml, "yaml", { env: {} })).toThrow(ConfigError);
  });

  it("propagates MissingEnvVarError for unset variables", () => {
    expect(() => loadConfigFromString(VALID_YAML, "yaml", { env: {} })).toThrow(MissingEnvVarError);
  });
});
