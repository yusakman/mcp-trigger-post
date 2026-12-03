import { z } from "zod";

/**
 * Options for the RSS/Atom source provider.
 *
 * Feed scanning needs no auth, which makes this the reference integration to try first:
 *
 * ```yaml
 * sources:
 *   blogs:
 *     provider: rss
 *     options: { feeds: ["https://news.ycombinator.com/rss"] }
 * ```
 */
export const RssOptionsSchema = z.object({
  /** Feed URLs to poll (RSS 2.0 or Atom). At least one is required. */
  feeds: z.array(z.string().url()).min(1),
  /** Sent as the `User-Agent` header; some feeds reject the default. */
  userAgent: z.string().optional(),
  /** Cap on the total number of entries returned per scan (across all feeds). */
  maxItems: z.number().int().positive().optional(),
});

export type RssOptions = z.infer<typeof RssOptionsSchema>;
