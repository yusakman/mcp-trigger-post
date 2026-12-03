import type { PublishMode } from "../types";

/**
 * Store contract + records (docs/ARCHITECTURE.md §5). The engine depends on this interface,
 * never on a concrete database, so Postgres/Redis adapters can be added later.
 */

export type ActionStatus =
  | "pending"
  | "approved"
  | "posted"
  | "rejected"
  | "failed"
  | "skipped"
  | "blocked";

export interface ActionRecord {
  id: string;
  triggerId: string;
  provider: string;
  sourceId: string;
  targetId: string;
  mode: PublishMode;
  status: ActionStatus;
  replyText: string | null;
  context: unknown;
  createdAt: string;
  decidedAt: string | null;
  postedAt: string | null;
  result: unknown;
  error: string | null;
}

export interface NewAction {
  triggerId: string;
  provider: string;
  sourceId: string;
  targetId: string;
  mode: PublishMode;
  status?: ActionStatus;
  replyText?: string | null;
  context?: unknown;
  id?: string;
  createdAt?: string;
}

export interface ActionUpdate {
  status?: ActionStatus;
  replyText?: string | null;
  decidedAt?: string | null;
  postedAt?: string | null;
  result?: unknown;
  error?: string | null;
}

export interface Store {
  // --- dedup -----------------------------------------------------------------
  hasSeen(triggerId: string, provider: string, sourceId: string): boolean;
  /** Returns true when the post was newly recorded (i.e. not seen before). */
  markSeen(triggerId: string, provider: string, sourceId: string, firstSeen?: string): boolean;

  // --- scan cursors ----------------------------------------------------------
  getCursor(provider: string, sourceName: string): string | undefined;
  setCursor(provider: string, sourceName: string, cursor: string): void;

  // --- actions (idempotent per trigger+provider+sourceId) --------------------
  createAction(action: NewAction): string;
  getAction(id: string): ActionRecord | undefined;
  /** Look up the unique action for a (trigger, provider, source) triple. */
  findAction(triggerId: string, provider: string, sourceId: string): ActionRecord | undefined;
  listPending(limit?: number): ActionRecord[];
  /** List actions, newest first, optionally filtered by status. */
  listActions(options?: { limit?: number; status?: ActionStatus }): ActionRecord[];
  updateAction(id: string, update: ActionUpdate): void;

  // --- policy bookkeeping ----------------------------------------------------
  recordRateEvent(triggerId: string, ts?: string): void;
  countRateEvents(triggerId: string, since: string): number;
  getAuthorCooldown(triggerId: string, provider: string, authorId: string): string | undefined;
  setAuthorCooldown(triggerId: string, provider: string, authorId: string, at?: string): void;

  close(): void;
}
