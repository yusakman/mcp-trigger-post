/**
 * @mcp-trigger-post/provider-kit — the shared toolkit every provider is built on.
 *
 * It exists so a new integration is a thin file: `defineProvider()` checks the core
 * contract, `createHttpClient()` handles retries/backoff/timeouts uniformly, and
 * `ProviderError` lets the engine classify failures without knowing the network.
 */

export * from "./errors";
export * from "./http";
export * from "./define-provider";
