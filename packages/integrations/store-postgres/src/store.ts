import { randomUUID } from "node:crypto";
import type {
  ActionRecord,
  ActionStatus,
  ActionUpdate,
  NewAction,
  PublishMode,
  Store,
} from "@mcp-trigger-post/core";
import type { PostgresClient, PostgresTenant } from "./client";
import { migrationStatements, tableNames, type TableNames } from "./schema";

/**
 * Postgres-backed {@link Store} (docs/ARCHITECTURE.md §5). It implements the same asynchronous
 * contract as the built-in SQLite driver, so the engine is unchanged; only the connection and
 * durability differ. Tables are created lazily (idempotent `CREATE TABLE IF NOT EXISTS`).
 *
 * Multi-tenancy: pass a {@link PostgresTenant}. Every statement is then scoped to that tenant and
 * the tenant column participates in the primary/unique keys, so two tenants can never collide or
 * read each other's rows.
 */

export interface PostgresStoreOptions {
  /** A `pg`/Neon `Pool`-like client (`query(text, params)`); the store never owns the connection. */
  client: PostgresClient;
  /** Table-name prefix, e.g. `"trigger_"` → `trigger_actions`. Defaults to `""`. */
  prefix?: string;
  /** Row-level tenant scoping baked into every query. */
  tenant?: PostgresTenant;
  /** Run the `CREATE TABLE`/`CREATE INDEX` statements on first use. Defaults to `true`. */
  migrate?: boolean;
  /** Call `client.end()` from `close()`. Defaults to `false` (the embedder owns the pool). */
  closeClient?: boolean;
}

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

export class PostgresStore implements Store {
  private readonly client: PostgresClient;
  private readonly tenant: PostgresTenant | undefined;
  private readonly shouldMigrate: boolean;
  private readonly closeClient: boolean;
  private readonly tables: TableNames;
  private migration: Promise<void> | undefined;

  constructor(options: PostgresStoreOptions) {
    if (options.client === undefined || typeof options.client.query !== "function") {
      throw new Error(
        "PostgresStore requires a `client` — a pg/Neon Pool-like object exposing query(text, params)",
      );
    }
    this.client = options.client;
    this.tenant = options.tenant;
    this.shouldMigrate = options.migrate ?? true;
    this.closeClient = options.closeClient ?? false;
    this.tables = tableNames(options.prefix ?? "");
  }

  /** Run migrations once if enabled. */
  async migrate(): Promise<void> {
    if (!this.shouldMigrate) return;
    this.migration ??= this.runMigrations();
    return this.migration;
  }

  private async runMigrations(): Promise<void> {
    for (const statement of migrationStatements(this.tables, this.tenant)) {
      await this.client.query(statement);
    }
  }

  /**
   * Build a `WHERE` clause from `conditions` (already carrying their `$n` placeholders), prefixing
   * the tenant predicate when a tenant is configured. Returns `""` when there is nothing to filter.
   */
  private whereClause(params: unknown[], conditions: string[]): string {
    const clauses = [...conditions];
    if (this.tenant !== undefined) {
      clauses.push(`${this.tenant.column} = $${params.push(this.tenant.value)}`);
    }
    return clauses.length > 0 ? ` WHERE ${clauses.join(" AND ")}` : "";
  }

  private tenantColumnKeys(): { columns: string[]; values: unknown[] } {
    return this.tenant === undefined
      ? { columns: [], values: [] }
      : { columns: [this.tenant.column], values: [this.tenant.value] };
  }

  private conflictKeys(base: string[]): string {
    return [...(this.tenant !== undefined ? [this.tenant.column] : []), ...base].join(", ");
  }

  // --- dedup -----------------------------------------------------------------

  async hasSeen(triggerId: string, provider: string, sourceId: string): Promise<boolean> {
    await this.migrate();
    const params: unknown[] = [];
    const where = this.whereClause(params, [
      `trigger_id = $${params.push(triggerId)}`,
      `provider = $${params.push(provider)}`,
      `source_id = $${params.push(sourceId)}`,
    ]);
    const result = await this.client.query(
      `SELECT 1 AS one FROM ${this.tables.postsSeen}${where} LIMIT 1`,
      params,
    );
    return result.rows.length > 0;
  }

  async markSeen(
    triggerId: string,
    provider: string,
    sourceId: string,
    firstSeen?: string,
  ): Promise<boolean> {
    await this.migrate();
    const tenant = this.tenantColumnKeys();
    const columns = [...tenant.columns, "trigger_id", "provider", "source_id", "first_seen"];
    const values = [
      ...tenant.values,
      triggerId,
      provider,
      sourceId,
      firstSeen ?? new Date().toISOString(),
    ];
    const params: unknown[] = [];
    const placeholders = values.map((value) => `$${params.push(value)}`);
    const result = await this.client.query(
      `INSERT INTO ${this.tables.postsSeen} (${columns.join(", ")}) VALUES (${placeholders.join(
        ", ",
      )}) ON CONFLICT (${this.conflictKeys(["trigger_id", "provider", "source_id"])}) DO NOTHING RETURNING 1 AS inserted`,
      params,
    );
    return result.rows.length > 0;
  }

  // --- cursors ---------------------------------------------------------------

  async getCursor(provider: string, sourceName: string): Promise<string | undefined> {
    await this.migrate();
    const params: unknown[] = [];
    const where = this.whereClause(params, [
      `provider = $${params.push(provider)}`,
      `source_name = $${params.push(sourceName)}`,
    ]);
    const result = await this.client.query<{ cursor: string }>(
      `SELECT cursor FROM ${this.tables.cursors}${where} LIMIT 1`,
      params,
    );
    return result.rows[0]?.cursor;
  }

  async setCursor(provider: string, sourceName: string, cursor: string): Promise<void> {
    await this.migrate();
    const tenant = this.tenantColumnKeys();
    const columns = [...tenant.columns, "provider", "source_name", "cursor", "updated_at"];
    const values = [...tenant.values, provider, sourceName, cursor, new Date().toISOString()];
    const params: unknown[] = [];
    const placeholders = values.map((value) => `$${params.push(value)}`);
    await this.client.query(
      `INSERT INTO ${this.tables.cursors} (${columns.join(", ")}) VALUES (${placeholders.join(
        ", ",
      )}) ON CONFLICT (${this.conflictKeys([
        "provider",
        "source_name",
      ])}) DO UPDATE SET cursor = excluded.cursor, updated_at = excluded.updated_at`,
      params,
    );
  }

  // --- actions ---------------------------------------------------------------

  async createAction(action: NewAction): Promise<string> {
    await this.migrate();
    const id = action.id ?? randomUUID();
    const tenant = this.tenantColumnKeys();
    const columns = [
      ...tenant.columns,
      "id",
      "trigger_id",
      "provider",
      "source_id",
      "target_id",
      "mode",
      "status",
      "reply_text",
      "context_json",
      "created_at",
    ];
    const values = [
      ...tenant.values,
      id,
      action.triggerId,
      action.provider,
      action.sourceId,
      action.targetId,
      action.mode,
      action.status ?? "pending",
      action.replyText ?? null,
      action.context === undefined ? null : JSON.stringify(action.context),
      action.createdAt ?? new Date().toISOString(),
    ];
    const params: unknown[] = [];
    const placeholders = values.map((value) => `$${params.push(value)}`);
    const inserted = await this.client.query<{ id: string }>(
      `INSERT INTO ${this.tables.actions} (${columns.join(", ")}) VALUES (${placeholders.join(
        ", ",
      )}) ON CONFLICT (${this.conflictKeys([
        "trigger_id",
        "provider",
        "source_id",
      ])}) DO NOTHING RETURNING id`,
      params,
    );

    const created = inserted.rows[0]?.id;
    if (created !== undefined) return created;

    const existing = await this.findAction(action.triggerId, action.provider, action.sourceId);
    return existing?.id ?? id;
  }

  async getAction(id: string): Promise<ActionRecord | undefined> {
    await this.migrate();
    const params: unknown[] = [];
    const where = this.whereClause(params, [`id = $${params.push(id)}`]);
    const result = await this.client.query<ActionRow>(
      `SELECT * FROM ${this.tables.actions}${where} LIMIT 1`,
      params,
    );
    const row = result.rows[0];
    return row === undefined ? undefined : mapActionRow(row);
  }

  async findAction(
    triggerId: string,
    provider: string,
    sourceId: string,
  ): Promise<ActionRecord | undefined> {
    await this.migrate();
    const params: unknown[] = [];
    const where = this.whereClause(params, [
      `trigger_id = $${params.push(triggerId)}`,
      `provider = $${params.push(provider)}`,
      `source_id = $${params.push(sourceId)}`,
    ]);
    const result = await this.client.query<ActionRow>(
      `SELECT * FROM ${this.tables.actions}${where} LIMIT 1`,
      params,
    );
    const row = result.rows[0];
    return row === undefined ? undefined : mapActionRow(row);
  }

  async listPending(limit = 100): Promise<ActionRecord[]> {
    await this.migrate();
    const params: unknown[] = [];
    const where = this.whereClause(params, [`status = 'pending'`]);
    const result = await this.client.query<ActionRow>(
      `SELECT * FROM ${this.tables.actions}${where} ORDER BY created_at ASC LIMIT $${params.push(
        limit,
      )}`,
      params,
    );
    return result.rows.map(mapActionRow);
  }

  async listActions(
    options: { limit?: number; status?: ActionStatus } = {},
  ): Promise<ActionRecord[]> {
    await this.migrate();
    const params: unknown[] = [];
    const conditions: string[] = [];
    if (options.status !== undefined) conditions.push(`status = $${params.push(options.status)}`);
    const where = this.whereClause(params, conditions);
    const limit = options.limit ?? 100;
    const result = await this.client.query<ActionRow>(
      `SELECT * FROM ${this.tables.actions}${where} ORDER BY created_at DESC LIMIT $${params.push(
        limit,
      )}`,
      params,
    );
    return result.rows.map(mapActionRow);
  }

  async updateAction(id: string, update: ActionUpdate): Promise<void> {
    await this.migrate();
    const params: unknown[] = [];
    const assignments: string[] = [];

    if (update.status !== undefined) assignments.push(`status = $${params.push(update.status)}`);
    if (update.replyText !== undefined) {
      assignments.push(`reply_text = $${params.push(update.replyText)}`);
    }
    if (update.decidedAt !== undefined) {
      assignments.push(`decided_at = $${params.push(update.decidedAt)}`);
    }
    if (update.postedAt !== undefined) {
      assignments.push(`posted_at = $${params.push(update.postedAt)}`);
    }
    if (update.result !== undefined) {
      assignments.push(`result_json = $${params.push(JSON.stringify(update.result))}`);
    }
    if (update.error !== undefined) assignments.push(`error = $${params.push(update.error)}`);

    if (assignments.length === 0) return;

    const where = this.whereClause(params, [`id = $${params.push(id)}`]);
    await this.client.query(
      `UPDATE ${this.tables.actions} SET ${assignments.join(", ")}${where}`,
      params,
    );
  }

  // --- policy bookkeeping ----------------------------------------------------

  async recordRateEvent(triggerId: string, ts?: string): Promise<void> {
    await this.migrate();
    const tenant = this.tenantColumnKeys();
    const columns = [...tenant.columns, "trigger_id", "ts"];
    const values = [...tenant.values, triggerId, ts ?? new Date().toISOString()];
    const params: unknown[] = [];
    const placeholders = values.map((value) => `$${params.push(value)}`);
    await this.client.query(
      `INSERT INTO ${this.tables.rateEvents} (${columns.join(", ")}) VALUES (${placeholders.join(
        ", ",
      )})`,
      params,
    );
  }

  async countRateEvents(triggerId: string, since: string): Promise<number> {
    await this.migrate();
    const params: unknown[] = [];
    const where = this.whereClause(params, [
      `trigger_id = $${params.push(triggerId)}`,
      `ts >= $${params.push(since)}`,
    ]);
    const result = await this.client.query<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM ${this.tables.rateEvents}${where}`,
      params,
    );
    return result.rows[0]?.n ?? 0;
  }

  async getAuthorCooldown(
    triggerId: string,
    provider: string,
    authorId: string,
  ): Promise<string | undefined> {
    await this.migrate();
    const params: unknown[] = [];
    const where = this.whereClause(params, [
      `trigger_id = $${params.push(triggerId)}`,
      `provider = $${params.push(provider)}`,
      `author_id = $${params.push(authorId)}`,
    ]);
    const result = await this.client.query<{ last_action_at: string }>(
      `SELECT last_action_at FROM ${this.tables.authorCooldowns}${where} LIMIT 1`,
      params,
    );
    return result.rows[0]?.last_action_at;
  }

  async setAuthorCooldown(
    triggerId: string,
    provider: string,
    authorId: string,
    at?: string,
  ): Promise<void> {
    await this.migrate();
    const tenant = this.tenantColumnKeys();
    const columns = [...tenant.columns, "trigger_id", "provider", "author_id", "last_action_at"];
    const values = [
      ...tenant.values,
      triggerId,
      provider,
      authorId,
      at ?? new Date().toISOString(),
    ];
    const params: unknown[] = [];
    const placeholders = values.map((value) => `$${params.push(value)}`);
    await this.client.query(
      `INSERT INTO ${this.tables.authorCooldowns} (${columns.join(
        ", ",
      )}) VALUES (${placeholders.join(", ")}) ON CONFLICT (${this.conflictKeys([
        "trigger_id",
        "provider",
        "author_id",
      ])}) DO UPDATE SET last_action_at = excluded.last_action_at`,
      params,
    );
  }

  async close(): Promise<void> {
    if (this.closeClient && this.client.end !== undefined) await this.client.end();
  }
}
