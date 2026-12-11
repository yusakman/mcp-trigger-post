import { deleteTriggerInFile, upsertTriggerInFile } from "./writer";
import type { TriggerConfig } from "./schema";

/**
 * Where the engine persists trigger CRUD (`upsert_trigger` / `delete_trigger`).
 *
 * The default is a file (`fileConfigPersistence`) so a self-hoster keeps `triggers.yaml` as the
 * source of truth. A hosted backend supplies its own implementation (e.g. rows in a database) via
 * `EngineOptions.persist`, so the engine never assumes a file system.
 */
export interface ConfigPersistence {
  /** Insert or replace a trigger (matched on `name`). */
  upsert(trigger: TriggerConfig): void | Promise<void>;
  /** Remove a trigger by `name`; resolves true when an entry was actually removed. */
  remove(name: string): boolean | Promise<boolean>;
}

/** A {@link ConfigPersistence} backed by a `triggers.yaml`/`.json` file. */
export function fileConfigPersistence(configPath: string): ConfigPersistence {
  return {
    upsert(trigger) {
      upsertTriggerInFile(configPath, trigger);
    },
    remove(name) {
      return deleteTriggerInFile(configPath, name);
    },
  };
}
