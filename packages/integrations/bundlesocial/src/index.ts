/**
 * @mcp-trigger-post/bundlesocial — bundle.social target provider.
 *
 * Fans a single post out to many networks with one request. Enable it with
 * `provider: bundlesocial` in `targets:` (or `providers: ["@mcp-trigger-post/bundlesocial"]`
 * when importing from npm).
 */

import { bundlesocialProvider } from "./provider";

export { bundlesocialProvider, BundleSocialTarget, type BundleSocialTargetDeps } from "./provider";
export * from "./schema";

export default bundlesocialProvider;
