/**
 * `${VAR}` interpolation for config values. Secrets never live in the file —
 * only the *name* of the environment variable does.
 */

const VAR_PATTERN = /\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}/g;

export interface InterpolateOptions {
  /** Defaults to `process.env`. */
  env?: Record<string, string | undefined>;
  /**
   * When true (default), a missing variable with no `:-` fallback throws.
   * When false, the placeholder is left untouched so callers can decide.
   */
  strict?: boolean;
}

export class MissingEnvVarError extends Error {
  constructor(public readonly variable: string) {
    super(`Missing required environment variable: ${variable}`);
    this.name = "MissingEnvVarError";
  }
}

/** Interpolate a single string. Supports `${VAR}` and `${VAR:-fallback}`. */
export function interpolateString(input: string, options: InterpolateOptions = {}): string {
  const env = options.env ?? process.env;
  const strict = options.strict ?? true;

  return input.replace(VAR_PATTERN, (match, rawName: string, fallback: string | undefined) => {
    const value = env[rawName];
    if (value !== undefined) return value;
    if (fallback !== undefined) return fallback;
    if (strict) throw new MissingEnvVarError(rawName);
    return match;
  });
}

/** Deeply interpolate every string in an object/array graph. */
export function interpolate<T>(value: T, options: InterpolateOptions = {}): T {
  return walk(value, options) as T;
}

function walk(value: unknown, options: InterpolateOptions): unknown {
  if (typeof value === "string") return interpolateString(value, options);
  if (Array.isArray(value)) return value.map((entry) => walk(entry, options));
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value)) out[key] = walk(nested, options);
    return out;
  }
  return value;
}
