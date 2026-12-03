/**
 * Engine interfaces (docs/ROADMAP.md §5, docs/ARCHITECTURE.md §2). Phase 0 defined the seams;
 * Phase 1 provides the concrete `createEngine` runner/scheduler in ./runner.ts and ./scheduler.ts.
 */

import type { ProviderInfo } from "../providers/registry";
import type { ActionRecord } from "../store/types";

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

/**
 * The engine facade: the engine loop plus the queue operations the CLI and (later) the MCP
 * server need. `runTrigger` is the scan → match → decide → act path; `approve`/`reject`
 * drive the human-in-the-loop queue.
 */
export interface Engine extends Runner {
  listProviders(): ProviderInfo[];
  listTriggers(): string[];
  listPending(limit?: number): ActionRecord[];
  approve(actionId: string): Promise<ActionRecord>;
  reject(actionId: string, reason?: string): ActionRecord;
  close(): void;
}
