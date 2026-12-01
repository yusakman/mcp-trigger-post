import type { Capability, ProviderModule } from "../types";

/** A serialisable description of a registered provider (surfaced by `list_providers`). */
export interface ProviderInfo {
  id: string;
  kind: ProviderModule["kind"];
  capabilities: Capability[];
}

/** In-memory registry of provider modules available to the engine. */
export class ProviderRegistry {
  private readonly modules = new Map<string, ProviderModule>();

  register(module: ProviderModule): this {
    if (this.modules.has(module.id)) {
      throw new Error(`Provider "${module.id}" is already registered`);
    }
    this.modules.set(module.id, module);
    return this;
  }

  has(id: string): boolean {
    return this.modules.has(id);
  }

  get(id: string): ProviderModule {
    const module = this.modules.get(id);
    if (module === undefined) {
      const known = [...this.modules.keys()].join(", ") || "(none)";
      throw new Error(`Unknown provider "${id}". Registered providers: ${known}`);
    }
    return module;
  }

  ids(): string[] {
    return [...this.modules.keys()];
  }

  list(): ProviderInfo[] {
    return [...this.modules.values()].map((module) => ({
      id: module.id,
      kind: module.kind,
      capabilities: [...module.capabilities],
    }));
  }
}

export function createRegistry(modules: ProviderModule[] = []): ProviderRegistry {
  const registry = new ProviderRegistry();
  for (const module of modules) registry.register(module);
  return registry;
}
