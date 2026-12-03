import type { ProviderModule } from "@mcp-trigger-post/core";
import { ProviderError } from "./errors";

/**
 * Identity helper that type-checks a provider module against the core contract while
 * preserving the options type. Keeps provider files declarative and readable.
 */
export function defineProvider<Opts>(module: ProviderModule<Opts>): ProviderModule<Opts> {
  return module;
}

/** Reads a required auth value, throwing a {@link ProviderError} when it is missing. */
export function requiredAuth(auth: Record<string, string>, key: string, provider: string): string {
  const value = auth[key];
  if (value === undefined || value.trim() === "") {
    throw new ProviderError({ provider, message: `Missing required auth field "${key}"` });
  }
  return value;
}
