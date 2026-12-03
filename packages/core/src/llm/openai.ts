import type { LlmAdapter, LlmCompleteOptions, LlmCompletion, LlmMessage } from "./types";

/**
 * Talks to any OpenAI-compatible `/chat/completions` endpoint (OpenAI itself, plus the
 * many "compatible" servers such as Ollama, LM Studio, vLLM, OpenRouter, …). Uses the
 * global `fetch`; no SDK dependency, so the core stays lean.
 */

export type FetchLike = typeof fetch;

export interface OpenAiCompatibleOptions {
  id?: string;
  /** Base URL *without* the trailing `/chat/completions`, e.g. `https://api.openai.com/v1`. */
  baseUrl: string;
  apiKey?: string;
  model: string;
  temperature?: number;
  maxTokens?: number;
  /** Injectable for tests. Defaults to the global `fetch`. */
  fetch?: FetchLike;
}

interface ChatCompletionResponse {
  choices?: Array<{ message?: { content?: string } }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

export class OpenAiCompatibleLlmAdapter implements LlmAdapter {
  readonly id: string;
  private readonly baseUrl: string;
  private readonly apiKey: string | undefined;
  private readonly model: string;
  private readonly temperature: number | undefined;
  private readonly maxTokens: number | undefined;
  private readonly fetchImpl: FetchLike;

  constructor(options: OpenAiCompatibleOptions) {
    this.id = options.id ?? "openai-compatible";
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.apiKey = options.apiKey;
    this.model = options.model;
    this.temperature = options.temperature;
    this.maxTokens = options.maxTokens;
    this.fetchImpl = options.fetch ?? ((...args) => fetch(...args));
  }

  async complete(
    messages: LlmMessage[],
    options: LlmCompleteOptions = {},
  ): Promise<LlmCompletion> {
    const temperature = options.temperature ?? this.temperature;
    const maxTokens = options.maxTokens ?? this.maxTokens;

    const response = await this.fetchImpl(`${this.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(this.apiKey !== undefined ? { authorization: `Bearer ${this.apiKey}` } : {}),
      },
      body: JSON.stringify({
        model: this.model,
        messages: messages.map((message) => ({ role: message.role, content: message.content })),
        ...(temperature !== undefined ? { temperature } : {}),
        ...(maxTokens !== undefined ? { max_tokens: maxTokens } : {}),
      }),
    });

    if (!response.ok) {
      throw new Error(`LLM request failed: HTTP ${response.status}`);
    }

    const payload = (await response.json()) as ChatCompletionResponse;
    const text = payload.choices?.[0]?.message?.content ?? "";
    const usage =
      payload.usage !== undefined
        ? {
            promptTokens: payload.usage.prompt_tokens,
            completionTokens: payload.usage.completion_tokens,
          }
        : undefined;

    return { text, ...(usage !== undefined ? { usage } : {}) };
  }
}
