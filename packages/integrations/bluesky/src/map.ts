import type { Post } from "@mcp-trigger-post/core";

/** A Bluesky strong reference (`com.atproto.repo.strongRef`). */
export interface StrongRef {
  uri: string;
  cid: string;
}

/** The `app.bsky.feed.defs#postView` subset this provider reads. */
export interface BlueskyPostView {
  uri: string;
  cid: string;
  author: { did: string; handle: string; displayName?: string };
  record: {
    text?: string;
    createdAt?: string;
    langs?: string[];
    reply?: { parent?: StrongRef; root?: StrongRef };
  };
  likeCount?: number;
  replyCount?: number;
  repostCount?: number;
  indexedAt?: string;
}

/** One facet feature (link / mention / tag). */
export interface BlueskyFacetFeature {
  $type: string;
  [key: string]: unknown;
}

/** A `app.bsky.richtext.facet` with UTF-8 byte offsets into the post text. */
export interface BlueskyFacet {
  index: { byteStart: number; byteEnd: number };
  features: BlueskyFacetFeature[];
}

const POST_COLLECTION = "app.bsky.feed.post";

/** `at://did:plc:xxx/app.bsky.feed.post/3k...` → `3k...`. */
export function rkeyFromUri(uri: string): string {
  const parts = uri.split("/");
  return parts[parts.length - 1] ?? "";
}

/** Splits an AT URI into its repo (DID) and rkey. */
export function parseAtUri(uri: string): { did: string; rkey: string } {
  const match = /^at:\/\/([^/]+)\/[^/]+\/([^/]+)$/.exec(uri);
  if (match === null || match[1] === undefined || match[2] === undefined) {
    throw new Error(`Not a valid AT URI: "${uri}"`);
  }
  return { did: match[1], rkey: match[2] };
}

/** Builds a canonical AT URI from a repo DID and record key. */
export function buildPostUri(did: string, rkey: string): string {
  return `at://${did}/${POST_COLLECTION}/${rkey}`;
}

/** Public web URL for a post; takes the author handle because the API only gives a DID. */
export function postUrl(uri: string, handle: string): string {
  return `https://bsky.app/profile/${handle}/post/${rkeyFromUri(uri)}`;
}

/** Reads the post out of a feed entry, which is either `{ post }` or a bare post view. */
export function extractPostView(entry: unknown): BlueskyPostView | undefined {
  if (typeof entry !== "object" || entry === null) return undefined;
  const record = entry as Record<string, unknown>;
  const candidate = "post" in record ? record["post"] : entry;
  if (typeof candidate !== "object" || candidate === null) return undefined;
  const view = candidate as Record<string, unknown>;
  return typeof view["uri"] === "string" && typeof view["cid"] === "string"
    ? (candidate as BlueskyPostView)
    : undefined;
}

/** Normalises one `postView` into a canonical {@link Post}. */
export function postViewToPost(view: BlueskyPostView, now: Date): Post {
  const langs = view.record.langs ?? [];
  const metrics = {
    likes: view.likeCount,
    replies: view.replyCount,
    reposts: view.repostCount,
  };
  const hasMetrics = Object.values(metrics).some((value) => value !== undefined);

  return {
    provider: "bluesky",
    sourceId: view.uri,
    url: postUrl(view.uri, view.author.handle),
    author: {
      id: view.author.did,
      handle: view.author.handle,
      ...(view.author.displayName !== undefined ? { name: view.author.displayName } : {}),
    },
    text: view.record.text ?? "",
    createdAt: view.record.createdAt ?? view.indexedAt ?? now.toISOString(),
    ...(langs[0] !== undefined ? { lang: langs[0] } : {}),
    ...(hasMetrics ? { metrics } : {}),
    context: { channel: view.author.handle, threadId: view.uri },
    raw: view,
  };
}

const encoder = new TextEncoder();
const URL_PATTERN = /https?:\/\/[^\s<>"']+/g;
const TRAILING_PUNCTUATION = /[.,;:!?)\]}'"]+$/;

function byteLength(value: string): number {
  return encoder.encode(value).length;
}

/**
 * Detects link facets so URLs in generated replies become clickable.
 *
 * Only link facets are produced: mention facets need a handle→DID resolution and hashtag
 * facets are cosmetic, so both are left as plain text to keep the provider thin. Offsets
 * are UTF-8 byte offsets, as the AT Protocol requires.
 */
export function detectFacets(text: string): BlueskyFacet[] {
  const facets: BlueskyFacet[] = [];
  for (const match of text.matchAll(URL_PATTERN)) {
    const raw = match[0];
    const uri = raw.replace(TRAILING_PUNCTUATION, "");
    if (uri.length === 0) continue;
    const charStart = match.index;
    const charEnd = charStart + uri.length;
    facets.push({
      index: {
        byteStart: byteLength(text.slice(0, charStart)),
        byteEnd: byteLength(text.slice(0, charEnd)),
      },
      features: [{ $type: "app.bsky.richtext.facet#link", uri }],
    });
  }
  return facets;
}
