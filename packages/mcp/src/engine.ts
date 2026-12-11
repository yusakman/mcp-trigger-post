import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import {
  createEngine,
  createRegistry,
  createScheduler,
  createStore,
  loadConfig,
  loadProviderModules,
  type Config,
  type Engine,
  type Logger,
  type Scheduler,
} from "@mcp-trigger-post/core";
import { builtinProviderMap, builtinProviders } from "@mcp-trigger-post/providers";
import { createStderrLogger } from "./logger";

/** Everything the MCP server needs to serve tools: the wired engine, scheduler and logger. */
export interface ServerContext {
  engine: Engine;
  scheduler: Scheduler;
  logger: Logger;
  config: Config;
  configPath: string;
  /** Start the scheduler (called after the transport is connected). */
  start(): void;
  /** Whether the scheduler is currently running. */
  isRunning(): boolean;
  /** Stop the scheduler and close the store. */
  close(): Promise<void>;
}

export interface LoadServerContextOptions {
  env?: Record<string, string | undefined>;
  verbose?: boolean;
}

/**
 * Loads `triggers.yaml`, resolves the built-in providers (plus any npm providers under
 * `providers:`), opens the SQLite store, wires the engine and prepares the scheduler.
 *
 * The scheduler is rebuilt whenever the config changes (an MCP `upsert_trigger` /
 * `delete_trigger`), so a newly described trigger starts firing without a restart.
 */
export async function loadServerContext(
  configPath: string,
  options: LoadServerContextOptions = {},
): Promise<ServerContext> {
  const config = loadConfig(configPath, options.env !== undefined ? { env: options.env } : {});

  const extra =
    config.providers.length > 0
      ? await loadProviderModules(config.providers, { builtins: builtinProviderMap })
      : [];
  const registry = createRegistry([...builtinProviders, ...extra]);

  const storePath = config.defaults.storage.path;
  if (storePath !== ":memory:") mkdirSync(dirname(storePath), { recursive: true });

  const store = createStore({ driver: config.defaults.storage.driver, path: storePath });
  const logger = createStderrLogger(options.verbose ?? false);

  let started = false;
  const engine = createEngine({
    config,
    registry,
    store,
    logger,
    configPath,
    onConfigChange: () => restartScheduler(),
    ...(options.env !== undefined ? { env: options.env } : {}),
  });

  function makeScheduler(): Scheduler {
    return createScheduler({ runner: engine, triggers: engine.getConfig().triggers, logger });
  }
  let scheduler: Scheduler = makeScheduler();

  function restartScheduler(): void {
    if (started) void scheduler.stop();
    scheduler = makeScheduler();
    if (started) scheduler.start();
  }

  return {
    engine,
    scheduler,
    logger,
    config,
    configPath,
    start() {
      started = true;
      scheduler.start();
      logger.info(`watching ${engine.listTriggers().length} trigger(s)`);
    },
    isRunning() {
      return started;
    },
    async close() {
      started = false;
      await scheduler.stop();
      await engine.close();
    },
  };
}
