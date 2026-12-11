import { describe, expect, it, vi } from "vitest";
import {
  ConfigSchema,
  type ActionRecord,
  type Engine,
  type Logger,
  type Scheduler,
} from "@mcp-trigger-post/core";
import { parseArgs } from "./args";
import { runCli, type CliDeps } from "./cli";
import type { LoadedCli } from "./load";

const noop = (): void => {};
const logger: Logger = { debug: noop, info: noop, warn: noop, error: noop };

function makeAction(overrides: Partial<ActionRecord> = {}): ActionRecord {
  return {
    id: "a1",
    triggerId: "brand",
    provider: "rss",
    sourceId: "p1",
    targetId: "out",
    mode: "reply",
    status: "pending",
    replyText: "hello",
    context: null,
    createdAt: "2024-01-01T00:00:00.000Z",
    decidedAt: null,
    postedAt: null,
    result: null,
    error: null,
    ...overrides,
  };
}

function fakeEngine(overrides: Partial<Engine> = {}): Engine {
  return {
    runTrigger: vi.fn(async (name: string) => ({
      trigger: name,
      scanned: 2,
      matched: 1,
      actions: 1,
      dryRun: false,
      errors: [],
    })),
    listProviders: () => [{ id: "rss", kind: "source", capabilities: ["scan"] }],
    listTriggers: () => ["brand"],
    listPending: () => [],
    approve: vi.fn(async (id: string) => makeAction({ id, status: "posted" })),
    reject: vi.fn((id: string) => makeAction({ id, status: "rejected" })),
    close: vi.fn(),
    ...overrides,
  } as Engine;
}

function harness(engine: Engine, scheduler?: Scheduler) {
  const output: string[] = [];
  const errors: string[] = [];
  const loaded: LoadedCli = {
    engine,
    config: ConfigSchema.parse({ version: 1 }),
    logger,
  };
  const stop = vi.fn(async () => {});
  const deps: Partial<CliDeps> = {
    out: (line) => output.push(line),
    err: (line) => errors.push(line),
    load: async () => loaded,
    schedulerFactory: () => scheduler ?? { start: noop, stop },
    installSignalHandlers: noop,
  };
  return { deps, output, errors, stop };
}

describe("parseArgs", () => {
  it("parses a command, positionals and long/short flags", () => {
    const parsed = parseArgs(["run", "brand", "--dry-run", "-c", "conf.yaml", "--limit=5"]);
    expect(parsed.command).toBe("run");
    expect(parsed.positional).toEqual(["brand"]);
    expect(parsed.flags).toMatchObject({ "dry-run": true, config: "conf.yaml", limit: "5" });
  });

  it("treats a value-less flag as boolean and stops at --", () => {
    const parsed = parseArgs(["run", "--dry-run", "--", "-weird"]);
    expect(parsed.flags["dry-run"]).toBe(true);
    expect(parsed.positional).toEqual(["-weird"]);
  });
});

describe("runCli", () => {
  it("prints usage with no command", async () => {
    const { deps, output } = harness(fakeEngine());
    expect(await runCli([], deps)).toBe(0);
    expect(output[0]).toContain("Usage: mcp-trigger-post");
  });

  it("rejects unknown commands", async () => {
    const { deps, errors } = harness(fakeEngine());
    expect(await runCli(["nope"], deps)).toBe(1);
    expect(errors[0]).toContain('Unknown command "nope"');
  });

  it("runs all triggers and reports summaries", async () => {
    const engine = fakeEngine();
    const { deps, output } = harness(engine);
    expect(await runCli(["run"], deps)).toBe(0);
    expect(engine.runTrigger).toHaveBeenCalledWith("brand", { dryRun: false });
    expect(output[0]).toContain("brand: scanned 2, matched 1, actions 1");
    expect(engine.close).toHaveBeenCalled();
  });

  it("passes --dry-run through and only runs requested triggers", async () => {
    const engine = fakeEngine({ runTrigger: vi.fn(async (name: string) => ({ trigger: name, scanned: 0, matched: 0, actions: 0, dryRun: true, errors: [] })) });
    const { deps, output } = harness(engine);
    await runCli(["run", "brand", "--dry-run"], deps);
    expect(engine.runTrigger).toHaveBeenCalledWith("brand", { dryRun: true });
    expect(output[0]).toContain("[dry-run]");
  });

  it("lists pending actions", async () => {
    const engine = fakeEngine({ listPending: async () => [makeAction()] });
    const { deps, output } = harness(engine);
    expect(await runCli(["queue"], deps)).toBe(0);
    expect(output[0]).toContain("a1");
    expect(output[0]).toContain("brand");
  });

  it("approves and rejects by id", async () => {
    const engine = fakeEngine();
    const harnessed = harness(engine);
    expect(await runCli(["approve", "a1"], harnessed.deps)).toBe(0);
    expect(engine.approve).toHaveBeenCalledWith("a1");
    expect(harnessed.output[0]).toContain("posted");

    const rejected = harness(engine);
    expect(await runCli(["reject", "a1", "spam"], rejected.deps)).toBe(0);
    expect(engine.reject).toHaveBeenCalledWith("a1", "spam");
  });

  it("requires an id for approve/reject", async () => {
    const { deps, errors } = harness(fakeEngine());
    expect(await runCli(["approve"], deps)).toBe(1);
    expect(errors[0]).toContain("Usage: mcp-trigger-post approve");
  });

  it("prints providers and triggers for status", async () => {
    const { deps, output } = harness(fakeEngine());
    expect(await runCli(["status"], deps)).toBe(0);
    expect(output).toContain("  rss (source): scan");
    expect(output).toContain("  brand");
  });

  it("starts the scheduler", async () => {
    const scheduler = { start: vi.fn(), stop: vi.fn(async () => {}) };
    const { deps, output } = harness(fakeEngine(), scheduler);
    expect(await runCli(["start"], deps)).toBe(0);
    expect(scheduler.start).toHaveBeenCalledOnce();
    expect(output[0]).toContain("started");
  });
});
