/**
 * Core domain types — the canonical vocabulary shared by every stage of the engine.
 *
 * These mirror docs/ARCHITECTURE.md §4 (interfaces) and docs/ROADMAP.md §7 (provider contract).
 */

/** What a provider module is able to do. */
export type Capability = "scan" | "post" | "reply" | "quote" | "comment" | "dm" | "repost";

/** Publication modes an action can request. */
export type PublishMode = "reply" | "post" | "quote" | "comment" | "dm" | "repost";

/**
 * Canonical, provider-neutral representation of a scanned item.
 * Every SourceProvider normalises its native payload into this shape.
 */
export interface Post {
  provider: string;
  sourceId: string;
  url: string;
  author: { id: string; handle: string; name?: string };
  text: string;
  createdAt: string;
  lang?: string;
  metrics?: { likes?: number; replies?: number; reposts?: number; score?: number };
  context?: { channel?: string; threadId?: string; parentId?: string };
  raw: unknown;
}

export interface ScanQuery {
  keywords?: string[];
  accounts?: string[];
  channels?: string[];
  since?: string;
}

export interface ScanRequest {
  query: ScanQuery;
  cursor?: string;
  limit?: number;
}

export interface ScanResult {
  posts: Post[];
  nextCursor?: string;
  hasMore: boolean;
}

export interface InReplyToRef {
  provider: string;
  sourceId: string;
  url: string;
}

export interface PublishRequest {
  mode: PublishMode;
  text: string;
  inReplyTo?: InReplyToRef;
  channel?: string;
  dryRun?: boolean;
}

export interface PublishResult {
  ok: boolean;
  url?: string;
  id?: string;
  error?: string;
}

/** Resolved provider configuration handed to `create()`. */
export interface ProviderConfig<Opts = unknown> {
  /** Logical name from `sources:` / `targets:` in the YAML. */
  id: string;
  /** Provider module id, e.g. "reddit". */
  provider: string;
  /** Resolved (never-`${VAR}`) auth values, keyed by the provider's own fields. */
  auth: Record<string, string>;
  /** Validated, provider-specific options. */
  options: Opts;
}

export interface Logger {
  debug(message: string, meta?: unknown): void;
  info(message: string, meta?: unknown): void;
  warn(message: string, meta?: unknown): void;
  error(message: string, meta?: unknown): void;
}

/** Ambient services passed to providers; keeps providers testable and side-effect-free. */
export interface RuntimeContext {
  env: Record<string, string | undefined>;
  logger: Logger;
  now(): Date;
  /**
   * Optional fetch implementation. Providers should default to this and fall back to the
   * global `fetch`; tests inject a stub so providers can be exercised without network I/O.
   */
  fetch?: typeof fetch;
}

export interface SourceProvider {
  scan(req: ScanRequest): Promise<ScanResult>;
}

export interface TargetProvider {
  publish(req: PublishRequest): Promise<PublishResult>;
}

/**
 * The plugin contract (docs/ARCHITECTURE.md §4.1). Third parties implement this and
 * publish it as an npm package; the core never changes to add a network.
 */
export interface ProviderModule<Opts = unknown> {
  id: string;
  kind: "source" | "target" | "both";
  capabilities: Capability[];
  /** A Zod (or Zod-like) schema capable of validating `options` from YAML. */
  optionsSchema: { parse(input: unknown): Opts };
  create(cfg: ProviderConfig<Opts>, ctx: RuntimeContext): SourceProvider | TargetProvider;
}
