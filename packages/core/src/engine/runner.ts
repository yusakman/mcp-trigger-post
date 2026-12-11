import {
  TriggerSchema,
  type Config,
  type EndpointConfig,
  type TriggerConfig,
} from "../config/schema";
import { fileConfigPersistence, type ConfigPersistence } from "../config/persist";
import { createLlmAdapter } from "../llm/factory";
import type { LlmAdapter } from "../llm/types";
import { createMatcher } from "../match";
import { createLlmJudge } from "../match/llm-judge";
import { createPolicyEngine } from "../policy/engine";
import type { ProviderRegistry } from "../providers/registry";
import type { ActionRecord, ActionStatus, Store } from "../store/types";
import type {
  InReplyToRef,
  Logger,
  Post,
  ProviderConfig,
  ProviderModule,
  PublishResult,
  RuntimeContext,
  ScanQuery,
  ScanResult,
  SourceProvider,
  TargetProvider,
} from "../types";
import { draftReply as generateReply } from "./reply";
import type {
  Engine,
  EngineStatus,
  RateBudget,
  RunStatus,
  RunSummary,
  TriggerStatus,
} from "./types";

/**
 * The engine (docs/ROADMAP.md §5). `runTrigger` walks the pipeline
 * scan → dedupe → match → policy → draft → queue/post, writing an idempotent
 * {@link ActionRecord} per matched post. `approve`/`reject` drive the approval queue.
 */

/**
 * Resolves the auth fields for an endpoint at instantiation time. A hosted backend uses this to
 * inject per-tenant secrets (decrypted at run time) instead of baking them into the `Config`.
 * Defaults to the endpoint's own `auth` (already `${VAR}`-resolved by the loader).
 */
export type AuthResolver = (
  endpoint: EndpointConfig,
  ctx: RuntimeContext,
) => Record<string, string>;

export interface EngineOptions {
  config: Config;
  registry: ProviderRegistry;
  store: Store;
  logger: Logger;
  /** Path to the config file, required to persist `upsertTrigger` / `deleteTrigger` by file. */
  configPath?: string;
  /** Replaces the file-based config persistence (e.g. rows in a database). */
  persist?: ConfigPersistence;
  /** Invoked after a trigger is added/updated/removed, so an owner can reload state. */
  onConfigChange?: () => void;
  /** Overrides `createLlmAdapter(config.defaults.llm)` (tests / dry-runs). */
  llm?: LlmAdapter;
  env?: Record<string, string | undefined>;
  /** Per-endpoint auth injection (per-tenant secrets); see {@link AuthResolver}. */
  resolveAuth?: AuthResolver;
  now?: () => Date;
  fetch?: typeof fetch;
}

/** A serialisable post snapshot, so a later `draft_reply` can regenerate without the original. */
type StoredPost = Omit<Post, "raw">;

/** Stored on the action row so a later `approve` can post without the original post object. */
interface ActionContext {
  authorId: string;
  inReplyTo?: InReplyToRef;
  post?: StoredPost;
}

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

export function createEngine(options: EngineOptions): Engine {
  const { registry, store, logger } = options;
  let config = options.config;
  const configPath = options.configPath;
  const persistence: ConfigPersistence | undefined =
    options.persist ?? (configPath !== undefined ? fileConfigPersistence(configPath) : undefined);
  const now = options.now ?? (() => new Date());
  const env = options.env ?? {};
  const resolveAuth = options.resolveAuth;
  const llm = options.llm ?? createLlmAdapter(config.defaults.llm, fetchDeps(options));
  const llmJudge = createLlmJudge(llm);
  const runs = new Map<string, RunStatus>();

  const ctx: RuntimeContext = {
    env,
    logger,
    now,
    ...(options.fetch !== undefined ? { fetch: options.fetch } : {}),
  };

  function instantiate<T>(name: string, endpoint: EndpointConfig): T {
    const module: ProviderModule = registry.get(endpoint.provider);
    const providerConfig: ProviderConfig = {
      id: name,
      provider: endpoint.provider,
      auth: resolveAuth !== undefined ? resolveAuth(endpoint, ctx) : endpoint.auth,
      options: module.optionsSchema.parse(endpoint.options),
    };
    return module.create(providerConfig, ctx) as T;
  }

  function requirePersistence(): ConfigPersistence {
    if (persistence === undefined) {
      throw new Error(
        "This engine was created without a config path or persistence; cannot persist triggers",
      );
    }
    return persistence;
  }

  async function publishRecord(record: ActionRecord, dryRun: boolean): Promise<PublishResult> {
    const target = config.targets[record.targetId];
    if (target === undefined) throw new Error(`Unknown target "${record.targetId}"`);
    if (!target.enabled) throw new Error(`Target "${record.targetId}" is disabled`);

    const provider = instantiate<TargetProvider>(record.targetId, target);
    const context = (record.context ?? null) as ActionContext | null;
    return provider.publish({
      mode: record.mode,
      text: record.replyText ?? "",
      ...(context?.inReplyTo !== undefined ? { inReplyTo: context.inReplyTo } : {}),
      dryRun,
    });
  }

  async function runTrigger(
    name: string,
    runOptions?: { dryRun?: boolean },
  ): Promise<RunSummary> {
    const dryRun = runOptions?.dryRun ?? false;
    const trigger = config.triggers.find((candidate) => candidate.name === name);
    if (trigger === undefined) throw new Error(`Unknown trigger "${name}"`);

    const startedAt = now().toISOString();
    const summary: RunSummary = {
      trigger: name,
      scanned: 0,
      matched: 0,
      actions: 0,
      dryRun,
      errors: [],
    };
    if (!trigger.enabled) return summary;

    const matcher = createMatcher(trigger.match, { llmJudge });
    const policyConfig = trigger.action.policy ?? config.defaults.policy;
    const policy = createPolicyEngine({ config: policyConfig, store, now });

    for (const sourceName of trigger.sources) {
      const endpoint = config.sources[sourceName];
      if (endpoint === undefined) {
        summary.errors.push(`Unknown source "${sourceName}"`);
        continue;
      }
      if (!endpoint.enabled) continue;

      let result: ScanResult;
      try {
        const source = instantiate<SourceProvider>(sourceName, endpoint);
        const cursor = await store.getCursor(endpoint.provider, sourceName);
        result = await source.scan({
          query: {},
          ...(cursor !== undefined ? { cursor } : {}),
        });
      } catch (error) {
        summary.errors.push(`${sourceName}: ${describe(error)}`);
        continue;
      }

      summary.scanned += result.posts.length;

      for (const post of result.posts) {
        if (await store.hasSeen(name, post.provider, post.sourceId)) continue;
        if (!dryRun) await store.markSeen(name, post.provider, post.sourceId);

        const match = await matcher.test({ post, logger });
        if (!match.matched) continue;
        summary.matched += 1;

        const verdict = await policy.evaluate({
          triggerId: name,
          provider: post.provider,
          authorId: post.author.id,
          text: post.text,
        });

        const inReplyTo: InReplyToRef | undefined =
          trigger.action.replyTo === "original"
            ? { provider: post.provider, sourceId: post.sourceId, url: post.url }
            : undefined;

        if (verdict.decision === "block") {
          if (!dryRun) {
            await store.createAction({
              triggerId: name,
              provider: post.provider,
              sourceId: post.sourceId,
              targetId: trigger.action.target,
              mode: trigger.action.mode,
              status: "blocked",
              replyText: null,
              context: buildContext(post, inReplyTo),
            });
          }
          logger.debug(`blocked ${post.sourceId}: ${verdict.reason ?? "policy"}`);
          continue;
        }

        const auto = verdict.decision === "auto";
        const replyText = await generateReply({ action: trigger.action, post, llm });

        if (dryRun) {
          summary.actions += 1;
          logger.info(`[dry-run] would ${auto ? "post" : "queue"} a reply to ${post.sourceId}`, {
            replyText,
          });
          continue;
        }

        const actionId = await store.createAction({
          triggerId: name,
          provider: post.provider,
          sourceId: post.sourceId,
          targetId: trigger.action.target,
          mode: trigger.action.mode,
          status: "pending",
          replyText,
          context: buildContext(post, inReplyTo),
          createdAt: now().toISOString(),
        });

        await store.recordRateEvent(name, now().toISOString());
        if (policyConfig.cooldownPerAuthor !== undefined) {
          await store.setAuthorCooldown(name, post.provider, post.author.id, now().toISOString());
        }

        summary.actions += 1;

        if (auto) {
          const record = await store.getAction(actionId);
          if (record !== undefined) {
            await deliver(actionId, record);
          }
        }
      }

      if (!dryRun && result.nextCursor !== undefined) {
        await store.setCursor(endpoint.provider, sourceName, result.nextCursor);
      }
    }

    runs.set(name, {
      trigger: name,
      startedAt,
      finishedAt: now().toISOString(),
      summary,
    });
    return summary;
  }

  async function deliver(actionId: string, record: ActionRecord): Promise<ActionRecord> {
    const decidedAt = now().toISOString();
    try {
      const result = await publishRecord(record, false);
      await store.updateAction(actionId, {
        status: result.ok ? "posted" : "failed",
        decidedAt,
        ...(result.ok ? { postedAt: decidedAt } : {}),
        result,
        ...(result.ok ? {} : { error: result.error ?? "publish failed" }),
      });
    } catch (error) {
      await store.updateAction(actionId, { status: "failed", decidedAt, error: describe(error) });
    }
    return (await store.getAction(actionId)) ?? record;
  }

  async function requireAction(actionId: string): Promise<ActionRecord> {
    const record = await store.getAction(actionId);
    if (record === undefined) throw new Error(`Unknown action "${actionId}"`);
    return record;
  }

  async function rateBudgetFor(trigger: TriggerConfig): Promise<RateBudget> {
    const policy = trigger.action.policy ?? config.defaults.policy;
    const at = now().getTime();
    return {
      ...(policy.rateLimit?.maxPerHour !== undefined
        ? { maxPerHour: policy.rateLimit.maxPerHour }
        : {}),
      ...(policy.rateLimit?.maxPerDay !== undefined
        ? { maxPerDay: policy.rateLimit.maxPerDay }
        : {}),
      usedLastHour: await store.countRateEvents(trigger.name, new Date(at - HOUR_MS).toISOString()),
      usedLastDay: await store.countRateEvents(trigger.name, new Date(at - DAY_MS).toISOString()),
    };
  }

  return {
    runTrigger,

    getConfig() {
      return config;
    },

    getTrigger(name: string) {
      return config.triggers.find((trigger) => trigger.name === name);
    },

    async upsertTrigger(trigger: TriggerConfig) {
      const persist = requirePersistence();
      const parsed = TriggerSchema.parse(trigger);

      for (const source of parsed.sources) {
        if (config.sources[source] === undefined) {
          throw new Error(`Trigger "${parsed.name}" references unknown source "${source}"`);
        }
      }
      if (config.targets[parsed.action.target] === undefined) {
        throw new Error(`Trigger "${parsed.name}" references unknown target "${parsed.action.target}"`);
      }

      await persist.upsert(parsed);
      const index = config.triggers.findIndex((candidate) => candidate.name === parsed.name);
      if (index >= 0) config.triggers[index] = parsed;
      else config.triggers.push(parsed);
      options.onConfigChange?.();
      return parsed;
    },

    async deleteTrigger(name: string) {
      const persist = requirePersistence();
      const deleted = await persist.remove(name);
      if (deleted) {
        config = { ...config, triggers: config.triggers.filter((trigger) => trigger.name !== name) };
        options.onConfigChange?.();
      }
      return deleted;
    },

    async testSource(sourceName: string, query?: ScanQuery) {
      const endpoint = config.sources[sourceName];
      if (endpoint === undefined) throw new Error(`Unknown source "${sourceName}"`);
      if (!endpoint.enabled) throw new Error(`Source "${sourceName}" is disabled`);
      const source = instantiate<SourceProvider>(sourceName, endpoint);
      return source.scan({ query: query ?? {} });
    },

    listProviders() {
      return registry.list();
    },
    listTriggers() {
      return config.triggers.map((trigger) => trigger.name);
    },
    async listPending(limit?: number) {
      return store.listPending(limit);
    },
    async listActions(listOptions?: { limit?: number; status?: ActionStatus }) {
      return store.listActions(listOptions);
    },
    async getAction(actionId: string) {
      return store.getAction(actionId);
    },

    async draftReply(actionId: string, draftOptions?: { regenerate?: boolean }) {
      const record = await requireAction(actionId);
      if (draftOptions?.regenerate !== true) return record.replyText ?? "";

      const trigger = config.triggers.find((candidate) => candidate.name === record.triggerId);
      if (trigger === undefined) throw new Error(`Unknown trigger "${record.triggerId}"`);
      const context = (record.context ?? null) as ActionContext | null;
      if (context?.post === undefined) {
        throw new Error(`Action "${actionId}" has no stored post context to regenerate from`);
      }
      return generateReply({ action: trigger.action, post: toPost(context.post), llm });
    },

    async editAction(actionId: string, replyText: string) {
      const record = await requireAction(actionId);
      if (record.status !== "pending") {
        throw new Error(`Action "${actionId}" is ${record.status}; only pending actions can be edited`);
      }
      await store.updateAction(actionId, { replyText });
      const updated = await store.getAction(actionId);
      if (updated === undefined) throw new Error(`Action "${actionId}" disappeared`);
      return updated;
    },

    async approve(actionId: string) {
      const record = await requireAction(actionId);
      if (record.status !== "pending") {
        throw new Error(`Action "${actionId}" is ${record.status}; only pending actions can be approved`);
      }
      return deliver(actionId, record);
    },

    async reject(actionId: string, reason?: string) {
      await requireAction(actionId);
      await store.updateAction(actionId, {
        status: "rejected",
        decidedAt: now().toISOString(),
        ...(reason !== undefined ? { error: reason } : {}),
      });
      const updated = await store.getAction(actionId);
      if (updated === undefined) throw new Error(`Action "${actionId}" disappeared`);
      return updated;
    },

    async getStatus(): Promise<EngineStatus> {
      const triggers: TriggerStatus[] = config.triggers.map((trigger) => {
        const lastRun = runs.get(trigger.name);
        return {
          name: trigger.name,
          enabled: trigger.enabled,
          sources: [...trigger.sources],
          target: trigger.action.target,
          mode: trigger.action.mode,
          ...(trigger.schedule !== undefined ? { schedule: trigger.schedule } : {}),
          ...(trigger.every !== undefined ? { every: trigger.every } : {}),
          ...(lastRun !== undefined ? { lastRun } : {}),
        };
      });

      const rateBudget: Record<string, RateBudget> = {};
      for (const trigger of config.triggers) {
        rateBudget[trigger.name] = await rateBudgetFor(trigger);
      }

      return {
        triggers,
        providers: registry.list(),
        pending: (await store.listPending()).length,
        rateBudget,
      };
    },

    close() {
      return store.close();
    },
  };
}

function buildContext(post: Post, inReplyTo: InReplyToRef | undefined): ActionContext {
  return {
    authorId: post.author.id,
    ...(inReplyTo !== undefined ? { inReplyTo } : {}),
    post: omitRaw(post),
  };
}

function omitRaw(post: Post): StoredPost {
  const copy: Post & { raw?: unknown } = { ...post };
  delete copy.raw;
  return copy as StoredPost;
}

function toPost(stored: StoredPost): Post {
  return { ...stored, raw: {} };
}

function fetchDeps(options: EngineOptions): { fetch?: typeof fetch } {
  return options.fetch !== undefined ? { fetch: options.fetch } : {};
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
