/**
 * @mcp-trigger-post/reddit — Reddit provider.
 *
 * Scan subreddit listings or search results, and post self-posts or comments through the
 * OAuth2 API. Scanning needs only an app-only token; posting/commenting needs a user grant
 * (username/password or a refresh token). Enable it with `provider: reddit` in `sources:` /
 * `targets:` (or `providers: ["@mcp-trigger-post/reddit"]` when importing from npm).
 */

import { redditProvider } from "./provider";

export { redditProvider, RedditProvider, type RedditProviderDeps } from "./provider";
export { RedditAuth, type RedditAuthOptions } from "./auth";
export * from "./schema";
export { childToPost, type RedditPostData, type RedditThing } from "./map";

export default redditProvider;
