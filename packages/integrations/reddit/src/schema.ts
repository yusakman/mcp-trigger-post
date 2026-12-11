import { z } from "zod";

/**
 * Options for the Reddit provider.
 *
 * Reddit uses OAuth2: `client_credentials` (app-only) is enough to *scan* public
 * subreddits, while `password` / `refresh_token` grants are required to *post* or *comment*.
 *
 * ```yaml
 * sources:
 *   reddit-mentions:
 *     provider: reddit
 *     auth: { clientId: ${REDDIT_CLIENT_ID}, clientSecret: ${REDDIT_CLIENT_SECRET} }
 *     options: { search: { query: "acme" } }
 * targets:
 *   my-reddit:
 *     provider: reddit
 *     auth:
 *       clientId: ${REDDIT_CLIENT_ID}
 *       clientSecret: ${REDDIT_CLIENT_SECRET}
 *       username: ${REDDIT_USERNAME}
 *       password: ${REDDIT_PASSWORD}
 *     options: { subreddit: my_subreddit }
 * ```
 */

export const RedditListingSortSchema = z.enum(["new", "hot", "top", "rising"]);
export const RedditSearchSortSchema = z.enum(["relevance", "hot", "top", "new", "comments"]);
export const RedditTimeSchema = z.enum(["hour", "day", "week", "month", "year", "all"]);

/** Parameters for `GET /search` (or `/r/<sub>/search`). */
export const RedditSearchSchema = z.object({
  query: z.string().min(1),
  sort: RedditSearchSortSchema.default("new"),
  time: RedditTimeSchema.default("week"),
});

export const RedditOptionsSchema = z.object({
  /** Subreddits to read while scanning (joined with `+` for multi-subreddit listings). */
  subreddits: z.array(z.string().min(1)).default([]),
  /** When set, scan uses search instead of a subreddit listing. */
  search: RedditSearchSchema.optional(),
  /** Listing sort for subreddit scans. */
  sort: RedditListingSortSchema.default("new"),
  /** Max items per scan (Reddit caps listings at 100). */
  limit: z.number().int().positive().max(100).default(50),
  /** Subreddit used by `post` mode; falls back to `subreddits[0]`. */
  subreddit: z.string().min(1).optional(),
  /** OAuth API host. */
  baseUrl: z.string().url().default("https://oauth.reddit.com"),
  /** OAuth token endpoint. */
  tokenUrl: z.string().url().default("https://www.reddit.com/api/v1/access_token"),
  /** Reddit requires a descriptive, unique User-Agent. */
  userAgent: z
    .string()
    .min(1)
    .default("mcp-trigger-post/0.0.0 (+https://github.com/yusakman/mcp-trigger-post)"),
});

export type RedditListingSort = z.infer<typeof RedditListingSortSchema>;
export type RedditSearch = z.infer<typeof RedditSearchSchema>;
export type RedditOptions = z.infer<typeof RedditOptionsSchema>;
