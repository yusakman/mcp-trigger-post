import type { Post } from "@mcp-trigger-post/core";

/** A Reddit listing child (`kind` + `data`). */
export interface RedditThing {
  kind?: string;
  data?: RedditPostData;
}

/** The `data` payload of a `t3` (link/self post) thing. */
export interface RedditPostData {
  id?: string;
  /** Fullname, e.g. `t3_abc123`. */
  name?: string;
  permalink?: string;
  url?: string;
  author?: string;
  author_fullname?: string;
  title?: string;
  selftext?: string;
  created_utc?: number;
  subreddit?: string;
  score?: number;
  ups?: number;
  num_comments?: number;
}

const REDDIT_BASE = "https://www.reddit.com";

/**
 * Normalises one Reddit listing child into a canonical {@link Post}.
 *
 * `sourceId` is the thing's **fullname** (`t3_…`), which is exactly what the comment API
 * needs as `thing_id`, so a later reply can post straight back to the matched submission.
 * Non-submission children (comments, `t1_…`) are skipped.
 */
export function childToPost(child: RedditThing, now: Date): Post | undefined {
  const data = child.data;
  if (child.kind !== "t3" || data === undefined) return undefined;

  const id = data.id ?? (typeof data.name === "string" ? data.name.replace(/^t3_/, "") : undefined);
  const fullname = data.name ?? (id !== undefined ? `t3_${id}` : undefined);
  if (fullname === undefined) return undefined;

  const text = [data.title, data.selftext]
    .filter((value): value is string => typeof value === "string" && value.trim() !== "")
    .join("\n\n");

  const author = data.author ?? "unknown";
  const metrics = { likes: data.ups, replies: data.num_comments, score: data.score };
  const hasMetrics = Object.values(metrics).some((value) => value !== undefined);

  const url = data.permalink !== undefined ? `${REDDIT_BASE}${data.permalink}` : (data.url ?? "");

  return {
    provider: "reddit",
    sourceId: fullname,
    url,
    author: { id: data.author_fullname ?? author, handle: author },
    text,
    createdAt:
      data.created_utc !== undefined ? new Date(data.created_utc * 1000).toISOString() : now.toISOString(),
    ...(hasMetrics ? { metrics } : {}),
    context: { ...(data.subreddit !== undefined ? { channel: data.subreddit } : {}), ...(id !== undefined ? { threadId: id } : {}) },
    raw: child,
  };
}
