import { randomUUID } from "node:crypto";
import Database from "better-sqlite3";
import type { PublishMode } from "../types";
import type { ActionRecord, ActionStatus, ActionUpdate, NewAction, Store } from "./types";

/**
 * SQLite-backed {@link Store} (docs/ARCHITECTURE.md §5).
 *
 * - WAL + busy timeout make a single file safe for a running worker plus CLI/MCP readers.
 * - Migrations are versioned through `PRAGMA user_version`, applied lazily on startup.
 * - `path: ":memory:"` gives an ephemeral store for tests.
 * - The {@link Store} contract is asynchronous (so Postgres can implement it), but the driver is
 *   synchronous internally: each method performs its write and resolves immediately.
 */

const MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE IF NOT EXISTS posts_seen (
    trigger_id TEXT NOT NULL,
    provider   TEXT NOT NULL,
    source_id  TEXT NOT NULL,
    first_seen TEXT NOT NULL,
    PRIMARY KEY (trigger_id, provider, source_id)
  );

  CREATE TABLE IF NOT EXISTS cursors (
    provider    TEXT NOT NULL,
    source_name TEXT NOT NULL,
    cursor      TEXT NOT NULL,
    updated_at  TEXT NOT NULL,
    PRIMARY KEY (provider, source_name)
  );

  CREATE TABLE IF NOT EXISTS actions (
    id           TEXT PRIMARY KEY,
    trigger_id   TEXT NOT NULL,
    provider     TEXT NOT NULL,
    source_id    TEXT NOT NULL,
    target_id    TEXT NOT NULL,
    mode         TEXT NOT NULL,
    status       TEXT NOT NULL,
    reply_text   TEXT,
    context_json TEXT,
    created_at   TEXT NOT NULL,
    decided_at   TEXT,
    posted_at    TEXT,
    result_json  TEXT,
    error        TEXT,
    UNIQUE (trigger_id, provider, source_id)
  );

  CREATE TABLE IF NOT EXISTS rate_events (
    trigger_id TEXT NOT NULL,
    ts         TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_rate_events_trigger_ts ON rate_events (trigger_id, ts);

  CREATE TABLE IF NOT EXISTS author_cooldowns (
    trigger_id     TEXT NOT NULL,
    provider       TEXT NOT NULL,
    author_id      TEXT NOT NULL,
    last_action_at TEXT NOT NULL,
    PRIMARY KEY (trigger_id, provider, author_id)
  );
  `,
];

interface ActionRow {
  id: string;
  trigger_id: string;
  provider: string;
  source_id: string;
  target_id: string;
  mode: string;
  status: string;
  reply_text: string | null;
  context_json: string | null;
  created_at: string;
  decided_at: string | null;
  posted_at: string | null;
  result_json: string | null;
  error: string | null;
}

interface IdRow {
  id: string;
}

export interface SqliteStoreOptions {
  path?: string;
}

function migrate(db: Database.Database): void {
  const current = db.pragma("user_version", { simple: true }) as number;
  for (let version = current; version < MIGRATIONS.length; version += 1) {
    const sql = MIGRATIONS[version];
    if (sql === undefined) continue;
    db.transaction(() => {
      db.exec(sql);
      db.pragma(`user_version = ${version + 1}`);
    })();
  }
}

function mapActionRow(row: ActionRow): ActionRecord {
  return {
    id: row.id,
    triggerId: row.trigger_id,
    provider: row.provider,
    sourceId: row.source_id,
    targetId: row.target_id,
    mode: row.mode as PublishMode,
    status: row.status as ActionStatus,
    replyText: row.reply_text,
    context: row.context_json === null ? null : JSON.parse(row.context_json),
    createdAt: row.created_at,
    decidedAt: row.decided_at,
    postedAt: row.posted_at,
    result: row.result_json === null ? null : JSON.parse(row.result_json),
    error: row.error,
  };
}

export class SqliteStore implements Store {
  private readonly db: Database.Database;

  constructor(options: SqliteStoreOptions = {}) {
    const path = options.path ?? ":memory:";
    this.db = new Database(path);
    this.db.pragma("busy_timeout = 5000");
    if (path !== ":memory:") this.db.pragma("journal_mode = WAL");
    this.db.pragma("foreign_keys = ON");
    migrate(this.db);
  }

  // --- dedup -----------------------------------------------------------------

  async hasSeen(triggerId: string, provider: string, sourceId: string): Promise<boolean> {
    const row = this.db
      .prepare(
        "SELECT 1 AS one FROM posts_seen WHERE trigger_id = ? AND provider = ? AND source_id = ?",
      )
      .get(triggerId, provider, sourceId);
    return row !== undefined;
  }

  async markSeen(
    triggerId: string,
    provider: string,
    sourceId: string,
    firstSeen?: string,
  ): Promise<boolean> {
    const info = this.db
      .prepare(
        "INSERT OR IGNORE INTO posts_seen (trigger_id, provider, source_id, first_seen) VALUES (?, ?, ?, ?)",
      )
      .run(triggerId, provider, sourceId, firstSeen ?? new Date().toISOString());
    return info.changes > 0;
  }

  // --- cursors ---------------------------------------------------------------

  async getCursor(provider: string, sourceName: string): Promise<string | undefined> {
    const row = this.db
      .prepare("SELECT cursor FROM cursors WHERE provider = ? AND source_name = ?")
      .get(provider, sourceName) as { cursor: string } | undefined;
    return row?.cursor;
  }

  async setCursor(provider: string, sourceName: string, cursor: string): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO cursors (provider, source_name, cursor, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT (provider, source_name)
         DO UPDATE SET cursor = excluded.cursor, updated_at = excluded.updated_at`,
      )
      .run(provider, sourceName, cursor, new Date().toISOString());
  }

  // --- actions ---------------------------------------------------------------

  async createAction(action: NewAction): Promise<string> {
    const id = action.id ?? randomUUID();
    const createdAt = action.createdAt ?? new Date().toISOString();

    const insert = this.db.prepare(
      `INSERT INTO actions
         (id, trigger_id, provider, source_id, target_id, mode, status, reply_text, context_json, created_at)
       VALUES
         (@id, @triggerId, @provider, @sourceId, @targetId, @mode, @status, @replyText, @contextJson, @createdAt)
       ON CONFLICT (trigger_id, provider, source_id) DO NOTHING`,
    );
    const findExisting = this.db.prepare(
      "SELECT id FROM actions WHERE trigger_id = ? AND provider = ? AND source_id = ?",
    );

    return this.db.transaction(() => {
      insert.run({
        id,
        triggerId: action.triggerId,
        provider: action.provider,
        sourceId: action.sourceId,
        targetId: action.targetId,
        mode: action.mode,
        status: action.status ?? "pending",
        replyText: action.replyText ?? null,
        contextJson: action.context === undefined ? null : JSON.stringify(action.context),
        createdAt,
      });

      const row = findExisting.get(
        action.triggerId,
        action.provider,
        action.sourceId,
      ) as IdRow | undefined;
      return row?.id ?? id;
    })();
  }

  async getAction(id: string): Promise<ActionRecord | undefined> {
    const row = this.db.prepare("SELECT * FROM actions WHERE id = ?").get(id) as
      | ActionRow
      | undefined;
    return row === undefined ? undefined : mapActionRow(row);
  }

  async findAction(
    triggerId: string,
    provider: string,
    sourceId: string,
  ): Promise<ActionRecord | undefined> {
    const row = this.db
      .prepare(
        "SELECT * FROM actions WHERE trigger_id = ? AND provider = ? AND source_id = ?",
      )
      .get(triggerId, provider, sourceId) as ActionRow | undefined;
    return row === undefined ? undefined : mapActionRow(row);
  }

  async listPending(limit = 100): Promise<ActionRecord[]> {
    const rows = this.db
      .prepare("SELECT * FROM actions WHERE status = 'pending' ORDER BY created_at ASC LIMIT ?")
      .all(limit) as ActionRow[];
    return rows.map(mapActionRow);
  }

  async listActions(
    options: { limit?: number; status?: ActionStatus } = {},
  ): Promise<ActionRecord[]> {
    const limit = options.limit ?? 100;
    if (options.status !== undefined) {
      const rows = this.db
        .prepare("SELECT * FROM actions WHERE status = ? ORDER BY created_at DESC LIMIT ?")
        .all(options.status, limit) as ActionRow[];
      return rows.map(mapActionRow);
    }
    const rows = this.db
      .prepare("SELECT * FROM actions ORDER BY created_at DESC LIMIT ?")
      .all(limit) as ActionRow[];
    return rows.map(mapActionRow);
  }

  async updateAction(id: string, update: ActionUpdate): Promise<void> {
    const assignments: string[] = [];
    const params: Record<string, unknown> = { id };

    if (update.status !== undefined) {
      assignments.push("status = @status");
      params.status = update.status;
    }
    if (update.replyText !== undefined) {
      assignments.push("reply_text = @replyText");
      params.replyText = update.replyText;
    }
    if (update.decidedAt !== undefined) {
      assignments.push("decided_at = @decidedAt");
      params.decidedAt = update.decidedAt;
    }
    if (update.postedAt !== undefined) {
      assignments.push("posted_at = @postedAt");
      params.postedAt = update.postedAt;
    }
    if (update.result !== undefined) {
      assignments.push("result_json = @resultJson");
      params.resultJson = JSON.stringify(update.result);
    }
    if (update.error !== undefined) {
      assignments.push("error = @error");
      params.error = update.error;
    }

    if (assignments.length === 0) return;
    this.db
      .prepare(`UPDATE actions SET ${assignments.join(", ")} WHERE id = @id`)
      .run(params);
  }

  // --- policy bookkeeping ----------------------------------------------------

  async recordRateEvent(triggerId: string, ts?: string): Promise<void> {
    this.db
      .prepare("INSERT INTO rate_events (trigger_id, ts) VALUES (?, ?)")
      .run(triggerId, ts ?? new Date().toISOString());
  }

  async countRateEvents(triggerId: string, since: string): Promise<number> {
    const row = this.db
      .prepare("SELECT COUNT(*) AS n FROM rate_events WHERE trigger_id = ? AND ts >= ?")
      .get(triggerId, since) as { n: number };
    return row.n;
  }

  async getAuthorCooldown(
    triggerId: string,
    provider: string,
    authorId: string,
  ): Promise<string | undefined> {
    const row = this.db
      .prepare(
        "SELECT last_action_at FROM author_cooldowns WHERE trigger_id = ? AND provider = ? AND author_id = ?",
      )
      .get(triggerId, provider, authorId) as { last_action_at: string } | undefined;
    return row?.last_action_at;
  }

  async setAuthorCooldown(
    triggerId: string,
    provider: string,
    authorId: string,
    at?: string,
  ): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO author_cooldowns (trigger_id, provider, author_id, last_action_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT (trigger_id, provider, author_id)
         DO UPDATE SET last_action_at = excluded.last_action_at`,
      )
      .run(triggerId, provider, authorId, at ?? new Date().toISOString());
  }

  async close(): Promise<void> {
    this.db.close();
  }
}
