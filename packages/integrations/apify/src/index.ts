/**
 * @mcp-trigger-post/apify — Apify source provider.
 *
 * Run an Actor/task and map its dataset items onto the canonical `Post` shape. Enable it
 * with `provider: apify` in `sources:` (or `providers: ["@mcp-trigger-post/apify"]` when
 * importing from npm).
 */

import { apifyProvider } from "./provider";

export { apifyProvider, ApifySource, type ApifySourceDeps } from "./provider";
export * from "./schema";
export { itemToPost } from "./map";

export default apifyProvider;
