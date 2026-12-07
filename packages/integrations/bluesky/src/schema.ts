import { z } from "zod";

/**
 * Options for the Bluesky (AT Protocol) provider.
 *
 * Bluesky is one of the friendliest networks to automate: a free app password is all
 * the auth there is (no OAuth dance), and the same credential both scans and posts.
 *
 * ```yaml
 * sources:
 *   bsky-mentions:
 *     provider: bluesky
 *     auth: { identifier: ${BSKY_HANDLE}, password: ${BSKY_APP_PASSWORD} }
 *     options: { scan: search, search: { query: "acme.io" } }
 * targets:
 *   my-bsky:
 *     provider: bluesky
 *     auth: { identifier: ${BSKY_HANDLE}, password: ${BSKY_APP_PASSWORD} }
 * ```
 */

/** Which feed a scan reads from. */
export const BlueskyScanModeSchema = z.enum(["search", "author", "timeline", "mentions"]);

/** Parameters for `app.bsky.feed.searchPosts`. */
export const BlueskySearchSchema = z.object({
  query: z.string().min(1),
  sort: z.enum(["latest", "top"]).default("latest"),
  /** ISO-639-1 language filter, e.g. `en`. */
  lang: z.string().min(2).optional(),
  /** Inclusive lower bound (ISO date) on the post timestamp. */
  since: z.string().optional(),
  /** Exclusive upper bound (ISO date) on the post timestamp. */
  until: z.string().optional(),
});

/** `app.bsky.feed.getAuthorFeed` filter values. */
export const BlueskyAuthorFeedFilterSchema = z.enum([
  "posts_with_replies",
  "posts_no_replies",
  "posts_with_media",
  "posts_and_author_threads",
]);

export const BlueskyOptionsSchema = z.object({
  /** Feed to read while scanning. */
  scan: BlueskyScanModeSchema.default("search"),
  /** Required for `scan: search`. */
  search: BlueskySearchSchema.optional(),
  /** Required for `scan: author` (a handle or DID). */
  actor: z.string().optional(),
  /** Author-feed filter; only used when `scan: author`. */
  filter: BlueskyAuthorFeedFilterSchema.default("posts_no_replies"),
  /** Max items per scan (the API caps this at 100). */
  limit: z.number().int().positive().max(100).default(50),
  /** Personal Data Server; the write endpoint and session host. */
  pdsUrl: z.string().url().default("https://bsky.social"),
  /** Public AppView; used for public read/search endpoints. */
  appviewUrl: z.string().url().default("https://public.api.bsky.app"),
  /** Languages tagged on posts this target creates. */
  langs: z.array(z.string().min(2)).default([]),
});

export type BlueskyScanMode = z.infer<typeof BlueskyScanModeSchema>;
export type BlueskySearch = z.infer<typeof BlueskySearchSchema>;
export type BlueskyOptions = z.infer<typeof BlueskyOptionsSchema>;
