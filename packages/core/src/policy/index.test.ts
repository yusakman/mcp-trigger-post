import { describe, expect, it } from "vitest";
import { PolicySchema, type PolicyConfig } from "../config";
import { SqliteStore } from "../store/sqlite";
import { createPolicyEngine } from "./engine";

function policy(partial: unknown): PolicyConfig {
  return PolicySchema.parse(partial);
}

function engine(config: PolicyConfig, store: SqliteStore, now?: () => Date) {
  return createPolicyEngine({ config, store, ...(now !== undefined ? { now } : {}) });
}

const base = { triggerId: "t1", provider: "rss", authorId: "alice" };

describe("createPolicyEngine", () => {
  it("returns the configured mode when nothing blocks", async () => {
    const store = new SqliteStore();
    expect((await engine(policy({ mode: "auto" }), store).evaluate(base)).decision).toBe("auto");
    expect((await engine(policy({ mode: "approval" }), store).evaluate(base)).decision).toBe(
      "approval",
    );
  });

  it("blocks while an author cooldown is active, then allows it to expire", async () => {
    const store = new SqliteStore();
    const at = new Date("2024-06-01T00:00:00.000Z");
    const rules = policy({ mode: "auto", cooldownPerAuthor: "7d" });
    await store.setAuthorCooldown("t1", "rss", "alice", "2024-05-30T00:00:00.000Z");

    const blocked = await engine(rules, store).evaluate({ ...base, now: at });
    expect(blocked.decision).toBe("block");
    expect(blocked.reason).toMatch(/cooldown/);

    const later = await engine(rules, store).evaluate({
      ...base,
      now: new Date("2024-06-10T00:00:00.000Z"),
    });
    expect(later.decision).toBe("auto");
  });

  it("blocks on a configured topic/word", async () => {
    const store = new SqliteStore();
    const rules = policy({ mode: "auto", blockIf: ["politics", "nsfw"] });
    expect((await engine(rules, store).evaluate({ ...base, text: "Totally unrelated" })).decision).toBe(
      "auto",
    );
    expect((await engine(rules, store).evaluate({ ...base, text: "some NSFW stuff" })).decision).toBe(
      "block",
    );
  });

  it("enforces hourly and daily rate limits", async () => {
    const store = new SqliteStore();
    const at = new Date("2024-06-01T12:00:00.000Z");
    const rules = policy({ mode: "auto", rateLimit: { maxPerHour: 2, maxPerDay: 3 } });

    await store.recordRateEvent("t1", "2024-06-01T11:30:00.000Z");
    await store.recordRateEvent("t1", "2024-06-01T11:45:00.000Z");
    expect((await engine(rules, store).evaluate({ ...base, now: at })).decision).toBe("block");

    // A third event from earlier the same day counts toward the daily cap, not the hour.
    await store.recordRateEvent("t1", "2024-06-01T09:00:00.000Z");
    expect((await engine(rules, store).evaluate({ ...base, now: at })).decision).toBe("block");
    const hourly = engine(policy({ mode: "auto", rateLimit: { maxPerHour: 3 } }), store);
    expect((await hourly.evaluate({ ...base, now: at })).decision).toBe("auto");
  });
});
