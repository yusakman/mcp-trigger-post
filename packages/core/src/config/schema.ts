import { z } from "zod";

/**
 * The v1 config schema (docs/ROADMAP.md §6). Zod validates structure and applies defaults;
 * the loader (see ./loader.ts) parses YAML/JSON and interpolates `${VAR}` first.
 */

export const CAPABILITIES = ["scan", "post", "reply", "quote", "comment", "dm", "repost"] as const;
export const CapabilitySchema = z.enum(CAPABILITIES);

export const PublishModeSchema = z.enum(["reply", "post", "quote", "comment", "dm", "repost"]);
export const ApprovalModeSchema = z.enum(["approval", "auto"]);

export const RateLimitSchema = z.object({
  maxPerHour: z.number().int().positive().optional(),
  maxPerDay: z.number().int().positive().optional(),
});

export const PolicySchema = z.object({
  mode: ApprovalModeSchema.default("approval"),
  rateLimit: RateLimitSchema.optional(),
  /** Duration string, e.g. "7d". */
  cooldownPerAuthor: z.string().optional(),
  blockIf: z.array(z.string()).optional(),
});

export const LlmProviderSchema = z.enum([
  "openai",
  "anthropic",
  "google",
  "local",
  "openai-compatible",
]);

export const LlmSchema = z.object({
  provider: LlmProviderSchema.default("openai"),
  model: z.string().min(1),
  apiKey: z.string().optional(),
  baseUrl: z.string().url().optional(),
  temperature: z.number().min(0).max(2).optional(),
});

export const StorageDriverSchema = z.enum(["sqlite", "postgres"]);

export const StorageSchema = z.object({
  driver: StorageDriverSchema.default("sqlite"),
  /**
   * sqlite: the database file path (`":memory:"` for ephemeral). For `postgres` the connection
   * details are supplied to the driver out of band (an injected client/connection string).
   */
  path: z.string().default("./.mcp-trigger-post/state.db"),
});

export const DefaultsSchema = z.object({
  llm: LlmSchema.optional(),
  storage: StorageSchema.default({}),
  policy: PolicySchema.default({}),
});

/** A named source or target entry under `sources:` / `targets:`. */
export const EndpointSchema = z.object({
  provider: z.string().min(1),
  auth: z.record(z.string()).default({}),
  options: z.record(z.unknown()).default({}),
  enabled: z.boolean().default(true),
});

export const MatchConditionSchema = z.object({
  keywords: z.array(z.string()).optional(),
  regex: z.string().optional(),
  language: z.array(z.string()).optional(),
  author: z.array(z.string()).optional(),
  notAuthor: z.array(z.string()).optional(),
  minScore: z.number().optional(),
  llm: z
    .object({
      prompt: z.string().min(1),
      threshold: z.number().min(0).max(1).default(0.5),
    })
    .optional(),
});

export const MatchSchema = z.object({
  any: z.array(MatchConditionSchema).optional(),
  all: z.array(MatchConditionSchema).optional(),
  not: z.array(MatchConditionSchema).optional(),
});

export const ActionSchema = z.object({
  target: z.string().min(1),
  mode: PublishModeSchema.default("reply"),
  replyTo: z.enum(["original", "none"]).default("original"),
  llm: z
    .object({
      persona: z.string().optional(),
      template: z.string().optional(),
      maxChars: z.number().int().positive().optional(),
    })
    .optional(),
  policy: PolicySchema.optional(),
});

/**
 * The base trigger object (no cross-field rules). Exported separately so the MCP server can
 * describe a trigger as a plain JSON Schema for its tool input, then apply the full
 * {@link TriggerSchema} (with the `schedule`/`every` refinement) inside the handler.
 */
export const TriggerBaseSchema = z.object({
  name: z.string().min(1),
  enabled: z.boolean().default(true),
  sources: z.array(z.string().min(1)).min(1),
  /** Cron expression (five fields), e.g. run every five minutes. */
  schedule: z.string().optional(),
  /** Duration string, e.g. "5m". Mutually acceptable alternative to `schedule`. */
  every: z.string().optional(),
  match: MatchSchema.default({}),
  action: ActionSchema,
});

export const TriggerSchema = TriggerBaseSchema.refine(
  (trigger) => trigger.schedule !== undefined || trigger.every !== undefined,
  {
    message: "trigger requires either `schedule` (cron) or `every` (duration)",
    path: ["schedule"],
  },
);

export const ConfigSchema = z.object({
  version: z.literal(1),
  defaults: DefaultsSchema.default({}),
  /** Extra provider modules to load by npm package name. */
  providers: z.array(z.string()).default([]),
  sources: z.record(EndpointSchema).default({}),
  targets: z.record(EndpointSchema).default({}),
  triggers: z.array(TriggerSchema).default([]),
});

export type Config = z.infer<typeof ConfigSchema>;
export type TriggerConfig = z.infer<typeof TriggerSchema>;
export type TriggerBaseConfig = z.infer<typeof TriggerBaseSchema>;
export type ActionConfig = z.infer<typeof ActionSchema>;
export type MatchConfig = z.infer<typeof MatchSchema>;
export type MatchConditionConfig = z.infer<typeof MatchConditionSchema>;
export type PolicyConfig = z.infer<typeof PolicySchema>;
export type RateLimitConfig = z.infer<typeof RateLimitSchema>;
export type LlmConfig = z.infer<typeof LlmSchema>;
export type LlmProviderConfig = z.infer<typeof LlmProviderSchema>;
export type EndpointConfig = z.infer<typeof EndpointSchema>;
export type DefaultsConfig = z.infer<typeof DefaultsSchema>;
export type StorageConfig = z.infer<typeof StorageSchema>;
export type StorageDriverConfig = z.infer<typeof StorageDriverSchema>;
export type CapabilityConfig = z.infer<typeof CapabilitySchema>;
export type PublishModeConfig = z.infer<typeof PublishModeSchema>;
