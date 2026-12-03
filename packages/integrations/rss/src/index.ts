/**
 * @mcp-trigger-post/rss — RSS/Atom source provider.
 *
 * Poll feeds and normalise their entries onto the canonical `Post` shape. No auth is
 * required, so it is the quickest way to exercise the engine end to end. Enable it with
 * `provider: rss` in `sources:`.
 */

import { rssProvider } from "./provider";

export { rssProvider, RssSource, type RssSourceDeps } from "./provider";
export * from "./schema";
export { entryToPost } from "./map";
export { parseFeed, toPlainText, decodeEntities, type FeedEntry, type ParsedFeed } from "./parse";

export default rssProvider;
