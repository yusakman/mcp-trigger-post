import { createScheduler, type ActionRecord, type RunSummary, type Scheduler } from "@mcp-trigger-post/core";
import { parseArgs } from "./args";
import { loadCli, type LoadedCli } from "./load";

export const USAGE = `mcp-trigger-post — vendor-neutral trigger engine

Usage: mcp-trigger-post <command> [options]

Commands:
  start                 Run the scheduler and keep watching sources
  run [trigger...]      Run one or all triggers once
  queue                 List actions waiting for approval
  approve <actionId>    Post a queued action
  reject <actionId> [reason]
  status                Show registered providers and configured triggers

Options:
  -c, --config <path>   Config file (default: triggers.yaml)
      --dry-run         Run without publishing or persisting
  -v, --verbose         Verbose (debug) logging
  -h, --help            Show this help`;

export interface CliDeps {
  out: (line: string) => void;
  err: (line: string) => void;
  load: (configPath: string, options: { verbose: boolean }) => Promise<LoadedCli>;
  schedulerFactory: (loaded: LoadedCli) => Scheduler;
  installSignalHandlers: (stop: () => Promise<void>) => void;
}

const DEFAULT_CONFIG = "triggers.yaml";

export async function runCli(argv: string[], deps: Partial<CliDeps> = {}): Promise<number> {
  const resolved: CliDeps = {
    out: deps.out ?? ((line) => console.log(line)),
    err: deps.err ?? ((line) => console.error(line)),
    load: deps.load ?? ((configPath, options) => loadCli(configPath, options)),
    schedulerFactory:
      deps.schedulerFactory ??
      ((loaded) =>
        createScheduler({
          runner: loaded.engine,
          triggers: loaded.config.triggers,
          logger: loaded.logger,
        })),
    installSignalHandlers: deps.installSignalHandlers ?? defaultSignalHandlers,
  };

  const args = parseArgs(argv);
  const verbose = args.flags.verbose === true;
  const configPath =
    typeof args.flags.config === "string" ? args.flags.config : DEFAULT_CONFIG;

  if (args.flags.help === true || args.command === undefined) {
    resolved.out(USAGE);
    return 0;
  }

  switch (args.command) {
    case "run":
      return commandRun(resolved, args.positional, args.flags["dry-run"] === true, configPath, verbose);
    case "queue":
      return commandQueue(resolved, args.flags.limit, configPath, verbose);
    case "approve":
      return commandApprove(resolved, args.positional[0], configPath, verbose);
    case "reject":
      return commandReject(resolved, args.positional[0], args.positional[1], configPath, verbose);
    case "status":
      return commandStatus(resolved, configPath, verbose);
    case "start":
      return commandStart(resolved, configPath, verbose);
    default:
      resolved.err(`Unknown command "${args.command}".\n\n${USAGE}`);
      return 1;
  }
}

async function commandRun(
  deps: CliDeps,
  requested: string[],
  dryRun: boolean,
  configPath: string,
  verbose: boolean,
): Promise<number> {
  const { engine } = await deps.load(configPath, { verbose });
  try {
    const names = requested.length > 0 ? requested : engine.listTriggers();
    if (names.length === 0) {
      deps.err("No triggers configured.");
      return 1;
    }

    let failed = false;
    for (const name of names) {
      try {
        const summary = await engine.runTrigger(name, { dryRun });
        deps.out(formatSummary(summary));
        if (summary.errors.length > 0) failed = true;
      } catch (error) {
        deps.err(`trigger "${name}": ${message(error)}`);
        failed = true;
      }
    }
    return failed ? 1 : 0;
  } finally {
    await engine.close();
  }
}

async function commandQueue(
  deps: CliDeps,
  limitFlag: string | boolean | undefined,
  configPath: string,
  verbose: boolean,
): Promise<number> {
  const { engine } = await deps.load(configPath, { verbose });
  try {
    const limit = typeof limitFlag === "string" ? Number(limitFlag) : undefined;
    const pending = await engine.listPending(Number.isInteger(limit) ? limit : undefined);
    if (pending.length === 0) {
      deps.out("No pending actions.");
      return 0;
    }
    for (const action of pending) deps.out(formatAction(action));
    return 0;
  } finally {
    await engine.close();
  }
}

async function commandApprove(
  deps: CliDeps,
  actionId: string | undefined,
  configPath: string,
  verbose: boolean,
): Promise<number> {
  if (actionId === undefined) {
    deps.err("Usage: mcp-trigger-post approve <actionId>");
    return 1;
  }
  const { engine } = await deps.load(configPath, { verbose });
  try {
    const record = await engine.approve(actionId);
    deps.out(`Action ${record.id} is now ${record.status}.`);
    return record.status === "posted" ? 0 : 1;
  } catch (error) {
    deps.err(message(error));
    return 1;
  } finally {
    await engine.close();
  }
}

async function commandReject(
  deps: CliDeps,
  actionId: string | undefined,
  reason: string | undefined,
  configPath: string,
  verbose: boolean,
): Promise<number> {
  if (actionId === undefined) {
    deps.err("Usage: mcp-trigger-post reject <actionId> [reason]");
    return 1;
  }
  const { engine } = await deps.load(configPath, { verbose });
  try {
    const record = await engine.reject(actionId, reason);
    deps.out(`Action ${record.id} is now ${record.status}.`);
    return 0;
  } catch (error) {
    deps.err(message(error));
    return 1;
  } finally {
    await engine.close();
  }
}

async function commandStatus(
  deps: CliDeps,
  configPath: string,
  verbose: boolean,
): Promise<number> {
  const { engine } = await deps.load(configPath, { verbose });
  try {
    deps.out("Providers:");
    for (const provider of engine.listProviders()) {
      deps.out(`  ${provider.id} (${provider.kind}): ${provider.capabilities.join(", ")}`);
    }
    deps.out("Triggers:");
    for (const name of engine.listTriggers()) deps.out(`  ${name}`);
    return 0;
  } finally {
    await engine.close();
  }
}

async function commandStart(
  deps: CliDeps,
  configPath: string,
  verbose: boolean,
): Promise<number> {
  const loaded = await deps.load(configPath, { verbose });
  const scheduler = deps.schedulerFactory(loaded);
  scheduler.start();
  deps.out("mcp-trigger-post started. Press Ctrl+C to stop.");
  deps.installSignalHandlers(async () => {
    await scheduler.stop();
    await loaded.engine.close();
  });
  return 0;
}

function formatSummary(summary: RunSummary): string {
  const prefix = summary.dryRun ? "[dry-run] " : "";
  const errors = summary.errors.length > 0 ? ` errors: ${summary.errors.join("; ")}` : "";
  return `${prefix}${summary.trigger}: scanned ${summary.scanned}, matched ${summary.matched}, actions ${summary.actions}${errors}`;
}

function formatAction(action: ActionRecord): string {
  const reply = action.replyText === null ? "" : ` — ${action.replyText}`;
  return `${action.id}  ${action.triggerId}  ${action.provider}:${action.sourceId}  ${action.mode}${reply}`;
}

function defaultSignalHandlers(stop: () => Promise<void>): void {
  const shutdown = (): void => {
    void stop().finally(() => process.exit(0));
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
