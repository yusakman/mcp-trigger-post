/** A tiny argv parser for the stdio entrypoint (config path, verbosity, help/version). */

export interface ServerArgs {
  configPath: string;
  verbose: boolean;
  help: boolean;
  version: boolean;
}

export const DEFAULT_CONFIG = "triggers.yaml";

export const SERVER_USAGE = `mcp-trigger-post — MCP stdio server for the trigger engine

Usage: mcp-trigger-post [options]

Options:
  -c, --config <path>   Config file (default: ${DEFAULT_CONFIG})
  -v, --verbose         Verbose (debug) logging to stderr
  -h, --help            Show this help
      --version         Print the version

The server speaks MCP over stdin/stdout. All logs go to stderr. Register it with an
MCP host (Claude Desktop, Cursor, VS Code, ...) using the command above.`;

export function parseServerArgs(argv: string[]): ServerArgs {
  const args: ServerArgs = {
    configPath: DEFAULT_CONFIG,
    verbose: false,
    help: false,
    version: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === undefined) continue;

    if (token === "--help" || token === "-h") {
      args.help = true;
      continue;
    }
    if (token === "--version") {
      args.version = true;
      continue;
    }
    if (token === "--verbose" || token === "-v") {
      args.verbose = true;
      continue;
    }
    if (token === "--config" || token === "-c") {
      const next = argv[index + 1];
      if (next !== undefined && !next.startsWith("-")) {
        args.configPath = next;
        index += 1;
      }
      continue;
    }
    if (token.startsWith("--config=")) {
      args.configPath = token.slice("--config=".length);
    }
  }

  return args;
}
