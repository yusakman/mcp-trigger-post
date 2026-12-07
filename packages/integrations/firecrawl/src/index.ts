/**
 * @mcp-trigger-post/firecrawl — Firecrawl source provider.
 *
 * Scrape a watchlist of pages or run a web search and map each page onto the canonical
 * `Post`. Enable it with `provider: firecrawl` in `sources:` (or
 * `providers: ["@mcp-trigger-post/firecrawl"]` when importing from npm).
 */

import { firecrawlProvider } from "./provider";

export { firecrawlProvider, FirecrawlSource, type FirecrawlSourceDeps } from "./provider";
export * from "./schema";
export {
  contentHash,
  firecrawlDocumentToPost,
  hostnameOf,
  type FirecrawlDocument,
  type FirecrawlMetadata,
  type MapOptions,
} from "./map";

export default firecrawlProvider;
