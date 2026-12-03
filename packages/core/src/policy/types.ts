/**
 * Policy contract (docs/ROADMAP.md §10, docs/ARCHITECTURE.md §8). Approval, rate limits and cooldowns
 * are enforced here — in code, below the LLM — so the model can never bypass them.
 */

export type PolicyDecision = "approval" | "auto" | "block";

export interface PolicyVerdict {
  decision: PolicyDecision;
  reason?: string;
}

export interface PolicyInput {
  triggerId: string;
  provider: string;
  authorId: string;
  /** The matched post text, used for `blockIf` topic/word screening. */
  text?: string;
  now?: Date;
}

export interface PolicyEngine {
  evaluate(input: PolicyInput): Promise<PolicyVerdict> | PolicyVerdict;
}
