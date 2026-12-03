/**
 * A small, dependency-free reader for RSS 2.0 and Atom feeds.
 *
 * It is deliberately tolerant rather than a full XML parser: it extracts the well-known
 * element names (`item`/`entry`, `title`, `link`, `description`/`content`/`summary`, dates,
 * authors, ids), unwraps CDATA and decodes the common entities. That covers feeds in the
 * wild; anything that needs real XML semantics can swap this module for a proper parser
 * without touching the provider contract.
 */

/** One normalised feed entry, before it is turned into a canonical `Post`. */
export interface FeedEntry {
  id: string;
  title: string;
  url: string;
  text: string;
  date?: string;
  authorName?: string;
  authorId?: string;
}

export interface ParsedFeed {
  title?: string;
  entries: FeedEntry[];
}

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

/** Decode the common XML/HTML entities, plus numeric character references. */
export function decodeEntities(input: string): string {
  return input.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);/g, (match, entity: string) => {
    if (entity.startsWith("#")) {
      const hex = entity[1] === "x" || entity[1] === "X";
      const code = Number.parseInt(hex ? entity.slice(2) : entity.slice(1), hex ? 16 : 10);
      return Number.isFinite(code) ? safeFromCodePoint(code) : match;
    }
    return ENTITIES[entity.toLowerCase()] ?? match;
  });
}

function safeFromCodePoint(code: number): string {
  try {
    return String.fromCodePoint(code);
  } catch {
    return "";
  }
}

/** Unwrap `CDATA` sections so their contents survive tag stripping. */
function unwrapCdata(input: string): string {
  return input.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
}

/** Collapse markup and whitespace into plain text suitable for matching and prompts. */
export function toPlainText(input: string): string {
  return decodeEntities(unwrapCdata(input).replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function elementPattern(tag: string): RegExp {
  const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`<${escaped}\\b[^>]*>([\\s\\S]*?)</${escaped}>`, "gi");
}

function findBlocks(xml: string, tag: string): string[] {
  const pattern = elementPattern(tag);
  const blocks: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(xml)) !== null) blocks.push(match[1] ?? "");
  return blocks;
}

function childText(block: string, tags: string[]): string | undefined {
  for (const tag of tags) {
    const match = elementPattern(tag).exec(block);
    if (match !== null) {
      const value = toPlainText(match[1] ?? "");
      if (value.length > 0) return value;
    }
  }
  return undefined;
}

/** Reads an Atom `<link href="…">`, preferring `rel="alternate"` (or no `rel`). */
function atomLink(block: string): string | undefined {
  const pattern = /<link\b([^>]*?)\/?>/gi;
  let fallback: string | undefined;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(block)) !== null) {
    const attrs = match[1] ?? "";
    const href = /href\s*=\s*["']([^"']*)["']/i.exec(attrs)?.[1];
    if (href === undefined || href === "") continue;
    const rel = /rel\s*=\s*["']([^"']*)["']/i.exec(attrs)?.[1];
    const decoded = decodeEntities(href);
    if (rel === undefined || rel === "alternate") return decoded;
    fallback ??= decoded;
  }
  return fallback;
}

function entryLink(block: string): string | undefined {
  return childText(block, ["link"]) ?? atomLink(block);
}

function entryAuthor(block: string): { authorName?: string; authorId?: string } {
  const creator = childText(block, ["dc:creator"]);
  if (creator !== undefined) return { authorName: creator, authorId: creator };

  const authorBlock = findBlocks(block, "author")[0];
  if (authorBlock !== undefined) {
    const name = childText(authorBlock, ["name"]);
    const email = childText(authorBlock, ["email"]);
    if (name !== undefined && email !== undefined) return { authorName: name, authorId: email };
    const identity = name ?? email;
    if (identity !== undefined) return { authorName: identity, authorId: identity };
  }

  const flat = childText(block, ["author"]);
  if (flat !== undefined) {
    const bracketed = /^(.*?)\s*\((.*)\)\s*$/.exec(flat);
    if (bracketed !== null) {
      const email = (bracketed[1] ?? "").trim();
      const name = (bracketed[2] ?? "").trim();
      return { authorName: name !== "" ? name : email, authorId: email !== "" ? email : name };
    }
    return { authorName: flat, authorId: flat };
  }
  return {};
}

function toIso(value: string | undefined): string | undefined {
  if (value === undefined || value === "") return undefined;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? undefined : new Date(parsed).toISOString();
}

function toEntry(block: string, index: number): FeedEntry {
  const title = childText(block, ["title"]) ?? "";
  const url = entryLink(block) ?? "";
  const body =
    childText(block, ["content:encoded", "content", "description", "summary"]) ?? "";
  const text = [title, body].filter((part) => part.length > 0).join("\n\n");
  const id = childText(block, ["guid", "id", "dc:identifier"]) ?? (url !== "" ? url : `entry-${index}`);
  const author = entryAuthor(block);

  return {
    id,
    title,
    url,
    text: text.length > 0 ? text : title,
    date: toIso(childText(block, ["pubDate", "published", "updated", "dc:date", "date"])),
    ...author,
  };
}

/** Parse an RSS 2.0 or Atom document into normalised {@link FeedEntry}s. */
export function parseFeed(xml: string): ParsedFeed {
  const title = childText(xml, ["title"]);
  let blocks = findBlocks(xml, "item");
  if (blocks.length === 0) blocks = findBlocks(xml, "entry");

  return {
    ...(title !== undefined ? { title } : {}),
    entries: blocks.map((block, index) => toEntry(block, index)),
  };
}
