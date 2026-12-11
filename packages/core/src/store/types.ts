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

/**
 * The storage contract. Every method is asynchronous so the same interface serves both a
 * synchronous SQLite file (which simply returns already-resolved values) and a networked
 * Postgres database (`@mcp-trigger-post/store-postgres`). See docs/ARCHITECTURE.md §5.
 */
export interface Store {
  // --- dedup -----------------------------------------------------------------
  hasSeen(triggerId: string, provider: string, sourceId: string): Promise<boolean>;
  /** Resolves true when the post was newly recorded (i.e. not seen before). */
  markSeen(
    triggerId: string,
    provider: string,
    sourceId: string,
    firstSeen?: string,
  ): Promise<boolean>;

  // --- scan cursors ----------------------------------------------------------
  getCursor(provider: string, sourceName: string): Promise<string | undefined>;
  setCursor(provider: string, sourceName: string, cursor: string): Promise<void>;

  // --- actions (idempotent per trigger+provider+sourceId) --------------------
  createAction(action: NewAction): Promise<string>;
  getAction(id: string): Promise<ActionRecord | undefined>;
  /** Look up the unique action for a (trigger, provider, source) triple. */
  findAction(
    triggerId: string,
    provider: string,
    sourceId: string,
  ): Promise<ActionRecord | undefined>;
  listPending(limit?: number): Promise<ActionRecord[]>;
  /** List actions, newest first, optionally filtered by status. */
  listActions(options?: { limit?: number; status?: ActionStatus }): Promise<ActionRecord[]>;
  updateAction(id: string, update: ActionUpdate): Promise<void>;

  // --- policy bookkeeping ----------------------------------------------------
  recordRateEvent(triggerId: string, ts?: string): Promise<void>;
  countRateEvents(triggerId: string, since: string): Promise<number>;
  getAuthorCooldown(
    triggerId: string,
    provider: string,
    authorId: string,
  ): Promise<string | undefined>;
  setAuthorCooldown(
    triggerId: string,
    provider: string,
    authorId: string,
    at?: string,
  ): Promise<void>;

  close(): Promise<void>;
}
