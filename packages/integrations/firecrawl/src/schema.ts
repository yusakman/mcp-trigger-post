import { z } from "zod";

/**
 * Options for the Firecrawl source provider.
 *
 * Firecrawl turns any page into clean markdown. The provider reuses it two ways:
 * scrape a fixed watchlist of URLs, or run a web search. Both normalise into the
 * canonical `Post` so the rest of the engine never knows it is talking to the web.
 *
 * ```yaml
 * sources:
 *   pricing-watch:
 *     provider: firecrawl
 *     auth: { apiKey: ${FIRECRAWL_API_KEY} }
 *     options:
 *       scan: scrape
 *       urls: ["https://acme.io/pricing"]
 *
 *   web-buzz:
 *     provider: firecrawl
 *     auth: { apiKey: ${FIRECRAWL_API_KEY} }
 *     options:
 *       scan: search
 *       search: { query: "acme.io", tbs: qdr:w }
 * ```
 */

/** How a scan reads the web. */
export const FirecrawlScanModeSchema = z.enum(["scrape", "search"]);

/** Output formats requested from Firecrawl (a subset of its full list). */
export const FirecrawlFormatSchema = z.enum(["markdown", "html", "links"]);

/** Parameters for the `/v1/search` endpoint. */
export const FirecrawlSearchSchema = z.object({
  query: z.string().min(1),
  /** Max results to request (the API caps this at 100). Falls back to `options.limit`. */
  limit: z.number().int().positive().max(100).optional(),
  /** Time-based filter, e.g. `qdr:d` (past day) or `qdr:w` (past week). */
  tbs: z.string().optional(),
  /** Location hint, e.g. `Germany`. */
  location: z.string().optional(),
});

export const FirecrawlOptionsSchema = z.object({
  /** Read a fixed watchlist (`scrape`) or run a web search (`search`). */
  scan: FirecrawlScanModeSchema.default("scrape"),
  /** Pages to watch; required for `scan: scrape`. */
  urls: z.array(z.string().url()).default([]),
  /** Required for `scan: search`. */
  search: FirecrawlSearchSchema.optional(),
  /** Default result cap (search limit, and the max urls processed per scrape). */
  limit: z.number().int().positive().max(100).default(50),
  /** Formats requested from Firecrawl; `markdown` becomes the post text. */
  formats: z.array(FirecrawlFormatSchema).default(["markdown"]),
  /** Strip nav/footer/boilerplate and keep only the main article content. */
  onlyMainContent: z.boolean().default(true),
  /** API base; override for a self-hosted Firecrawl. */
  baseUrl: z.string().url().default("https://api.firecrawl.dev"),
});

export type FirecrawlScanMode = z.infer<typeof FirecrawlScanModeSchema>;
export type FirecrawlFormat = z.infer<typeof FirecrawlFormatSchema>;
export type FirecrawlSearch = z.infer<typeof FirecrawlSearchSchema>;
export type FirecrawlOptions = z.infer<typeof FirecrawlOptionsSchema>;
