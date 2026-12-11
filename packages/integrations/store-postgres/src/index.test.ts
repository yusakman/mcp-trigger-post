import { describe, expect, it } from "vitest";
import { createStore } from "@mcp-trigger-post/core";
import { PostgresStore } from "./index";
import type { PostgresClient, QueryResult } from "./client";
import { migrationStatements, tableNames } from "./schema";

/** Records every statement and replays canned responses, so tests assert on the SQL shape. */
class StubClient implements PostgresClient {
  readonly calls: { text: string; params: unknown[] }[] = [];
  readonly responses: QueryResult[] = [];
  ended = false;

  async query<R = Record<string, unknown>>(
    text: string,
    params: unknown[] = [],
  ): Promise<QueryResult<R>> {
    this.calls.push({ text, params });
    const next = this.responses.shift() ?? { rows: [] };
    return next as QueryResult<R>;
  }

  async end(): Promise<void> {
    this.ended = true;
  }

  get last(): { text: string; params: unknown[] } {
    const call = this.calls[this.calls.length - 1];
    if (call === undefined) throw new Error("no query was issued");
    return call;
  }
}

describe("PostgresStore", () => {
  it("is registered as the `postgres` driver", () => {
    const client = new StubClient();
    const store = createStore({ driver: "postgres", client, migrate: false });
    expect(store).toBeInstanceOf(PostgresStore);
  });

  it("scopes every statement to the tenant and prefixes table names", async () => {
    const client = new StubClient();
    const store = new PostgresStore({
      client,
      prefix: "trigger_",
      tenant: { column: "workspace_id", value: "ws-1" },
      migrate: false,
    });

    await store.hasSeen("t1", "reddit", "p1");

    expect(client.last.text).toContain("FROM trigger_posts_seen");
    expect(client.last.text).toContain("workspace_id =");
    expect(client.last.params).toContain("ws-1");
  });

  it("omits the tenant predicate when no tenant is configured", async () => {
    const client = new StubClient();
    const store = new PostgresStore({ client, migrate: false });

    await store.getCursor("reddit", "main");

    expect(client.last.text).not.toContain("workspace_id");
    expect(client.last.text).toContain("FROM cursors");
  });

  it("resolves markSeen from the INSERT ... RETURNING row", async () => {
    const client = new StubClient();
    const store = new PostgresStore({ client, migrate: false });

    client.responses.push({ rows: [{ inserted: 1 }] });
    expect(await store.markSeen("t1", "reddit", "p1")).toBe(true);

    expect(await store.markSeen("t1", "reddit", "p1")).toBe(false);
    expect(client.calls[0]?.text).toContain("ON CONFLICT (trigger_id, provider, source_id)");
  });

  it("reuses an existing action id on conflict", async () => {
    const client = new StubClient();
    const store = new PostgresStore({ client, migrate: false });

    // 1) INSERT ... RETURNING returns nothing (conflict) → 2) findAction returns the existing row.
    client.responses.push({ rows: [] });
    client.responses.push({
      rows: [
        {
          id: "existing",
          trigger_id: "t1",
          provider: "reddit",
          source_id: "p1",
          target_id: "bsky",
          mode: "reply",
          status: "pending",
          reply_text: "hi",
          context_json: null,
          created_at: "2026-01-01T00:00:00.000Z",
          decided_at: null,
          posted_at: null,
          result_json: null,
          error: null,
        },
      ],
    });

    const id = await store.createAction({
      triggerId: "t1",
      provider: "reddit",
      sourceId: "p1",
      targetId: "bsky",
      mode: "reply",
      replyText: "hi",
    });

    expect(id).toBe("existing");
    expect(client.calls[0]?.text).toContain("DO NOTHING RETURNING id");
  });

  it("only writes the fields present in an update", async () => {
    const client = new StubClient();
    const store = new PostgresStore({ client, migrate: false });

    await store.updateAction("a1", { status: "posted", error: "boom" });

    expect(client.last.text).toContain("SET status = $1, error = $2");
    expect(client.last.text).toContain("WHERE id = $3");
    expect(client.last.params).toEqual(["posted", "boom", "a1"]);
  });

  it("migrates with the tenant column folded into the keys", async () => {
    const client = new StubClient();
    const store = new PostgresStore({
      client,
      prefix: "trigger_",
      tenant: { column: "workspace_id", value: "ws-1" },
    });

    await store.migrate();
    const ddl = client.calls.map((call) => call.text).join("\n");

    expect(client.calls).toHaveLength(6);
    expect(ddl).toContain("CREATE TABLE IF NOT EXISTS trigger_posts_seen");
    expect(ddl).toContain("workspace_id TEXT NOT NULL");
    expect(ddl).toContain("PRIMARY KEY (workspace_id, trigger_id, provider, source_id)");
    expect(ddl).toContain("UNIQUE (workspace_id, trigger_id, provider, source_id)");
  });

  it("only closes the underlying client when asked to", async () => {
    const owned = new StubClient();
    await new PostgresStore({ client: owned, migrate: false, closeClient: true }).close();
    expect(owned.ended).toBe(true);

    const borrowed = new StubClient();
    await new PostgresStore({ client: borrowed, migrate: false }).close();
    expect(borrowed.ended).toBe(false);
  });

  it("rejects construction without a query-capable client", () => {
    expect(() => new PostgresStore({ client: {} as PostgresClient })).toThrow(/requires a `client`/);
  });
});

describe("tableNames", () => {
  it("prefixes every table", () => {
    expect(tableNames("trigger_")).toEqual({
      postsSeen: "trigger_posts_seen",
      cursors: "trigger_cursors",
      actions: "trigger_actions",
      rateEvents: "trigger_rate_events",
      authorCooldowns: "trigger_author_cooldowns",
    });
  });

  it("emits tenant-free DDL when no tenant is given", () => {
    const ddl = migrationStatements(tableNames()).join("\n");
    expect(ddl).not.toContain("workspace_id");
    expect(ddl).toContain("PRIMARY KEY (trigger_id, provider, source_id)");
  });
});
