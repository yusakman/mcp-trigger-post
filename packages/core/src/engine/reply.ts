import type { ActionConfig } from "../config/schema";
import type { LlmAdapter, LlmMessage } from "../llm/types";
import type { Post } from "../types";

/**
 * Turns a matched post into the text of an intended reply.
 *
 * Two paths, in order:
 * 1. a static `action.llm.template` (no model call) — cheap, deterministic, dry-run friendly;
 * 2. otherwise the {@link LlmAdapter} with the persona as the system prompt.
 *
 * The result is always clamped to `action.llm.maxChars` when set.
 */

export interface DraftReplyInput {
  action: ActionConfig;
  post: Post;
  llm: LlmAdapter;
}

const BASE_GUARDRAILS =
  "Reply in the same language as the post. Be concise and genuinely helpful. Never spam. " +
  "Only output the reply text itself, with no preamble, quotes, or markdown fences.";

export async function draftReply(input: DraftReplyInput): Promise<string> {
  const { action, post, llm } = input;
  const maxChars = action.llm?.maxChars;

  const template = action.llm?.template;
  if (template !== undefined) {
    return clamp(renderTemplate(template, post), maxChars);
  }

  const completion = await llm.complete(buildMessages(action, post), { temperature: 0.7 });
  return clamp(completion.text.trim(), maxChars);
}

export function buildMessages(action: ActionConfig, post: Post): LlmMessage[] {
  const persona = action.llm?.persona;
  const maxChars = action.llm?.maxChars;

  const systemParts = [persona ?? "You write short, on-topic replies for a social account."];
  systemParts.push(BASE_GUARDRAILS);
  if (maxChars !== undefined) systemParts.push(`Keep the reply within ${maxChars} characters.`);

  const user = [
    "Reply to the following post.",
    "",
    `Author: ${post.author.handle}`,
    `Post: ${post.text}`,
    ...(post.url !== "" ? [`URL: ${post.url}`] : []),
  ].join("\n");

  return [
    { role: "system", content: systemParts.join(" ") },
    { role: "user", content: user },
  ];
}

export function renderTemplate(template: string, post: Post): string {
  const author = post.author.handle;
  const channel = post.context?.channel ?? "";
  return template
    .replace(/\{\{\s*text\s*\}\}/g, post.text)
    .replace(/\{\{\s*author\s*\}\}/g, author)
    .replace(/\{\{\s*url\s*\}\}/g, post.url)
    .replace(/\{\{\s*channel\s*\}\}/g, channel);
}

function clamp(text: string, maxChars: number | undefined): string {
  if (maxChars === undefined || text.length <= maxChars) return text;
  return text.slice(0, maxChars).trimEnd();
}
