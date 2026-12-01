import type { Logger, Post } from "../types";

/**
 * Matcher contract (docs/ROADMAP.md §6, docs/ARCHITECTURE.md §2). Cheap predicates run first and the
 * LLM judge last; composition across `any`/`all`/`not` is the engine's job in Phase 1.
 */

export interface MatchContext {
  post: Post;
  logger: Logger;
}

export interface MatchResult {
  matched: boolean;
  reason?: string;
  score?: number;
}

export interface Matcher {
  readonly id: string;
  test(context: MatchContext): Promise<MatchResult> | MatchResult;
}
