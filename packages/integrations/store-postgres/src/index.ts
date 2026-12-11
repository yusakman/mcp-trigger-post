/**
 * @mcp-trigger-post/store-postgres — Postgres {@link Store} driver.
 *
 * Importing this module registers the `postgres` driver with `createStore`, so a hosted
 * deployment can do `createStore({ driver: "postgres", client })` while a self-hoster keeps the
 * built-in sqlite driver and never pulls this package.
 */

import { registerStoreDriver, type CreateStoreOptions } from "@mcp-trigger-post/core";
import { PostgresStore, type PostgresStoreOptions } from "./store";

export { PostgresStore, type PostgresStoreOptions } from "./store";
export type { PostgresClient, PostgresTenant, QueryResult } from "./client";
export { tableNames, migrationStatements, type TableNames } from "./schema";

export const POSTGRES_STORE_DRIVER = "postgres" as const;

/** Build a store directly (bypassing the registry). */
export function createPostgresStore(options: PostgresStoreOptions): PostgresStore {
  return new PostgresStore(options);
}

let registered = false;

/** Register the `postgres` driver with the core store factory. Idempotent. */
export function registerPostgresStoreDriver(): void {
  if (registered) return;
  registerStoreDriver(POSTGRES_STORE_DRIVER, (options: CreateStoreOptions) =>
    new PostgresStore(options as unknown as PostgresStoreOptions),
  );
  registered = true;
}

// Auto-register on import so `createStore({ driver: "postgres" })` works out of the box.
registerPostgresStoreDriver();

export default PostgresStore;
