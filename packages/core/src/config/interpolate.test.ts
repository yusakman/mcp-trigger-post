import { describe, expect, it } from "vitest";
import { interpolate, interpolateString, MissingEnvVarError } from "./interpolate";

describe("interpolateString", () => {
  it("replaces ${VAR} from the provided env", () => {
    expect(interpolateString("hi ${NAME}", { env: { NAME: "acme" } })).toBe("hi acme");
  });

  it("supports the ${VAR:-fallback} form", () => {
    expect(interpolateString("${MISSING:-default}", { env: {} })).toBe("default");
  });

  it("prefers the env value over the fallback", () => {
    expect(interpolateString("${NAME:-default}", { env: { NAME: "acme" } })).toBe("acme");
  });

  it("supports an empty fallback", () => {
    expect(interpolateString("[${MISSING:-}]", { env: {} })).toBe("[]");
  });

  it("throws for a missing variable in strict mode (default)", () => {
    expect(() => interpolateString("${MISSING}", { env: {} })).toThrow(MissingEnvVarError);
  });

  it("leaves the placeholder intact in non-strict mode", () => {
    expect(interpolateString("${MISSING}", { env: {}, strict: false })).toBe("${MISSING}");
  });

  it("replaces multiple occurrences", () => {
    expect(interpolateString("${A}-${B}", { env: { A: "1", B: "2" } })).toBe("1-2");
  });
});

describe("interpolate (deep)", () => {
  it("walks nested objects and arrays", () => {
    const input = {
      name: "sources",
      list: ["${A}", { nested: "${B}" }],
      keep: 42,
      flag: true,
    };
    expect(interpolate(input, { env: { A: "a", B: "b" } })).toEqual({
      name: "sources",
      list: ["a", { nested: "b" }],
      keep: 42,
      flag: true,
    });
  });

  it("does not mutate the input", () => {
    const input = { value: "${A}" };
    interpolate(input, { env: { A: "a" } });
    expect(input.value).toBe("${A}");
  });
});
