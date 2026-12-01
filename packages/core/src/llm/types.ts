/**
 * Provider-agnostic LLM adapter (PLAN.md §3, ARCHITECTURE.md §10). Concrete OpenAI /
 * Anthropic / Google / local adapters land in Phase 4.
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
