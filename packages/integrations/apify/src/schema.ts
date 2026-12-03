import { z } from "zod";

/**
 * Maps arbitrary Apify dataset items onto the canonical `Post`. Every value is a dot-path
 * into an item (e.g. `author.username`), so the same provider serves every Actor that
 * returns social/web content without core changes.
 */
export const ApifyFieldMapSchema = z.object({
  sourceId: z.string().default("id"),
  url: z.string().default("url"),
  text: z.string().default("text"),
  createdAt: z.string().default("createdAt"),
  authorId: z.string().default("author.id"),
  authorHandle: z.string().default("author.username"),
  authorName: z.string().default("author.name"),
  lang: z.string().default("lang"),
  channel: z.string().default("channel"),
  likes: z.string().default("likes"),
  replies: z.string().default("replies"),
  reposts: z.string().default("reposts"),
  score: z.string().default("score"),
});

export const ApifyOptionsSchema = z.object({
  /** Actor id (`username~actor-name`) or task id. */
  actorId: z.string().min(1),
  /** Run an Actor task (`/actor-tasks`) instead of an Actor (`/actors`). */
  task: z.boolean().default(false),
  /** JSON input passed to the run, i.e. the Actor's `INPUT`. */
  input: z.record(z.unknown()).default({}),
  /** Maximum number of dataset items to request (also the default scan `limit`). */
  maxItems: z.number().int().positive().optional(),
  /** Dataset order; `desc` (newest first) is right for most scan workloads. */
  order: z.enum(["asc", "desc"]).default("desc"),
  /** Dot-path mapping from dataset items to the canonical `Post`. */
  map: ApifyFieldMapSchema.default({}),
});

export type ApifyOptions = z.infer<typeof ApifyOptionsSchema>;
export type ApifyFieldMap = z.infer<typeof ApifyFieldMapSchema>;
