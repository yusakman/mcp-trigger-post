import { describe, expect, it, vi } from "vitest";
import type { TriggerConfig } from "../config/schema";
import { ConfigSchema } from "../config";
import type { Logger } from "../types";
import type { RunSummary } from "./types";
import { createScheduler, cronMatches } from "./scheduler";

const noop = (): void => {};
const logger: Logger = { debug: noop, info: noop, warn: noop, error: noop };
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

function trigger(partial: Record<string, unknown>): TriggerConfig {
  const config = ConfigSchema.parse({
    version: 1,
    sources: { feed: { provider: "fake-src", options: {} } },
    targets: { out: { provider: "fake-dst", options: {} } },
    triggers: [
      {
        name: "brand",
        sources: ["feed"],
        match: {},
        action: { target: "out" },
        ...partial,
      },
    ],
  });
  return config.triggers[0]!;
}

function summary(name: string): RunSummary {
  return { trigger: name, scanned: 0, matched: 0, actions: 0, dryRun: false, errors: [] };
}

describe("cronMatches", () => {
  it("supports steps, ranges, lists and wildcards", () => {
    // Built in local time, matching how cron is evaluated.
    const at = (month: number, day: number, hour: number, minute: number): Date =>
      new Date(2024, month - 1, day, hour, minute, 0, 0);

    expect(cronMatches("*/5 * * * *", at(1, 1, 12, 10))).toBe(true);
    expect(cronMatches("*/5 * * * *", at(1, 1, 12, 13))).toBe(false);
    expect(cronMatches("0 9 * * 1-5", at(1, 1, 9, 0))).toBe(true); // 2024-01-01 is a Monday
    expect(cronMatches("0 9 * * 1-5", at(1, 6, 9, 0))).toBe(false); // 2024-01-06 is a Saturday
    expect(cronMatches("0 9 * * 0", at(1, 7, 9, 0))).toBe(true); // Sunday as 0
    expect(cronMatches("0 9 * * 7", at(1, 7, 9, 0))).toBe(true); // Sunday as 7
    expect(cronMatches("* * * * *", at(1, 1, 0, 0))).toBe(true);
  });

  it("rejects malformed expressions", () => {
    expect(cronMatches("nope", new Date())).toBe(false);
    expect(cronMatches("* * * *", new Date())).toBe(false);
  });
});

describe("createScheduler", () => {
  it("runs every-based triggers immediately and on the injected interval", async () => {
    const handlers: Array<() => void> = [];
    const runner = { runTrigger: vi.fn(async (name: string) => summary(name)) };
    const setIntervalFn = (handler: () => void): ReturnType<typeof setInterval> => {
      handlers.push(handler);
      return handlers.length as unknown as ReturnType<typeof setInterval>;
    };
    const scheduler = createScheduler({
      runner,
      triggers: [trigger({ every: "1s" })],
      logger,
      setInterval: setIntervalFn,
      clearInterval: noop,
    });

    scheduler.start();
    await flush();
    expect(runner.runTrigger).toHaveBeenCalledTimes(1);

    handlers[0]?.();
    await flush();
    expect(runner.runTrigger).toHaveBeenCalledTimes(2);

    await scheduler.stop();
  });

  it("only fires cron triggers when the expression matches the clock", async () => {
    const handlers: Array<() => void> = [];
    const runner = { runTrigger: vi.fn(async (name: string) => summary(name)) };
    const now = (): Date => new Date(2024, 0, 1, 12, 13, 0, 0);
    const scheduler = createScheduler({
      runner,
      triggers: [trigger({ schedule: "*/5 * * * *" })],
      logger,
      now,
      setInterval: (handler) => {
        handlers.push(handler);
        return handlers.length as unknown as ReturnType<typeof setInterval>;
      },
      clearInterval: noop,
    });

    scheduler.start(); // fires once immediately
    await flush();
    handlers[0]?.(); // 12:13 does not match */5, so no extra run
    await flush();
    expect(runner.runTrigger).toHaveBeenCalledTimes(1);
  });

  it("skips disabled triggers", () => {
    const runner = { runTrigger: vi.fn(async (name: string) => summary(name)) };
    const scheduler = createScheduler({
      runner,
      triggers: [trigger({ every: "1s", enabled: false })],
      logger,
      setInterval: () => 1 as unknown as ReturnType<typeof setInterval>,
      clearInterval: noop,
    });
    scheduler.start();
    expect(runner.runTrigger).not.toHaveBeenCalled();
  });
});
