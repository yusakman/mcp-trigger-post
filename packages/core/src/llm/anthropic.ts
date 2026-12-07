import type { FetchLike } from "./openai";
import type { LlmAdapter, LlmCompleteOptions, LlmCompletion, LlmMessage } from "./types";

/**
 * Talks to Anthropic's Messages API (`POST /v1/messages`).
 *
 * Anthropic's wire format differs from OpenAI in three ways that are handled here so the
 * provider-agnostic {@link LlmAdapter} contract stays identical to `OpenAiCompatibleLlmAdapter`:
 * the system prompt is a top-level `system` field (never a message role), `max_tokens` is
 * mandatory, and token usage is reported as `input_tokens` / `output_tokens`. Uses the global
 * `fetch`; no SDK dependency, so the core stays lean (docs/ARCHITECTURE.md §10).
 */

const DEFAULT_BASE_URL = "https://api.anthropic.com/v1";
const ANTHROPIC_VERSION = "2023-06-01";
const DEFAULT_MAX_TOKENS = 1024;

export interface AnthropicLlmOptions {
  id?: string;
  /** Base URL *without* the trailing `/messages`, e.g. `https://api.anthropic.com/v1`. */
  baseUrl?: string;
  apiKey: string;
  model: string;
  temperature?: number;
  maxTokens?: number;
  /** Injectable for tests. Defaults to the global `fetch`. */
  fetch?: FetchLike;
}

interface MessagesResponse {
  content?: Array<{ type?: string; text?: string }>;
  usage?: { input_tokens?: number; output_tokens?: number };
}

export class AnthropicLlmAdapter implements LlmAdapter {
  readonly id: string;
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly model: string;
  private readonly temperature: number | undefined;
  private readonly maxTokens: number;
  private readonly fetchImpl: FetchLike;

  constructor(options: AnthropicLlmOptions) {
    this.id = options.id ?? "anthropic";
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.apiKey = options.apiKey;
    this.model = options.model;
    this.temperature = options.temperature;
    this.maxTokens = options.maxTokens ?? DEFAULT_MAX_TOKENS;
    this.fetchImpl = options.fetch ?? ((...args) => fetch(...args));
  }

  async complete(
    messages: LlmMessage[],
    options: LlmCompleteOptions = {},
  ): Promise<LlmCompletion> {
    const temperature = options.temperature ?? this.temperature;
    const maxTokens = options.maxTokens ?? this.maxTokens;
    const system = joinSystem(messages);
    const turns = messages.filter((message) => message.role !== "system");

    const response = await this.fetchImpl(`${this.baseUrl}/messages`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": this.apiKey,
        "anthropic-version": ANTHROPIC_VERSION,
      },
      body: JSON.stringify({
        model: this.model,
        max_tokens: maxTokens,
        ...(system !== undefined ? { system } : {}),
        messages: turns.map((message) => ({ role: message.role, content: message.content })),
        ...(temperature !== undefined ? { temperature } : {}),
      }),
    });

    if (!response.ok) {
      throw new Error(`LLM request failed: HTTP ${response.status}`);
    }

    const payload = (await response.json()) as MessagesResponse;
    const text = (payload.content ?? [])
      .filter((block) => block.type === "text" && typeof block.text === "string")
      .map((block) => block.text)
      .join("");
    const usage =
      payload.usage !== undefined
        ? {
            promptTokens: payload.usage.input_tokens,
            completionTokens: payload.usage.output_tokens,
          }
        : undefined;

    return { text, ...(usage !== undefined ? { usage } : {}) };
  }
}

function joinSystem(messages: LlmMessage[]): string | undefined {
  const parts = messages.filter((message) => message.role === "system").map((message) => message.content);
  return parts.length > 0 ? parts.join("\n\n") : undefined;
}
