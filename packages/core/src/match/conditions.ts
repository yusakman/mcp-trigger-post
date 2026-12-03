import type { MatchConditionConfig } from "../config/schema";
import type { Post } from "../types";
import type { LlmJudge } from "./llm-judge";
import type { MatchResult } from "./types";

/**
 * Evaluates a single `MatchConditionConfig` branch. Every field present in the branch is
 * required (the branch is a conjunction); a branch with no fields matches everything.
 */

export interface ConditionContext {
  post: Post;
  llmJudge?: LlmJudge;
}

export async function evaluateCondition(
  condition: MatchConditionConfig,
  ctx: ConditionContext,
): Promise<MatchResult> {
  const { post } = ctx;

  if (condition.keywords !== undefined && condition.keywords.length > 0) {
    if (!matchesAnyKeyword(post.text, condition.keywords)) {
      return { matched: false, reason: "no keyword matched" };
    }
  }

  if (condition.regex !== undefined) {
    const pattern = compileRegex(condition.regex);
    if (pattern === undefined) return { matched: false, reason: "invalid regex" };
    if (!pattern.test(post.text)) return { matched: false, reason: "regex did not match" };
  }

  if (condition.language !== undefined && condition.language.length > 0) {
    if (!matchesLanguage(post, condition.language)) {
      return { matched: false, reason: "language not allowed" };
    }
  }

  if (condition.author !== undefined && condition.author.length > 0) {
    if (!matchesAuthor(post, condition.author)) {
      return { matched: false, reason: "author not allowed" };
    }
  }

  if (condition.notAuthor !== undefined && condition.notAuthor.length > 0) {
    if (matchesAuthor(post, condition.notAuthor)) {
      return { matched: false, reason: "author is blocked" };
    }
  }

  if (condition.minScore !== undefined) {
    const score = post.metrics?.score;
    if (score === undefined || score < condition.minScore) {
      return { matched: false, reason: "score below minScore" };
    }
  }

  if (condition.llm !== undefined) {
    if (ctx.llmJudge === undefined) {
      throw new Error("A match config with an `llm` condition requires an LLM judge");
    }
    const verdict = await ctx.llmJudge(post, condition.llm.prompt);
    if (!verdict.matched) return verdict;
    if (verdict.score !== undefined && verdict.score < condition.llm.threshold) {
      return {
        matched: false,
        reason: `llm score ${verdict.score} below threshold ${condition.llm.threshold}`,
      };
    }
    return verdict;
  }

  return { matched: true };
}

function matchesAnyKeyword(text: string, keywords: string[]): boolean {
  const haystack = text.toLowerCase();
  return keywords.some((keyword) => keyword.length > 0 && haystack.includes(keyword.toLowerCase()));
}

function compileRegex(source: string): RegExp | undefined {
  try {
    return new RegExp(source, "i");
  } catch {
    return undefined;
  }
}

function normalize(value: string): string {
  return value.trim().replace(/^@/, "").toLowerCase();
}

function matchesAuthor(post: Post, authors: string[]): boolean {
  const handle = normalize(post.author.handle);
  const id = normalize(post.author.id);
  return authors.some((candidate) => {
    const wanted = normalize(candidate);
    return wanted === handle || wanted === id;
  });
}

function matchesLanguage(post: Post, languages: string[]): boolean {
  const lang = post.lang?.toLowerCase();
  if (lang === undefined) return false;
  return languages.some((candidate) => candidate.toLowerCase() === lang);
}
