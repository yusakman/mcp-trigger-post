import { SqliteStore } from "./sqlite";
import type { Store } from "./types";

/**
 * Storage-driver selection (docs/ARCHITECTURE.md §5). The engine never imports a concrete
 * database: `createStore` looks the driver up in a registry and instantiates it.
 *
 * The `sqlite` driver is built in. Networked drivers live in their own packages
 * (e.g. `@mcp-trigger-post/store-postgres`) and register themselves via
 * {@link registerStoreDriver} — so a self-hoster carries no Postgres dependency and a hosted
 * deployment simply imports the driver it needs.
 */

export type StoreDriver = "sqlite" | "postgres";

export interface CreateStoreOptions {
  /** Storage driver to instantiate. Defaults to `"sqlite"`. */
  driver?: StoreDriver;
  /** Filesystem path for the sqlite driver (`":memory:"` for an ephemeral store). */
  path?: string;
  /**
   * Driver-specific options forwarded to the registered factory (for example a Postgres
   * `client`, a table `prefix`, or tenant scoping). Ignored by the sqlite driver.
   */
  [key: string]: unknown;
}

export type StoreFactory = (options: CreateStoreOptions) => Store;

const factories = new Map<StoreDriver, StoreFactory>();

factories.set("sqlite", (options) => {
  const path = typeof options.path === "string" ? options.path : undefined;
  return new SqliteStore(path !== undefined ? { path } : {});
});

/** Register (or replace) the factory used to build a driver. */
export function registerStoreDriver(driver: StoreDriver, factory: StoreFactory): void {
  factories.set(driver, factory);
}

export function hasStoreDriver(driver: StoreDriver): boolean {
  return factories.has(driver);
}

export function listStoreDrivers(): StoreDriver[] {
  return [...factories.keys()];
}

/** Instantiate the store for `options.driver`, defaulting to the built-in sqlite driver. */
export function createStore(options: CreateStoreOptions = {}): Store {
  const driver = options.driver ?? "sqlite";
  const factory = factories.get(driver);
  if (factory === undefined) {
    const known = listStoreDrivers().join(", ") || "(none)";
    throw new Error(
      `Unknown store driver "${driver}". Registered drivers: ${known}. ` +
        `Import the driver package (e.g. @mcp-trigger-post/store-postgres) to register it.`,
    );
  }
  return factory(options);
}
