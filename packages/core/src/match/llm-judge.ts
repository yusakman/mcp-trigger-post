import type { LlmAdapter } from "../llm/types";
import type { Post } from "../types";
import type { MatchResult } from "./types";

/**
 * The LLM-judge seam used by `llm:` match conditions. Kept as a function so the matcher
 * never depends on a concrete adapter, and tests can inject a deterministic stub.
 */
export type LlmJudge = (post: Post, prompt: string) => Promise<MatchResult>;

const JUDGE_SYSTEM =
  "You are a strict, literal classifier. Decide whether the post satisfies the user's " +
  'question. Reply with a single JSON object: {"match": boolean, "score": number} where ' +
  "score is your confidence in [0,1]. No prose.";

/** Wrap an {@link LlmAdapter} so it can judge posts for the matcher. */
export function createLlmJudge(adapter: LlmAdapter): LlmJudge {
  return async (post, prompt) => {
    const completion = await adapter.complete(
      [
        { role: "system", content: JUDGE_SYSTEM },
        { role: "user", content: `${prompt}\n\n---\nPost:\n${post.text}` },
      ],
      { temperature: 0 },
    );
    return parseJudge(completion.text);
  };
}

/** Parse the judge reply, tolerating fenced JSON and bare yes/no answers. */
export function parseJudge(text: string): MatchResult {
  const json = extractJson(text);
  if (json !== undefined) {
    const match = typeof json.match === "boolean" ? json.match : undefined;
    const score = typeof json.score === "number" ? json.score : undefined;
    if (match !== undefined || score !== undefined) {
      return {
        matched: match ?? (score !== undefined ? score >= 0.5 : false),
        ...(score !== undefined ? { score } : {}),
      };
    }
  }

  const normalized = text.trim().toLowerCase();
  if (/^(yes|true|match)\b/.test(normalized)) return { matched: true };
  return { matched: false, reason: "llm did not confirm a match" };
}

function extractJson(text: string): Record<string, unknown> | undefined {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) return undefined;
  try {
    const parsed: unknown = JSON.parse(text.slice(start, end + 1));
    return typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}
