/**
 * Duration parsing/formatting for `every:` schedules and `cooldownPerAuthor`.
 * Supported units: ms, s, m, h, d — e.g. "500ms", "30s", "5m", "2h", "7d".
 */

const UNIT_MS: Record<string, number> = {
  ms: 1,
  s: 1_000,
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000,
};

const DURATION_PATTERN = /^(\d+)\s*(ms|s|m|h|d)$/;

const FORMAT_UNITS: ReadonlyArray<readonly [string, number]> = [
  ["d", 86_400_000],
  ["h", 3_600_000],
  ["m", 60_000],
  ["s", 1_000],
];

export class InvalidDurationError extends Error {
  constructor(input: string) {
    super(
      `Invalid duration "${input}": expected forms like "500ms", "30s", "5m", "2h", or "7d".`,
    );
    this.name = "InvalidDurationError";
  }
}

/** Parse a duration string into milliseconds. Throws {@link InvalidDurationError} on bad input. */
export function parseDuration(input: string): number {
  const match = DURATION_PATTERN.exec(input.trim());
  const rawValue = match?.[1];
  const unit = match?.[2];
  if (rawValue === undefined || unit === undefined) throw new InvalidDurationError(input);

  const factor = UNIT_MS[unit];
  if (factor === undefined) throw new InvalidDurationError(input);

  return Number(rawValue) * factor;
}

/** Format milliseconds using the largest whole unit that divides evenly. */
export function formatDuration(ms: number): string {
  if (ms < 1_000) return `${ms}ms`;
  for (const [unit, factor] of FORMAT_UNITS) {
    if (ms % factor === 0) return `${ms / factor}${unit}`;
  }
  return `${ms}ms`;
}
