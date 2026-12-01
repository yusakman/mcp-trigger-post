import { describe, expect, it } from "vitest";
import { formatDuration, InvalidDurationError, parseDuration } from "./duration";

describe("parseDuration", () => {
  it("parses each supported unit", () => {
    expect(parseDuration("500ms")).toBe(500);
    expect(parseDuration("30s")).toBe(30_000);
    expect(parseDuration("5m")).toBe(300_000);
    expect(parseDuration("2h")).toBe(7_200_000);
    expect(parseDuration("7d")).toBe(604_800_000);
  });

  it("tolerates surrounding whitespace", () => {
    expect(parseDuration("  10m  ")).toBe(600_000);
  });

  it("throws on malformed input", () => {
    expect(() => parseDuration("5 minutes")).toThrow(InvalidDurationError);
    expect(() => parseDuration("-5m")).toThrow(InvalidDurationError);
    expect(() => parseDuration("m5")).toThrow(InvalidDurationError);
    expect(() => parseDuration("")).toThrow(InvalidDurationError);
  });
});

describe("formatDuration", () => {
  it("uses the largest whole unit", () => {
    expect(formatDuration(604_800_000)).toBe("7d");
    expect(formatDuration(7_200_000)).toBe("2h");
    expect(formatDuration(300_000)).toBe("5m");
    expect(formatDuration(90_000)).toBe("90s");
    expect(formatDuration(500)).toBe("500ms");
  });

  it("round-trips through parseDuration", () => {
    for (const input of ["500ms", "30s", "5m", "2h", "7d"]) {
      expect(formatDuration(parseDuration(input))).toBe(input);
    }
  });
});
