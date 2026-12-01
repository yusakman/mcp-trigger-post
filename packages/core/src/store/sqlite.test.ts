import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createStore } from "./sqlite";
import type { Store } from "./types";

describe("SqliteStore", () => {
  let store: Store;

  beforeEach(() => {
    store = createStore({ path: ":memory:" });
  });

  afterEach(() => {
    store.close();
  });

  describe("dedup", () => {
    it("tracks seen posts per trigger", () => {
      expect(store.hasSeen("t1", "reddit", "p1")).toBe(false);
      expect(store.markSeen("t1", "reddit", "p1")).toBe(true);
      expect(store.hasSeen("t1", "reddit", "p1")).toBe(true);

      // Re-seeing the same post is a no-op, and dedup is per-trigger.
      expect(store.markSeen("t1", "reddit", "p1")).toBe(false);
      expect(store.hasSeen("t2", "reddit", "p1")).toBe(false);
    });
  });

  describe("cursors", () => {
    it("round-trips and upserts scan cursors", () => {
      expect(store.getCursor("reddit", "reddit-main")).toBeUndefined();
      store.setCursor("reddit", "reddit-main", "c1");
      expect(store.getCursor("reddit", "reddit-main")).toBe("c1");
      store.setCursor("reddit", "reddit-main", "c2");
      expect(store.getCursor("reddit", "reddit-main")).toBe("c2");
    });
  });

  describe("actions", () => {
    it("is idempotent per (trigger, provider, sourceId)", () => {
      const first = store.createAction({
        triggerId: "t1",
        provider: "reddit",
        sourceId: "p1",
        targetId: "bsky",
        mode: "reply",
        replyText: "hello",
      });
      const second = store.createAction({
        triggerId: "t1",
        provider: "reddit",
        sourceId: "p1",
        targetId: "bsky",
        mode: "reply",
        replyText: "different text, same key",
      });

      expect(second).toBe(first);
    });

    it("lists pending actions and applies updates", () => {
      const id = store.createAction({
        triggerId: "t1",
        provider: "reddit",
        sourceId: "p1",
        targetId: "bsky",
        mode: "reply",
        replyText: "draft",
      });

      expect(store.getAction(id)).toMatchObject({ status: "pending", replyText: "draft" });
      expect(store.listPending()).toHaveLength(1);

      store.updateAction(id, {
        status: "posted",
        postedAt: "2026-01-01T00:00:00.000Z",
        result: { ok: true, url: "https://bsky.app/x" },
      });

      const updated = store.getAction(id);
      expect(updated?.status).toBe("posted");
      expect(updated?.postedAt).toBe("2026-01-01T00:00:00.000Z");
      expect(updated?.result).toEqual({ ok: true, url: "https://bsky.app/x" });
      expect(store.listPending()).toHaveLength(0);
    });

    it("persists action context as JSON", () => {
      const id = store.createAction({
        triggerId: "t1",
        provider: "reddit",
        sourceId: "p2",
        targetId: "bsky",
        mode: "reply",
        context: { threadId: "abc", url: "https://reddit.com/x" },
      });
      expect(store.getAction(id)?.context).toEqual({
        threadId: "abc",
        url: "https://reddit.com/x",
      });
    });
  });

  describe("policy bookkeeping", () => {
    it("counts rate events within a window", () => {
      store.recordRateEvent("t1", "2026-01-01T00:00:00.000Z");
      store.recordRateEvent("t1", "2026-01-01T00:30:00.000Z");
      store.recordRateEvent("t2", "2026-01-01T00:30:00.000Z");

      expect(store.countRateEvents("t1", "2026-01-01T00:00:00.000Z")).toBe(2);
      expect(store.countRateEvents("t1", "2026-01-01T00:15:00.000Z")).toBe(1);
      expect(store.countRateEvents("t2", "2026-01-01T00:00:00.000Z")).toBe(1);
    });

    it("tracks and upserts per-author cooldowns", () => {
      expect(store.getAuthorCooldown("t1", "reddit", "u1")).toBeUndefined();
      store.setAuthorCooldown("t1", "reddit", "u1", "2026-01-01T00:00:00.000Z");
      expect(store.getAuthorCooldown("t1", "reddit", "u1")).toBe("2026-01-01T00:00:00.000Z");
      store.setAuthorCooldown("t1", "reddit", "u1", "2026-02-01T00:00:00.000Z");
      expect(store.getAuthorCooldown("t1", "reddit", "u1")).toBe("2026-02-01T00:00:00.000Z");
    });
  });
});
