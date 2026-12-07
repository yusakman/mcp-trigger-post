/**
 * Provider-agnostic LLM adapter (docs/ROADMAP.md §3, docs/ARCHITECTURE.md §10). Concrete OpenAI /
 * Anthropic / Google / local adapters live alongside this file (see ./factory.ts).
 */

export type LlmRole = "system" | "user" | "assistant";

export interface LlmMessage {
  role: LlmRole;
  content: string;
}

export interface LlmCompletion {
  text: string;
  usage?: { promptTokens?: number; completionTokens?: number };
}

export interface LlmCompleteOptions {
  maxTokens?: number;
  temperature?: number;
}

export interface LlmAdapter {
  readonly id: string;
  complete(messages: LlmMessage[], options?: LlmCompleteOptions): Promise<LlmCompletion>;
}
