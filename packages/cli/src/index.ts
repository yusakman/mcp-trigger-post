#!/usr/bin/env node
/**
 * @mcp-trigger-post/cli — command-line runner for the trigger engine.
 *
 * Commands: `start`, `run`, `queue`, `approve`, `reject`, `status`
 * (docs/ROADMAP.md §8, docs/ARCHITECTURE.md §3). The CLI is a thin adapter over `core` —
 * all business logic lives in the engine; this package only parses argv and formats output.
 */

import { pathToFileURL } from "node:url";
import { runCli } from "./cli";

export { runCli, USAGE, type CliDeps } from "./cli";
export { loadCli, type LoadedCli, type LoadCliOptions } from "./load";
export { parseArgs, type ParsedArgs } from "./args";
export { createConsoleLogger } from "./logger";

export const CLI_PACKAGE_NAME = "@mcp-trigger-post/cli";

const entry = process.argv[1];
const invokedDirectly =
  entry !== undefined && import.meta.url === pathToFileURL(entry).href;

if (invokedDirectly) {
  void runCli(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
