/**
 * @mcp-trigger-post/providers — the first-party "built-in" provider bundle.
 *
 * Ships the official integrations so they can be used without a separate npm install, while
 * remaining pure plugins: the core never imports this package. Consumers pass these modules
 * to `createRegistry()` or `loadProviderModules({ builtins })`; anything listed in the
 * config's `providers:` still resolves from npm as usual.
 */

import type { ProviderModule } from "@mcp-trigger-post/core";
import { apifyProvider } from "@mcp-trigger-post/apify";
import { blueskyProvider } from "@mcp-trigger-post/bluesky";
import { bundlesocialProvider } from "@mcp-trigger-post/bundlesocial";
import { firecrawlProvider } from "@mcp-trigger-post/firecrawl";
import { redditProvider } from "@mcp-trigger-post/reddit";
import { rssProvider } from "@mcp-trigger-post/rss";

/** Every built-in provider, in the order surfaced by `list_providers`. */
export const builtinProviders: ProviderModule[] = [
  rssProvider,
  apifyProvider,
  firecrawlProvider,
  bundlesocialProvider,
  blueskyProvider,
  redditProvider,
];

/** A lookup keyed by provider id, ready for `loadProviderModules({ builtins })`. */
export const builtinProviderMap: Record<string, ProviderModule> = Object.fromEntries(
  builtinProviders.map((provider) => [provider.id, provider]),
);

export { apifyProvider } from "@mcp-trigger-post/apify";
export { blueskyProvider } from "@mcp-trigger-post/bluesky";
export { bundlesocialProvider } from "@mcp-trigger-post/bundlesocial";
export { firecrawlProvider } from "@mcp-trigger-post/firecrawl";
export { redditProvider } from "@mcp-trigger-post/reddit";
export { rssProvider } from "@mcp-trigger-post/rss";
