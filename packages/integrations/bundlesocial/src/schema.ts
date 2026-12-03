import { z } from "zod";

/** Networks bundle.social can fan a post out to. */
export const BundleSocialNetworkSchema = z.enum([
  "TIKTOK",
  "YOUTUBE",
  "INSTAGRAM",
  "FACEBOOK",
  "TWITTER",
  "THREADS",
  "LINKEDIN",
  "PINTEREST",
  "REDDIT",
  "MASTODON",
  "DISCORD",
  "SLACK",
  "BLUESKY",
  "GOOGLE_BUSINESS",
  "SNAPCHAT",
]);

export const BundleSocialOptionsSchema = z.object({
  /** Team (workspace) the post belongs to. Required by the API. */
  teamId: z.string().min(1),
  /** Networks to publish to. At least one is required to publish. */
  socialAccountTypes: z.array(BundleSocialNetworkSchema).default([]),
  /** `SCHEDULED` with `postDate: now` publishes immediately; `DRAFT` saves only. */
  status: z.enum(["SCHEDULED", "DRAFT"]).default("SCHEDULED"),
  baseUrl: z.string().url().default("https://api.bundle.social"),
  /** Post title; derived from the text when omitted. */
  title: z.string().min(1).optional(),
  /** Extra per-network fields merged into each network's `data` entry. */
  data: z.record(z.record(z.unknown())).optional(),
});

export type BundleSocialNetwork = z.infer<typeof BundleSocialNetworkSchema>;
export type BundleSocialOptions = z.infer<typeof BundleSocialOptionsSchema>;
