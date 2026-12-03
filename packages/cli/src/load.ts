import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import {
  createEngine,
  createRegistry,
  createStore,
  loadConfig,
  loadProviderModules,
  type Config,
  type Engine,
  type Logger,
} from "@mcp-trigger-post/core";
import { builtinProviderMap, builtinProviders } from "@mcp-trigger-post/providers";
import { createConsoleLogger } from "./logger";

/** Everything a command needs: the wired engine, its config and a logger. */
export interface LoadedCli {
  engine: Engine;
  config: Config;
  logger: Logger;
}

export interface LoadCliOptions {
  env?: Record<string, string | undefined>;
  verbose?: boolean;
}

/**
 * Loads `triggers.yaml`, resolves the built-in providers (plus any extra npm providers
 * listed under `providers:`), opens the SQLite store and wires up the engine.
 */
export async function loadCli(configPath: string, options: LoadCliOptions = {}): Promise<LoadedCli> {
  const config = loadConfig(configPath, options.env !== undefined ? { env: options.env } : {});

  const extra =
    config.providers.length > 0
      ? await loadProviderModules(config.providers, { builtins: builtinProviderMap })
      : [];
  const registry = createRegistry([...builtinProviders, ...extra]);

  const storePath = config.defaults.storage.path;
  if (storePath !== ":memory:") mkdirSync(dirname(storePath), { recursive: true });

  const store = createStore({ driver: config.defaults.storage.driver, path: storePath });
  const logger = createConsoleLogger(options.verbose ?? false);
  const engine = createEngine({
    config,
    registry,
    store,
    logger,
    configPath,
    ...(options.env !== undefined ? { env: options.env } : {}),
  });

  return { engine, config, logger };
}
