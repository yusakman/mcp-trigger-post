import type { TriggerConfig } from "../config/schema";
import type { Logger } from "../types";
import { parseDuration } from "../util/duration";
import type { Runner, Scheduler } from "./types";

/**
 * A small, dependency-free scheduler.
 *
 * - `every: 5m` runs the trigger on a fixed interval.
 * - a cron `schedule` is evaluated once a minute against a 5-field expression (for example
 *   "slash-5 star star star star" for every five minutes).
 *
 * It is deliberately simple (no overlap, minute granularity for cron); a richer scheduler
 * can replace it without touching the engine.
 */

const CRON_TICK_MS = 60_000;

export interface SchedulerOptions {
  runner: Runner;
  triggers: TriggerConfig[];
  logger: Logger;
  now?: () => Date;
  /** Injectable timers (tests). Default to the globals. */
  setInterval?: (handler: () => void, ms: number) => ReturnType<typeof setInterval>;
  clearInterval?: (handle: ReturnType<typeof setInterval>) => void;
}

export function createScheduler(options: SchedulerOptions): Scheduler {
  const { runner, triggers, logger } = options;
  const now = options.now ?? (() => new Date());
  const setIntervalFn = options.setInterval ?? ((handler, ms) => setInterval(handler, ms));
  const clearIntervalFn = options.clearInterval ?? ((handle) => clearInterval(handle));

  const handles: ReturnType<typeof setInterval>[] = [];
  let inFlight = false;

  function fire(name: string): void {
    if (inFlight) {
      logger.warn(`skipping "${name}": previous run is still in progress`);
      return;
    }
    inFlight = true;
    Promise.resolve(runner.runTrigger(name))
      .catch((error: unknown) => logger.error(`trigger "${name}" failed: ${describe(error)}`))
      .finally(() => {
        inFlight = false;
      });
  }

  return {
    start(): void {
      for (const trigger of triggers) {
        if (!trigger.enabled) continue;

        if (trigger.every !== undefined) {
          fire(trigger.name);
          handles.push(setIntervalFn(() => fire(trigger.name), parseDuration(trigger.every)));
          continue;
        }

        if (trigger.schedule !== undefined) {
          const schedule = trigger.schedule;
          fire(trigger.name);
          handles.push(
            setIntervalFn(() => {
              if (cronMatches(schedule, now())) fire(trigger.name);
            }, CRON_TICK_MS),
          );
        }
      }
    },

    async stop(): Promise<void> {
      for (const handle of handles) clearIntervalFn(handle);
      handles.length = 0;
    },
  };
}

/** Evaluate a 5-field cron expression (`minute hour day-of-month month day-of-week`). */
export function cronMatches(expression: string, date: Date): boolean {
  const fields = expression.trim().split(/\s+/);
  if (fields.length !== 5) return false;

  const [minute, hour, dayOfMonth, month, dayOfWeek] = fields as [
    string,
    string,
    string,
    string,
    string,
  ];

  const weekday = date.getDay();
  const dayOfWeekMatches =
    matchesField(dayOfWeek, weekday, 0, 7) ||
    (weekday === 0 && matchesField(dayOfWeek, 7, 0, 7));

  return (
    matchesField(minute, date.getMinutes(), 0, 59) &&
    matchesField(hour, date.getHours(), 0, 23) &&
    matchesField(dayOfMonth, date.getDate(), 1, 31) &&
    matchesField(month, date.getMonth() + 1, 1, 12) &&
    dayOfWeekMatches
  );
}

function matchesField(field: string, value: number, min: number, max: number): boolean {
  return field.split(",").some((part) => matchesPart(part.trim(), value, min, max));
}

function matchesPart(part: string, value: number, min: number, max: number): boolean {
  if (part === "" || part === "*") return true;

  const [rangePart, stepPart] = part.split("/");
  const step = stepPart === undefined ? 1 : Number(stepPart);
  if (!Number.isInteger(step) || step < 1) return false;

  let start = min;
  let end = max;

  if (rangePart !== undefined && rangePart !== "*") {
    const bounds = rangePart.split("-");
    const first = Number(bounds[0]);
    if (!Number.isInteger(first)) return false;
    start = first;
    end = bounds[1] === undefined ? first : Number(bounds[1]);
    if (!Number.isInteger(end)) return false;
  }

  if (value < start || value > end) return false;
  return (value - start) % step === 0;
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
