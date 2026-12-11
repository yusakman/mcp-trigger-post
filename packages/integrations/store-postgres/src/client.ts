/**
 * The minimal Postgres surface the driver needs. It is structurally compatible with
 * `pg`'s `Pool`/`Client`, `@neondatabase/serverless`'s `Pool`, and any other driver exposing a
 * `query(text, values)` method — so the package carries **no** database dependency of its own.
 */

export interface QueryResult<R = Record<string, unknown>> {
  rows: R[];
  /** Rows affected by an INSERT/UPDATE/DELETE (node-postgres/Neon provide this). */
  rowCount?: number | null;
}

export interface PostgresClient {
  query<R = Record<string, unknown>>(text: string, params?: unknown[]): Promise<QueryResult<R>>;
  /** Optional: called by `close()` when `closeClient` is set (e.g. `Pool.end`). */
  end?(): Promise<void>;
}

/** Row-level tenant scoping applied to every statement the store issues. */
export interface PostgresTenant {
  /** Column holding the tenant id, e.g. `"workspace_id"`. */
  column: string;
  /** The tenant this store instance is bound to. */
  value: string;
}
