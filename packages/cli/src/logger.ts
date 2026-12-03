import type { Logger } from "@mcp-trigger-post/core";

/** Console logger used by the CLI. `debug` is suppressed unless verbose. */
export function createConsoleLogger(verbose = false): Logger {
  const emit = (
    write: (line: string) => void,
    level: string,
    message: string,
    meta: unknown,
  ): void => {
    const suffix = meta === undefined ? "" : ` ${safeJson(meta)}`;
    write(`[${level}] ${message}${suffix}`);
  };

  return {
    debug: (message, meta) => {
      if (verbose) emit(console.log, "debug", message, meta);
    },
    info: (message, meta) => emit(console.log, "info", message, meta),
    warn: (message, meta) => emit(console.warn, "warn", message, meta),
    error: (message, meta) => emit(console.error, "error", message, meta),
  };
}

function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}
