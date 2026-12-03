import type { Logger } from "@mcp-trigger-post/core";

/**
 * The MCP server logs to **stderr**: on a stdio transport, stdout carries JSON-RPC frames and
 * any stray write there would corrupt the protocol.
 */
export function createStderrLogger(
  verbose = false,
  write: (line: string) => void = (line) => process.stderr.write(`${line}\n`),
): Logger {
  const emit = (level: string, message: string, meta: unknown): void => {
    const suffix = meta === undefined ? "" : ` ${safeJson(meta)}`;
    write(`[${level}] ${message}${suffix}`);
  };

  return {
    debug: (message, meta) => {
      if (verbose) emit("debug", message, meta);
    },
    info: (message, meta) => emit("info", message, meta),
    warn: (message, meta) => emit("warn", message, meta),
    error: (message, meta) => emit("error", message, meta),
  };
}

function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}
