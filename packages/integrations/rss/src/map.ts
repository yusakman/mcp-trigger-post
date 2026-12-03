import type { Post } from "@mcp-trigger-post/core";
import type { FeedEntry } from "./parse";

/**
 * Normalise one feed entry into a canonical {@link Post}.
 *
 * `sourceId` is namespaced by the feed URL so the same entry id in two different feeds never
 * collides in the dedup store.
 */
export function entryToPost(entry: FeedEntry, feedUrl: string, feedTitle: string | undefined, now: Date): Post {
  const handle = entry.authorName ?? entry.authorId ?? "unknown";
  const authorId = entry.authorId ?? handle;
  const channel = feedTitle !== undefined && feedTitle.length > 0 ? feedTitle : feedUrl;

  return {
    provider: "rss",
    sourceId: `${feedUrl}#${entry.id}`,
    url: entry.url,
    author: { id: authorId, handle },
    text: entry.text,
    createdAt: entry.date ?? now.toISOString(),
    context: { channel },
    raw: entry,
  };
}
