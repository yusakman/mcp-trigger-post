import type { PostgresTenant } from "./client";

/**
 * Table layout (docs/ARCHITECTURE.md §5). Names mirror the SQLite driver 1:1 so the same engine
 * semantics apply; a `prefix` lets a host namespace them (e.g. `trigger_` →
 * `trigger_actions`, matching the Ngepost Trigger Cloud schema). When a `tenant` is configured
 * every table gains the tenant column and it is folded into the relevant keys, so a query for one
 * tenant can never read another's rows.
 */

export interface TableNames {
  postsSeen: string;
  cursors: string;
  actions: string;
  rateEvents: string;
  authorCooldowns: string;
}

export function tableNames(prefix = ""): TableNames {
  return {
    postsSeen: `${prefix}posts_seen`,
    cursors: `${prefix}cursors`,
    actions: `${prefix}actions`,
    rateEvents: `${prefix}rate_events`,
    authorCooldowns: `${prefix}author_cooldowns`,
  };
}

/** The `CREATE TABLE`/`CREATE INDEX` statements, idempotent so they can run on every boot. */
export function migrationStatements(tables: TableNames, tenant?: PostgresTenant): string[] {
  const col = tenant !== undefined ? `\n  ${tenant.column} TEXT NOT NULL,` : "";
  const keys = tenant !== undefined ? `${tenant.column}, ` : "";

  return [
    `CREATE TABLE IF NOT EXISTS ${tables.postsSeen} (${col}
  trigger_id TEXT NOT NULL,
  provider   TEXT NOT NULL,
  source_id  TEXT NOT NULL,
  first_seen TEXT NOT NULL,
  PRIMARY KEY (${keys}trigger_id, provider, source_id)
)`,
    `CREATE TABLE IF NOT EXISTS ${tables.cursors} (${col}
  provider    TEXT NOT NULL,
  source_name TEXT NOT NULL,
  cursor      TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  PRIMARY KEY (${keys}provider, source_name)
)`,
    `CREATE TABLE IF NOT EXISTS ${tables.actions} (
  id           TEXT PRIMARY KEY,${col}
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
  UNIQUE (${keys}trigger_id, provider, source_id)
)`,
    `CREATE TABLE IF NOT EXISTS ${tables.rateEvents} (${col}
  trigger_id TEXT NOT NULL,
  ts         TEXT NOT NULL
)`,
    `CREATE INDEX IF NOT EXISTS ${tables.rateEvents}_trigger_ts_idx ON ${tables.rateEvents} (${keys}trigger_id, ts)`,
    `CREATE TABLE IF NOT EXISTS ${tables.authorCooldowns} (${col}
  trigger_id     TEXT NOT NULL,
  provider       TEXT NOT NULL,
  author_id      TEXT NOT NULL,
  last_action_at TEXT NOT NULL,
  PRIMARY KEY (${keys}trigger_id, provider, author_id)
)`,
  ];
}
