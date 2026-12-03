import type { Config, EndpointConfig } from "../config/schema";
import { createLlmAdapter } from "../llm/factory";
import type { LlmAdapter } from "../llm/types";
import { createMatcher } from "../match";
import { createLlmJudge } from "../match/llm-judge";
import { createPolicyEngine } from "../policy/engine";
import type { ProviderRegistry } from "../providers/registry";
import type { ActionRecord, Store } from "../store/types";
import type {
  InReplyToRef,
  Logger,
  ProviderConfig,
  ProviderModule,
  PublishResult,
  RuntimeContext,
  ScanResult,
  SourceProvider,
  TargetProvider,
} from "../types";
import { draftReply } from "./reply";
import type { Engine, RunSummary } from "./types";

/**
 * The engine (docs/ROADMAP.md §5). `runTrigger` walks the pipeline
 * scan → dedupe → match → policy → draft → queue/post, writing an idempotent
 * {@link ActionRecord} per matched post. `approve`/`reject` drive the approval queue.
 */

export interface EngineOptions {
  config: Config;
  registry: ProviderRegistry;
  store: Store;
  logger: Logger;
  /** Overrides `createLlmAdapter(config.defaults.llm)` (tests / dry-runs). */
  llm?: LlmAdapter;
  env?: Record<string, string | undefined>;
  now?: () => Date;
  fetch?: typeof fetch;
}

/** Stored on the action row so a later `approve` can post without the original post object. */
interface ActionContext {
  authorId: string;
  inReplyTo?: InReplyToRef;
}

export function createEngine(options: EngineOptions): Engine {
  const { config, registry, store, logger } = options;
  const now = options.now ?? (() => new Date());
  const env = options.env ?? {};
  const llm = options.llm ?? createLlmAdapter(config.defaults.llm, fetchDeps(options));
  const llmJudge = createLlmJudge(llm);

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
      auth: endpoint.auth,
      options: module.optionsSchema.parse(endpoint.options),
    };
    return module.create(providerConfig, ctx) as T;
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

  async function runTrigger(name: string, runOptions?: { dryRun?: boolean }): Promise<RunSummary> {
    const dryRun = runOptions?.dryRun ?? false;
    const trigger = config.triggers.find((candidate) => candidate.name === name);
    if (trigger === undefined) throw new Error(`Unknown trigger "${name}"`);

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
        const cursor = store.getCursor(endpoint.provider, sourceName);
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
        if (store.hasSeen(name, post.provider, post.sourceId)) continue;
        if (!dryRun) store.markSeen(name, post.provider, post.sourceId);

        const match = await matcher.test({ post, logger });
        if (!match.matched) continue;
        summary.matched += 1;

        const verdict = await policy.evaluate({
          triggerId: name,
          provider: post.provider,
          authorId: post.author.id,
          text: post.text,
        });

        if (verdict.decision === "block") {
          if (!dryRun) {
            store.createAction({
              triggerId: name,
              provider: post.provider,
              sourceId: post.sourceId,
              targetId: trigger.action.target,
              mode: trigger.action.mode,
              status: "blocked",
              replyText: null,
              context: { authorId: post.author.id },
            });
          }
          logger.debug(`blocked ${post.sourceId}: ${verdict.reason ?? "policy"}`);
          continue;
        }

        const auto = verdict.decision === "auto";
        const replyText = await draftReply({ action: trigger.action, post, llm });
        const inReplyTo: InReplyToRef | undefined =
          trigger.action.replyTo === "original"
            ? { provider: post.provider, sourceId: post.sourceId, url: post.url }
            : undefined;

        if (dryRun) {
          summary.actions += 1;
          logger.info(`[dry-run] would ${auto ? "post" : "queue"} a reply to ${post.sourceId}`, {
            replyText,
          });
          continue;
        }

        const context: ActionContext = {
          authorId: post.author.id,
          ...(inReplyTo !== undefined ? { inReplyTo } : {}),
        };
        const actionId = store.createAction({
          triggerId: name,
          provider: post.provider,
          sourceId: post.sourceId,
          targetId: trigger.action.target,
          mode: trigger.action.mode,
          status: "pending",
          replyText,
          context,
          createdAt: now().toISOString(),
        });

        store.recordRateEvent(name, now().toISOString());
        if (policyConfig.cooldownPerAuthor !== undefined) {
          store.setAuthorCooldown(name, post.provider, post.author.id, now().toISOString());
        }

        summary.actions += 1;

        if (auto) {
          const record = store.getAction(actionId);
          if (record !== undefined) {
            await deliver(actionId, record);
          }
        }
      }

      if (!dryRun && result.nextCursor !== undefined) {
        store.setCursor(endpoint.provider, sourceName, result.nextCursor);
      }
    }

    return summary;
  }

  async function deliver(actionId: string, record: ActionRecord): Promise<ActionRecord> {
    const decidedAt = now().toISOString();
    try {
      const result = await publishRecord(record, false);
      store.updateAction(actionId, {
        status: result.ok ? "posted" : "failed",
        decidedAt,
        ...(result.ok ? { postedAt: decidedAt } : {}),
        result,
        ...(result.ok ? {} : { error: result.error ?? "publish failed" }),
      });
    } catch (error) {
      store.updateAction(actionId, { status: "failed", decidedAt, error: describe(error) });
    }
    return store.getAction(actionId) ?? record;
  }

  return {
    runTrigger,

    listProviders() {
      return registry.list();
    },
    listTriggers() {
      return config.triggers.map((trigger) => trigger.name);
    },
    listPending(limit?: number) {
      return store.listPending(limit);
    },

    async approve(actionId: string) {
      const record = store.getAction(actionId);
      if (record === undefined) throw new Error(`Unknown action "${actionId}"`);
      if (record.status !== "pending") {
        throw new Error(`Action "${actionId}" is ${record.status}; only pending actions can be approved`);
      }
      return deliver(actionId, record);
    },

    reject(actionId: string, reason?: string) {
      const record = store.getAction(actionId);
      if (record === undefined) throw new Error(`Unknown action "${actionId}"`);
      store.updateAction(actionId, {
        status: "rejected",
        decidedAt: now().toISOString(),
        ...(reason !== undefined ? { error: reason } : {}),
      });
      const updated = store.getAction(actionId);
      if (updated === undefined) throw new Error(`Action "${actionId}" disappeared`);
      return updated;
    },

    close() {
      store.close();
    },
  };
}

function fetchDeps(options: EngineOptions): { fetch?: typeof fetch } {
  return options.fetch !== undefined ? { fetch: options.fetch } : {};
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
