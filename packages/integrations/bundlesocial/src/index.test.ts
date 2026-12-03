import { describe, expect, it, vi } from "vitest";
import type { Logger, ProviderConfig, RuntimeContext } from "@mcp-trigger-post/core";
import { ProviderError } from "@mcp-trigger-post/provider-kit";
import { BundleSocialTarget, bundlesocialProvider } from "./provider";
import { BundleSocialOptionsSchema, type BundleSocialOptions } from "./schema";

const logger: Logger = { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} };

function makeContext(fetchImpl?: typeof fetch): RuntimeContext {
  return {
    env: {},
    logger,
    now: () => new Date("2026-06-01T15:00:00.000Z"),
    ...(fetchImpl !== undefined ? { fetch: fetchImpl } : {}),
  };
}

function makeConfig(options: Partial<BundleSocialOptions> = {}): ProviderConfig<BundleSocialOptions> {
  return {
    id: "my-bundle",
    provider: "bundlesocial",
    auth: { apiKey: "pk_live_123" },
    options: BundleSocialOptionsSchema.parse({
      teamId: "team_123",
      socialAccountTypes: ["LINKEDIN", "BLUESKY"],
      ...options,
    }),
  };
}

function created(id = "post_123"): Response {
  return new Response(JSON.stringify({ id }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

describe("bundlesocialProvider", () => {
  it("declares the target contract", () => {
    expect(bundlesocialProvider.id).toBe("bundlesocial");
    expect(bundlesocialProvider.kind).toBe("target");
    expect(bundlesocialProvider.capabilities).toEqual(["post"]);
  });

  it("requires an API key", () => {
    const cfg = { ...makeConfig(), auth: {} };
    expect(() => new BundleSocialTarget(cfg, makeContext())).toThrow(ProviderError);
  });
});

describe("BundleSocialTarget.publish", () => {
  it("fans out to every selected network with the API key header", async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => created());
    const target = new BundleSocialTarget(
      makeConfig(),
      makeContext(fetchMock as unknown as typeof fetch),
    );

    const result = await target.publish({ mode: "post", text: "We shipped it." });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.bundle.social/api/v1/post");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>)["x-api-key"]).toBe("pk_live_123");

    const body = JSON.parse(init.body as string) as Record<string, unknown>;
    expect(body).toMatchObject({
      teamId: "team_123",
      title: "We shipped it.",
      status: "SCHEDULED",
      postDate: "2026-06-01T15:00:00.000Z",
      socialAccountTypes: ["LINKEDIN", "BLUESKY"],
    });
    expect(body.data).toEqual({
      LINKEDIN: { text: "We shipped it." },
      BLUESKY: { text: "We shipped it." },
    });
    expect(result).toEqual({ ok: true, id: "post_123" });
  });

  it("merges per-network overrides and derives a title when omitted", async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => created("post_9"));
    const target = new BundleSocialTarget(
      makeConfig({ data: { LINKEDIN: { visibility: "PUBLIC" } } }),
      makeContext(fetchMock as unknown as typeof fetch),
    );

    await target.publish({ mode: "post", text: "x".repeat(200) });
    const body = JSON.parse((fetchMock.mock.calls[0]?.[1] as RequestInit).body as string);

    expect(body.data.LINKEDIN).toEqual({ text: "x".repeat(200), visibility: "PUBLIC" });
    expect(body.title).toHaveLength(80);
    expect(body.title.endsWith("...")).toBe(true);
  });

  it("does not call the API on a dry run", async () => {
    const fetchMock = vi.fn(async () => created());
    const target = new BundleSocialTarget(
      makeConfig(),
      makeContext(fetchMock as unknown as typeof fetch),
    );

    const result = await target.publish({ mode: "post", text: "hi", dryRun: true });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result).toEqual({ ok: true, id: "dry-run" });
  });

  it("rejects unsupported modes", async () => {
    const target = new BundleSocialTarget(makeConfig(), makeContext());
    await expect(target.publish({ mode: "reply", text: "hi" })).rejects.toThrow(/supports mode "post" only/);
  });

  it("rejects publishing with no target networks", async () => {
    const target = new BundleSocialTarget(
      makeConfig({ socialAccountTypes: [] }),
      makeContext(),
    );
    await expect(target.publish({ mode: "post", text: "hi" })).rejects.toThrow(/socialAccountTypes/);
  });
});
