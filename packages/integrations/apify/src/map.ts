import type { Post } from "@mcp-trigger-post/core";
import type { ApifyFieldMap } from "./schema";

function getPath(source: unknown, path: string): unknown {
  if (path === "") return undefined;
  let current: unknown = source;
  for (const segment of path.split(".")) {
    if (typeof current !== "object" || current === null) return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

function asString(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return undefined;
}

function asNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

/** Normalises one Apify dataset item into a canonical {@link Post}. */
export function itemToPost(item: unknown, index: number, map: ApifyFieldMap, now: Date): Post {
  const sourceId = asString(getPath(item, map.sourceId)) ?? `item-${index}`;
  const handle =
    asString(getPath(item, map.authorHandle)) ?? asString(getPath(item, map.authorId)) ?? "unknown";
  const authorId = asString(getPath(item, map.authorId)) ?? handle;
  const authorName = asString(getPath(item, map.authorName));
  const lang = asString(getPath(item, map.lang));
  const channel = asString(getPath(item, map.channel));

  const metrics = {
    likes: asNumber(getPath(item, map.likes)),
    replies: asNumber(getPath(item, map.replies)),
    reposts: asNumber(getPath(item, map.reposts)),
    score: asNumber(getPath(item, map.score)),
  };
  const hasMetrics = Object.values(metrics).some((value) => value !== undefined);

  return {
    provider: "apify",
    sourceId,
    url: asString(getPath(item, map.url)) ?? "",
    author: authorName !== undefined ? { id: authorId, handle, name: authorName } : { id: authorId, handle },
    text: asString(getPath(item, map.text)) ?? "",
    createdAt: asString(getPath(item, map.createdAt)) ?? now.toISOString(),
    ...(lang !== undefined ? { lang } : {}),
    ...(hasMetrics ? { metrics } : {}),
    ...(channel !== undefined ? { context: { channel } } : {}),
    raw: item,
  };
}
