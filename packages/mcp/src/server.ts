import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  TriggerSchema,
  redact,
  type Engine,
  type Logger,
  type ScanQuery,
} from "@mcp-trigger-post/core";
import { run, stringify } from "./json";

/**
 * The MCP tool/resource surface (docs/ROADMAP.md §8, docs/ARCHITECTURE.md §6). This module is a
 * thin adapter over `@mcp-trigger-post/core`: every handler delegates to the {@link Engine}, so
 * the CLI, the library and the MCP server share one implementation of the business logic.
 */

export const SERVER_NAME = "mcp-trigger-post";
export const SERVER_VERSION = "0.0.0";

export interface ServerDeps {
  engine: Engine;
  logger: Logger;
  configPath: string;
  /** Whether the scheduler is currently running (surfaced by `get_status`). */
  isSchedulerRunning?: () => boolean;
}

const publishMode = z.enum(["reply", "post", "quote", "comment", "dm", "repost"]);

/** The `upsert_trigger` payload: a loose shape for the model, strictly validated by core. */
const TriggerArg = z.object({
  name: z.string().min(1).describe("Unique trigger name."),
  enabled: z.boolean().optional().describe("Defaults to true."),
  sources: z.array(z.string().min(1)).min(1).describe("Names of entries under `sources:`."),
  schedule: z.string().optional().describe("Five-field cron expression, e.g. '*/5 * * * *'."),
  every: z.string().optional().describe("Interval duration, e.g. '5m'. Alternative to `schedule`."),
  match: z.record(z.unknown()).optional().describe("Match config: any/all/not condition branches."),
  action: z.object({
    target: z.string().min(1).describe("Name of an entry under `targets:`."),
    mode: publishMode.optional(),
    replyTo: z.enum(["original", "none"]).optional(),
    llm: z
      .object({
        persona: z.string().optional(),
        template: z.string().optional(),
        maxChars: z.number().int().positive().optional(),
      })
      .optional(),
    policy: z.record(z.unknown()).optional(),
  }),
});

export function createTriggerPostServer(deps: ServerDeps): McpServer {
  const { engine } = deps;
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION });

  // --- triggers --------------------------------------------------------------

  server.registerTool(
    "list_triggers",
    {
      title: "List triggers",
      description: "List configured triggers with their sources, schedule, target and last run.",
      inputSchema: {},
    },
    () => run(async () => (await engine.getStatus()).triggers),
  );

  server.registerTool(
    "get_trigger",
    {
      title: "Get trigger",
      description: "Return the full configuration of a single trigger by name.",
      inputSchema: { name: z.string().describe("Trigger name.") },
    },
    ({ name }) =>
      run(() => {
        const trigger = engine.getTrigger(name);
        if (trigger === undefined) throw new Error(`Unknown trigger "${name}"`);
        return trigger;
      }),
  );

  server.registerTool(
    "upsert_trigger",
    {
      title: "Create or update a trigger",
      description:
        "Create or replace a trigger (matched on `name`) in triggers.yaml, then hot-reload it.",
      inputSchema: { trigger: TriggerArg.describe("The trigger to create or replace.") },
    },
    ({ trigger }) =>
      run(() => {
        const parsed = TriggerSchema.parse(trigger);
        return engine.upsertTrigger(parsed);
      }),
  );

  server.registerTool(
    "delete_trigger",
    {
      title: "Delete a trigger",
      description: "Remove a trigger from triggers.yaml by name.",
      inputSchema: { name: z.string().describe("Trigger name.") },
    },
    ({ name }) => run(async () => ({ deleted: await engine.deleteTrigger(name) })),
  );

  // --- run + sources ---------------------------------------------------------

  server.registerTool(
    "run_trigger_now",
    {
      title: "Run a trigger now",
      description:
        "Run one trigger immediately. Use dryRun to preview matches without writing or publishing.",
      inputSchema: {
        name: z.string().describe("Trigger name."),
        dryRun: z.boolean().optional().describe("Preview only; never persists or publishes."),
      },
    },
    ({ name, dryRun }) => run(() => engine.runTrigger(name, { dryRun: dryRun ?? false })),
  );

  server.registerTool(
    "test_source",
    {
      title: "Test a source",
      description:
        "Dry-run scan of a single source (no dedupe or cursor advance) to preview what it returns.",
      inputSchema: {
        source: z.string().describe("Name of an entry under `sources:`."),
        keywords: z.array(z.string()).optional(),
        accounts: z.array(z.string()).optional(),
        channels: z.array(z.string()).optional(),
        since: z.string().optional(),
      },
    },
    ({ source, keywords, accounts, channels, since }) =>
      run(() => engine.testSource(source, buildQuery({ keywords, accounts, channels, since }))),
  );

  // --- approvals -------------------------------------------------------------

  server.registerTool(
    "list_pending",
    {
      title: "List pending actions",
      description: "List actions waiting for human approval.",
      inputSchema: { limit: z.number().int().positive().optional() },
    },
    ({ limit }) => run(async () => engine.listPending(limit)),
  );

  server.registerTool(
    "draft_reply",
    {
      title: "Draft a reply",
      description:
        "Return the drafted reply text for a pending action. Pass regenerate=true to produce a " +
        "fresh draft through the configured LLM/template instead of returning the stored one.",
      inputSchema: {
        actionId: z.string().describe("Action id from list_pending."),
        regenerate: z.boolean().optional().describe("Generate a new draft (default false)."),
      },
    },
    ({ actionId, regenerate }) =>
      run(async () => ({
        actionId,
        text: await engine.draftReply(actionId, { regenerate: regenerate ?? false }),
      })),
  );

  server.registerTool(
    "approve_reply",
    {
      title: "Approve a reply",
      description: "Approve a pending action and publish it through its target.",
      inputSchema: { actionId: z.string() },
    },
    ({ actionId }) => run(() => engine.approve(actionId)),
  );

  server.registerTool(
    "edit_and_approve",
    {
      title: "Edit and approve a reply",
      description: "Replace a pending action's reply text, then approve and publish it.",
      inputSchema: { actionId: z.string(), text: z.string().describe("The final reply text.") },
    },
    ({ actionId, text }) =>
      run(async () => {
        await engine.editAction(actionId, text);
        return engine.approve(actionId);
      }),
  );

  server.registerTool(
    "reject_reply",
    {
      title: "Reject a reply",
      description: "Reject a pending action so it is never published.",
      inputSchema: { actionId: z.string(), reason: z.string().optional() },
    },
    ({ actionId, reason }) => run(async () => engine.reject(actionId, reason)),
  );

  // --- meta ------------------------------------------------------------------

  server.registerTool(
    "list_providers",
    {
      title: "List providers",
      description: "List the registered provider modules with their kind and capabilities.",
      inputSchema: {},
    },
    () => run(() => engine.listProviders()),
  );

  server.registerTool(
    "get_status",
    {
      title: "Get status",
      description: "Scheduler/pending/rate-limit status for the running engine.",
      inputSchema: {},
    },
    () =>
      run(async () => ({
        ...(await engine.getStatus()),
        configPath: deps.configPath,
        schedulerRunning: deps.isSchedulerRunning?.() ?? false,
      })),
  );

  // --- resources -------------------------------------------------------------

  server.registerResource(
    "trigger-config",
    "trigger://config",
    {
      title: "Trigger config",
      description: "The full (secret-redacted) engine configuration.",
      mimeType: "application/json",
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: "application/json",
          text: stringify(redact(engine.getConfig())),
        },
      ],
    }),
  );

  server.registerResource(
    "queue-pending",
    "queue://pending",
    {
      title: "Pending queue",
      description: "Actions currently waiting for approval.",
      mimeType: "application/json",
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: "application/json",
          text: stringify(await engine.listPending()),
        },
      ],
    }),
  );

  server.registerResource(
    "log-actions",
    "log://actions",
    {
      title: "Action log",
      description: "The 50 most recent actions, newest first.",
      mimeType: "application/json",
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: "application/json",
          text: stringify(await engine.listActions({ limit: 50 })),
        },
      ],
    }),
  );

  return server;
}

function buildQuery(input: {
  keywords?: string[] | undefined;
  accounts?: string[] | undefined;
  channels?: string[] | undefined;
  since?: string | undefined;
}): ScanQuery {
  const query: ScanQuery = {};
  if (input.keywords !== undefined) query.keywords = input.keywords;
  if (input.accounts !== undefined) query.accounts = input.accounts;
  if (input.channels !== undefined) query.channels = input.channels;
  if (input.since !== undefined) query.since = input.since;
  return query;
}
