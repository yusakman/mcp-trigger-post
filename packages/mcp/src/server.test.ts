import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { CallToolResult, ReadResourceResult } from "@modelcontextprotocol/sdk/types.js";
import { afterEach, describe, expect, it } from "vitest";
import {
  createEngine,
  createRegistry,
  loadConfig,
  SqliteStore,
  type Engine,
  type LlmAdapter,
  type Logger,
  type Post,
  type ProviderModule,
  type PublishRequest,
  type PublishResult,
  type ScanResult,
} from "@mcp-trigger-post/core";
import { createTriggerPostServer } from "./server";

const noop = (): void => {};
const logger: Logger = { debug: noop, info: noop, warn: noop, error: noop };

const CONFIG = `version: 1
sources:
  feed: { provider: fake-src, options: {} }
targets:
  out: { provider: fake-dst, auth: { token: super-secret }, options: {} }
triggers:
  - name: brand
    every: 5m
    sources: [feed]
    match: { any: [{ keywords: [acme] }] }
    action: { target: out, mode: reply, llm: { template: "Re: {{text}}" } }
`;

function makePost(): Post {
  return {
    provider: "fake-src",
    sourceId: "p1",
    url: "https://example.com/p1",
    author: { id: "u1", handle: "alice" },
    text: "Acme shipped something",
    createdAt: "2024-01-01T00:00:00.000Z",
    raw: {},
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
        return { ok: true, id: "t1", url: "https://target.example/1" };
      },
    }),
  };
}

interface Harness {
  client: Client;
  engine: Engine;
  published: PublishRequest[];
  configPath: string;
  close(): Promise<void>;
}

async function setup(): Promise<Harness> {
  const dir = mkdtempSync(join(tmpdir(), "mtp-mcp-"));
  const configPath = join(dir, "triggers.yaml");
  writeFileSync(configPath, CONFIG, "utf8");

  const published: PublishRequest[] = [];
  const registry = createRegistry([fakeSource([makePost()]), fakeTarget(published)]);
  const store = new SqliteStore();
  const config = loadConfig(configPath);
  const llm: LlmAdapter = { id: "stub", complete: async () => ({ text: "model" }) };
  const engine = createEngine({ config, registry, store, logger, llm, configPath });

  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createTriggerPostServer({ engine, logger, configPath });
  await server.connect(serverTransport);

  const client = new Client({ name: "test-client", version: "0.0.0" });
  await client.connect(clientTransport);

  return {
    client,
    engine,
    published,
    configPath,
    async close() {
      await client.close();
      await server.close();
      await engine.close();
    },
  };
}

async function callJson(
  client: Client,
  name: string,
  args: Record<string, unknown> = {},
): Promise<{ value: unknown; isError: boolean }> {
  const result = (await client.callTool({ name, arguments: args })) as CallToolResult;
  const block = result.content[0];
  const text = block !== undefined && block.type === "text" ? block.text : "";
  return { value: result.isError === true ? undefined : JSON.parse(text), isError: result.isError === true };
}

function resourceText(contents: ReadResourceResult["contents"]): string {
  const first = contents[0];
  return first !== undefined && "text" in first ? first.text : "";
}

let harness: Harness | undefined;
afterEach(async () => {
  await harness?.close();
  harness = undefined;
});

describe("MCP surface", () => {
  it("lists tools and providers", async () => {
    harness = await setup();
    const { client } = harness;

    const tools = await client.listTools();
    const names = tools.tools.map((tool) => tool.name);
    expect(names).toEqual(
      expect.arrayContaining([
        "list_triggers",
        "get_trigger",
        "upsert_trigger",
        "delete_trigger",
        "run_trigger_now",
        "test_source",
        "list_pending",
        "draft_reply",
        "approve_reply",
        "edit_and_approve",
        "reject_reply",
        "list_providers",
        "get_status",
      ]),
    );

    const providers = await callJson(client, "list_providers");
    expect(providers.value).toEqual([
      { id: "fake-src", kind: "source", capabilities: ["scan"] },
      { id: "fake-dst", kind: "target", capabilities: ["post", "reply"] },
    ]);
  });

  it("runs a trigger in dry-run then queues, edits and approves a reply", async () => {
    harness = await setup();
    const { client, published } = harness;

    const dry = await callJson(client, "run_trigger_now", { name: "brand", dryRun: true });
    expect(dry.value).toMatchObject({ trigger: "brand", matched: 1, actions: 1, dryRun: true });

    await callJson(client, "run_trigger_now", { name: "brand" });
    const pending = await callJson(client, "list_pending");
    const action = (pending.value as Array<{ id: string; replyText: string }>)[0]!;
    expect(action.replyText).toBe("Re: Acme shipped something");

    const draft = await callJson(client, "draft_reply", { actionId: action.id });
    expect(draft.value).toMatchObject({ actionId: action.id, text: "Re: Acme shipped something" });

    const approved = await callJson(client, "edit_and_approve", {
      actionId: action.id,
      text: "hand-written",
    });
    expect(approved.value).toMatchObject({ status: "posted" });
    expect(published[0]?.text).toBe("hand-written");
  });

  it("rejects a pending reply", async () => {
    harness = await setup();
    const { client } = harness;

    await callJson(client, "run_trigger_now", { name: "brand" });
    const pending = await callJson(client, "list_pending");
    const action = (pending.value as Array<{ id: string }>)[0]!;

    const rejected = await callJson(client, "reject_reply", {
      actionId: action.id,
      reason: "off-topic",
    });
    expect(rejected.value).toMatchObject({ status: "rejected", error: "off-topic" });
  });

  it("upserts and deletes a trigger with persistence", async () => {
    harness = await setup();
    const { client, configPath } = harness;

    const upserted = await callJson(client, "upsert_trigger", {
      trigger: {
        name: "releases",
        every: "1h",
        sources: ["feed"],
        action: { target: "out", mode: "post" },
      },
    });
    expect(upserted.value).toMatchObject({ name: "releases", every: "1h" });
    expect(readFileSync(configPath, "utf8")).toContain("name: releases");

    const fetched = await callJson(client, "get_trigger", { name: "releases" });
    expect(fetched.value).toMatchObject({ name: "releases" });

    const removed = await callJson(client, "delete_trigger", { name: "releases" });
    expect(removed.value).toEqual({ deleted: true });
    expect(readFileSync(configPath, "utf8")).not.toContain("name: releases");
  });

  it("reports an error result for unknown triggers", async () => {
    harness = await setup();
    const result = (await harness.client.callTool({
      name: "get_trigger",
      arguments: { name: "nope" },
    })) as CallToolResult;
    expect(result.isError).toBe(true);
    const block = result.content[0];
    expect(block?.type === "text" ? block.text : "").toMatch(/Unknown trigger/);
  });

  it("reports status and reads resources (redacting secrets)", async () => {
    harness = await setup();
    const { client } = harness;

    const status = await callJson(client, "get_status");
    expect(status.value).toMatchObject({ pending: 0, schedulerRunning: false });

    const config = await client.readResource({ uri: "trigger://config" });
    const configText = resourceText(config.contents);
    expect(configText).not.toContain("super-secret");
    expect(configText).toContain("***");

    const queue = await client.readResource({ uri: "queue://pending" });
    expect(resourceText(queue.contents)).toBe("[]");

    const log = await client.readResource({ uri: "log://actions" });
    expect(resourceText(log.contents)).toBe("[]");
  });
});
