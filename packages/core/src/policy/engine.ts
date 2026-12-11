import type { PolicyConfig } from "../config/schema";
import type { Store } from "../store/types";
import { parseDuration } from "../util/duration";
import type { PolicyEngine, PolicyInput, PolicyVerdict } from "./types";

/**
 * Concrete policy engine (docs/ROADMAP.md §10, docs/ARCHITECTURE.md §8).
 *
 * Order of checks matters: hard blocks (cooldown → blocked topics → rate limits) run before
 * the configured mode, so a trigger can never exceed its budget even when set to `auto`.
 */

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

export interface PolicyEngineOptions {
  config: PolicyConfig;
  store: Store;
  /** Injectable clock for deterministic tests. Defaults to `() => new Date()`. */
  now?: () => Date;
}

export function createPolicyEngine(options: PolicyEngineOptions): PolicyEngine {
  const { config, store } = options;
  const clock = options.now ?? (() => new Date());

  return {
    async evaluate(input: PolicyInput): Promise<PolicyVerdict> {
      const at = input.now ?? clock();

      const cooldown = await checkCooldown(config, store, input, at);
      if (cooldown !== undefined) return cooldown;

      const blocked = checkBlocked(config, input);
      if (blocked !== undefined) return blocked;

      const rate = await checkRateLimit(config, store, input, at);
      if (rate !== undefined) return rate;

      return { decision: config.mode, reason: `policy mode: ${config.mode}` };
    },
  };
}

async function checkCooldown(
  config: PolicyConfig,
  store: Store,
  input: PolicyInput,
  at: Date,
): Promise<PolicyVerdict | undefined> {
  if (config.cooldownPerAuthor === undefined) return undefined;

  const last = await store.getAuthorCooldown(input.triggerId, input.provider, input.authorId);
  if (last === undefined) return undefined;

  const window = parseDuration(config.cooldownPerAuthor);
  if (at.getTime() - Date.parse(last) < window) {
    return { decision: "block", reason: "author cooldown active" };
  }
  return undefined;
}

function checkBlocked(config: PolicyConfig, input: PolicyInput): PolicyVerdict | undefined {
  if (config.blockIf === undefined || config.blockIf.length === 0) return undefined;
  if (input.text === undefined) return undefined;

  const haystack = input.text.toLowerCase();
  const hit = config.blockIf.find((term) => term.length > 0 && haystack.includes(term.toLowerCase()));
  return hit !== undefined ? { decision: "block", reason: `blocked topic/word: ${hit}` } : undefined;
}

async function checkRateLimit(
  config: PolicyConfig,
  store: Store,
  input: PolicyInput,
  at: Date,
): Promise<PolicyVerdict | undefined> {
  const limit = config.rateLimit;
  if (limit === undefined) return undefined;

  if (limit.maxPerHour !== undefined) {
    const since = new Date(at.getTime() - HOUR_MS).toISOString();
    if ((await store.countRateEvents(input.triggerId, since)) >= limit.maxPerHour) {
      return { decision: "block", reason: "hourly rate limit reached" };
    }
  }

  if (limit.maxPerDay !== undefined) {
    const since = new Date(at.getTime() - DAY_MS).toISOString();
    if ((await store.countRateEvents(input.triggerId, since)) >= limit.maxPerDay) {
      return { decision: "block", reason: "daily rate limit reached" };
    }
  }

  return undefined;
}
