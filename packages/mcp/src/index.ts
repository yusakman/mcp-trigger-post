#!/usr/bin/env node
/**
 * @mcp-trigger-post/mcp — MCP stdio server.
 *
 * A thin adapter over `@mcp-trigger-post/core` (docs/ROADMAP.md §8, docs/ARCHITECTURE.md §6).
 * The tools/resources live in ./server.ts; this module only parses argv, wires the engine and
 * connects the stdio transport. Logs go to stderr so stdout stays a clean JSON-RPC channel.
 */

import { pathToFileURL } from "node:url";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { parseServerArgs, SERVER_USAGE } from "./args";
import { loadServerContext, type ServerContext } from "./engine";
import { message } from "./json";
import { createTriggerPostServer, SERVER_NAME, SERVER_VERSION } from "./server";

export const MCP_PACKAGE_NAME = "@mcp-trigger-post/mcp";

export { createTriggerPostServer, SERVER_NAME, SERVER_VERSION, type ServerDeps } from "./server";
export { loadServerContext, type ServerContext, type LoadServerContextOptions } from "./engine";
export { createStderrLogger } from "./logger";
export { parseServerArgs, SERVER_USAGE, type ServerArgs } from "./args";

/** Boot the stdio server. Returns a process exit code (0 keeps the stdio loop alive). */
export async function main(argv: string[] = process.argv.slice(2)): Promise<number> {
  const args = parseServerArgs(argv);
  if (args.help) {
    process.stderr.write(`${SERVER_USAGE}\n`);
    return 0;
  }
  if (args.version) {
    process.stderr.write(`${SERVER_VERSION}\n`);
    return 0;
  }

  let context: ServerContext;
  try {
    context = await loadServerContext(args.configPath, { verbose: args.verbose });
  } catch (error) {
    process.stderr.write(`[error] ${SERVER_NAME} failed to start: ${message(error)}\n`);
    return 1;
  }

  const server = createTriggerPostServer({
    engine: context.engine,
    logger: context.logger,
    configPath: context.configPath,
    isSchedulerRunning: () => context.isRunning(),
  });

  await server.connect(new StdioServerTransport());
  context.start();

  const shutdown = (): void => {
    void server
      .close()
      .then(() => context.close())
      .finally(() => process.exit(0));
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);

  return 0;
}

const entry = process.argv[1];
const invokedDirectly = entry !== undefined && import.meta.url === pathToFileURL(entry).href;

if (invokedDirectly) {
  void main().then((code) => {
    if (code !== 0) process.exitCode = code;
  });
}
