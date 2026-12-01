import type { ProviderModule } from "../types";

/**
 * Resolves provider modules by id: built-ins first, then npm packages via dynamic import
 * (docs/ARCHITECTURE.md §7). The importer is injectable so this stays testable without I/O.
 */

export type ModuleImporter = (specifier: string) => Promise<unknown>;

export interface LoadProviderModulesOptions {
  builtins?: Map<string, ProviderModule> | Record<string, ProviderModule>;
  /** Defaults to `(specifier) => import(specifier)`. */
  importer?: ModuleImporter;
}

function toModuleMap(
  source: LoadProviderModulesOptions["builtins"],
): Map<string, ProviderModule> {
  if (source === undefined) return new Map();
  return source instanceof Map ? source : new Map(Object.entries(source));
}

/** Runtime shape-check for an untrusted module export. */
export function isProviderModule(value: unknown): value is ProviderModule {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.id === "string" &&
    (candidate.kind === "source" || candidate.kind === "target" || candidate.kind === "both") &&
    Array.isArray(candidate.capabilities) &&
    typeof candidate.create === "function"
  );
}

function pickModule(loaded: unknown): ProviderModule | undefined {
  if (isProviderModule(loaded)) return loaded;
  if (typeof loaded === "object" && loaded !== null) {
    const record = loaded as Record<string, unknown>;
    for (const candidate of [record.default, record.provider, record.module]) {
      if (isProviderModule(candidate)) return candidate;
    }
  }
  return undefined;
}

export async function loadProviderModules(
  ids: string[],
  options: LoadProviderModulesOptions = {},
): Promise<ProviderModule[]> {
  const builtins = toModuleMap(options.builtins);
  const importer = options.importer ?? ((specifier: string) => import(specifier));

  const modules: ProviderModule[] = [];
  for (const id of ids) {
    const builtin = builtins.get(id);
    if (builtin !== undefined) {
      modules.push(builtin);
      continue;
    }

    const loaded = await importer(id);
    const module = pickModule(loaded);
    if (module === undefined) {
      throw new Error(`Module "${id}" does not export a valid ProviderModule`);
    }
    modules.push(module);
  }
  return modules;
}
