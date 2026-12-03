/**
 * Engine interfaces (docs/ROADMAP.md §5, docs/ARCHITECTURE.md §2). Phase 0 defined the seams;
 * Phase 1 provides the concrete `createEngine` runner/scheduler in ./runner.ts and ./scheduler.ts.
 * Phase 2 widens the facade with the operations the MCP server exposes.
 */

import type { Config, TriggerConfig } from "../config/schema";
import type { ProviderInfo } from "../providers/registry";
import type { ActionRecord, ActionStatus } from "../store/types";
import type { PublishMode, ScanQuery, ScanResult } from "../types";

export interface RunSummary {
  trigger: string;
  scanned: number;
  matched: number;
  actions: number;
  dryRun: boolean;
  errors: string[];
}

export interface Runner {
  runTrigger(name: string, options?: { dryRun?: boolean }): Promise<RunSummary>;
}

export interface Scheduler {
  start(): void;
  stop(): Promise<void>;
}

/** A snapshot of the most recent run for a trigger (in-memory; resets on restart). */
export interface RunStatus {
  trigger: string;
  startedAt: string;
  finishedAt: string;
  summary: RunSummary;
}

/** A serialisable trigger summary for `list_triggers`. */
export interface TriggerStatus {
  name: string;
  enabled: boolean;
  sources: string[];
  target: string;
  mode: PublishMode;
  schedule?: string;
  every?: string;
  lastRun?: RunStatus;
}

/** Usage of a trigger's configured rate budget for the current windows. */
export interface RateBudget {
  maxPerHour?: number;
  maxPerDay?: number;
  usedLastHour: number;
  usedLastDay: number;
}

/** The whole-engine status surfaced by `get_status` (docs/ROADMAP.md §8). */
export interface EngineStatus {
  triggers: TriggerStatus[];
  providers: ProviderInfo[];
  pending: number;
  rateBudget: Record<string, RateBudget>;
}

/** Options accepted by the MCP `draft_reply` tool. */
export interface DraftReplyOptions {
  /** When true, regenerate the text through the LLM instead of returning the stored draft. */
  regenerate?: boolean;
}

/**
 * The engine facade: the engine loop plus the queue/config operations the CLI and MCP server
 * both need. `runTrigger` is the scan → match → decide → act path; the trigger CRUD and
 * `approve`/`reject`/`edit` methods drive configuration and the human-in-the-loop queue.
 */
export interface Engine extends Runner {
  // --- config + triggers -----------------------------------------------------
  getConfig(): Config;
  getTrigger(name: string): TriggerConfig | undefined;
  /** Persist a trigger to the config file and update the in-memory config. */
  upsertTrigger(trigger: TriggerConfig): TriggerConfig;
  /** Remove a trigger from the config file and the in-memory config. */
  deleteTrigger(name: string): boolean;
  /** Dry-run scan of a single source without advancing cursors or recording posts. */
  testSource(sourceName: string, query?: ScanQuery): Promise<ScanResult>;

  // --- providers + queue -----------------------------------------------------
  listProviders(): ProviderInfo[];
  listTriggers(): string[];
  listPending(limit?: number): ActionRecord[];
  listActions(options?: { limit?: number; status?: ActionStatus }): ActionRecord[];
  getAction(id: string): ActionRecord | undefined;

  // --- approvals -------------------------------------------------------------
  /** Produce (or return) the drafted reply text for a pending action. */
  draftReply(actionId: string, options?: DraftReplyOptions): Promise<string>;
  /** Replace a pending action's reply text without posting it. */
  editAction(actionId: string, replyText: string): ActionRecord;
  approve(actionId: string): Promise<ActionRecord>;
  reject(actionId: string, reason?: string): ActionRecord;

  // --- observability + lifecycle --------------------------------------------
  getStatus(): EngineStatus;
  close(): void;
}
