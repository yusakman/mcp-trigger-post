import type { MatchConfig, MatchConditionConfig } from "../config/schema";
import { evaluateCondition, type ConditionContext } from "./conditions";
import type { LlmJudge } from "./llm-judge";
import type { Matcher } from "./types";

export * from "./types";
export * from "./conditions";
export * from "./llm-judge";

/**
 * Builds a {@link Matcher} from a trigger's `match:` config.
 *
 * Composition follows `docs/ROADMAP.md §6`:
 * - `all`  — every branch must match (AND),
 * - `not`  — no branch may match (NOR),
 * - `any`  — at least one branch must match (OR).
 *
 * An empty config (no `any`/`all`/`not`) matches everything, which is the sensible default
 * for a trigger whose `action` is the whole point.
 */

export interface CreateMatcherOptions {
  /** Required only when the config uses `llm` conditions. */
  llmJudge?: LlmJudge;
}

export function createMatcher(config: MatchConfig, options: CreateMatcherOptions = {}): Matcher {
  const all = config.all ?? [];
  const any = config.any ?? [];
  const not = config.not ?? [];

  assertLlmAvailable([...all, ...any, ...not], options);

  return {
    id: "config",
    async test({ post }) {
      const ctx: ConditionContext = {
        post,
        ...(options.llmJudge !== undefined ? { llmJudge: options.llmJudge } : {}),
      };

      for (const branch of all) {
        const result = await evaluateCondition(branch, ctx);
        if (!result.matched) return { matched: false, reason: `all: ${result.reason ?? "failed"}` };
      }

      for (const branch of not) {
        const result = await evaluateCondition(branch, ctx);
        if (result.matched) return { matched: false, reason: "not: a blocked condition matched" };
      }

      if (any.length > 0) {
        let lastReason: string | undefined;
        for (const branch of any) {
          const result = await evaluateCondition(branch, ctx);
          if (result.matched) return { matched: true };
          lastReason = result.reason;
        }
        return { matched: false, reason: `any: ${lastReason ?? "no branch matched"}` };
      }

      return { matched: true };
    },
  };
}

function assertLlmAvailable(branches: MatchConditionConfig[], options: CreateMatcherOptions): void {
  const usesLlm = branches.some((branch) => branch.llm !== undefined);
  if (usesLlm && options.llmJudge === undefined) {
    throw new Error("A match config with an `llm` condition requires an LLM judge");
  }
}
