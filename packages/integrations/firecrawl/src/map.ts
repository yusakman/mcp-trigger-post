import { createHash } from "node:crypto";
import type { Post } from "@mcp-trigger-post/core";

/** The metadata block Firecrawl attaches to a scraped page or search result. */
export interface FirecrawlMetadata {
  title?: string;
  description?: string;
  language?: string;
  sourceURL?: string;
  statusCode?: number;
  ogSiteName?: string;
  publishedTime?: string;
  modifiedTime?: string;
  [key: string]: unknown;
}

/** A scraped page (`/v1/scrape` `data`) or a search hit (`/v1/search` `data[]`). */
export interface FirecrawlDocument {
  url?: string;
  title?: string;
  description?: string;
  markdown?: string;
  html?: string;
  metadata?: FirecrawlMetadata;
}

/** Extracts the hostname from a URL, tolerating malformed input. */
export function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

/** A short, stable content fingerprint used to detect page changes. */
export function contentHash(text: string): string {
  return createHash("sha256").update(text).digest("hex").slice(0, 16);
}

export interface MapOptions {
  /**
   * When true the `sourceId` incorporates a hash of the page text, so a *changed* page is
   * treated as a new post by the engine's dedupe. Used for the `scrape` (watchlist) mode;
   * search hits keep a plain URL id so each result is acted on at most once.
   */
  changeAddressed: boolean;
}

/**
 * Normalises a Firecrawl document into a canonical {@link Post}.
 *
 * A page has no "author" in the social sense, so the site's hostname stands in for the
 * author id/handle and the page title (when known) becomes the author name — good enough
 * for author filters and templates, and honest about what the web gives us.
 */
export function firecrawlDocumentToPost(
  doc: FirecrawlDocument,
  now: Date,
  options: MapOptions,
): Post {
  const url = doc.metadata?.sourceURL ?? doc.url ?? "";
  const domain = hostnameOf(url) || "web";
  const text = doc.markdown ?? doc.description ?? doc.title ?? "";
  const title = doc.metadata?.title ?? doc.title;
  const lang = doc.metadata?.language;
  const publishedTime = doc.metadata?.publishedTime ?? doc.metadata?.modifiedTime;

  const hash = contentHash(text);
  const sourceId =
    url === "" ? `page-${hash}` : options.changeAddressed ? `${url}#${hash}` : url;

  return {
    provider: "firecrawl",
    sourceId,
    url,
    author: title !== undefined ? { id: domain, handle: domain, name: title } : { id: domain, handle: domain },
    text,
    createdAt: publishedTime ?? now.toISOString(),
    ...(lang !== undefined ? { lang } : {}),
    context: { channel: domain },
    raw: doc,
  };
}
