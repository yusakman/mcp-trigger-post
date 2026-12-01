/**
 * Redaction for anything we log or expose over MCP (docs/ARCHITECTURE.md §8).
 * Any string value stored under a secret-looking key is replaced with `***`.
 */

const SECRET_KEY_PATTERN = /(key|token|secret|password|credential|passphrase)/i;

export const REDACTED = "***";

/** Return a deep copy with secret-looking values masked. Never mutates the input. */
export function redact<T>(value: T): T {
  return redactValue(value) as T;
}

function redactValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactValue);
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value)) {
      out[key] =
        SECRET_KEY_PATTERN.test(key) && typeof nested === "string" ? REDACTED : redactValue(nested);
    }
    return out;
  }
  return value;
}
