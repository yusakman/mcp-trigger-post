import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

/** Serialise a value for the `text` content of an MCP tool/resource response. */
export function stringify(value: unknown): string {
  if (value === undefined) return "null";
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

/** Wrap a successful tool value as an MCP text result. */
export function textResult(value: unknown): CallToolResult {
  return { content: [{ type: "text", text: stringify(value) }] };
}

/** Wrap a thrown error as an MCP error result the host can surface to the model. */
export function errorResult(error: unknown): CallToolResult {
  return { content: [{ type: "text", text: message(error) }], isError: true };
}

/** Run a tool body, converting thrown errors into MCP error results. */
export async function run(body: () => unknown | Promise<unknown>): Promise<CallToolResult> {
  try {
    return textResult(await body());
  } catch (error) {
    return errorResult(error);
  }
}

export function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
