/**
 * @mcp-trigger-post/bluesky — Bluesky (AT Protocol) provider.
 *
 * Scan public search, an author's feed, your home timeline or your mentions, and publish
 * posts, replies and quotes — all with a single free app password. Enable it with
 * `provider: bluesky` in `sources:` / `targets:` (or `providers: ["@mcp-trigger-post/bluesky"]`
 * when importing from npm).
 */

import { blueskyProvider } from "./provider";

export { blueskyProvider, BlueskyProvider, type BlueskyProviderDeps } from "./provider";
export { BlueskySessionManager, type BlueskySession } from "./session";
export * from "./schema";
export {
  buildPostUri,
  detectFacets,
  extractPostView,
  parseAtUri,
  postUrl,
  postViewToPost,
  rkeyFromUri,
  type BlueskyFacet,
  type BlueskyPostView,
  type StrongRef,
} from "./map";

export default blueskyProvider;
