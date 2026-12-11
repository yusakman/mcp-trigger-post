import { describe, expect, it } from "vitest";
import { createStore, hasStoreDriver, listStoreDrivers, registerStoreDriver } from "./driver";
import { SqliteStore } from "./sqlite";
import type { Store } from "./types";

function fakeStore(): Store {
  const empty = async (): Promise<never[]> => [];
  return {
    hasSeen: async () => false,
    markSeen: async () => true,
    getCursor: async () => undefined,
    setCursor: async () => {},
    createAction: async () => "id",
    getAction: async () => undefined,
    findAction: async () => undefined,
    listPending: empty,
    listActions: empty,
    updateAction: async () => {},
    recordRateEvent: async () => {},
    countRateEvents: async () => 0,
    getAuthorCooldown: async () => undefined,
    setAuthorCooldown: async () => {},
    close: async () => {},
  };
}

describe("createStore", () => {
  it("defaults to the built-in sqlite driver", async () => {
    const store = createStore({ path: ":memory:" });
    expect(store).toBeInstanceOf(SqliteStore);
    await store.close();
  });

  it("explains how to enable an unregistered driver", () => {
    expect(() => createStore({ driver: "postgres" })).toThrow(/Unknown store driver "postgres"/);
    expect(() => createStore({ driver: "postgres" })).toThrow(/store-postgres/);
  });

  it("selects a registered driver", async () => {
    const created = fakeStore();
    registerStoreDriver("postgres", () => created);
    expect(hasStoreDriver("postgres")).toBe(true);
    expect(listStoreDrivers()).toContain("postgres");
    expect(createStore({ driver: "postgres" })).toBe(created);
  });
});
