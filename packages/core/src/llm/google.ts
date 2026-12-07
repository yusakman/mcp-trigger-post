import type { FetchLike } from "./openai";
import type { LlmAdapter, LlmCompleteOptions, LlmCompletion, LlmMessage } from "./types";

/**
 * Talks to Google's Gemini `generateContent` endpoint.
 *
 * Gemini's wire format differs from OpenAI in three ways handled here so the
 * provider-agnostic {@link LlmAdapter} contract stays identical to `OpenAiCompatibleLlmAdapter`:
 * the system prompt is a top-level `systemInstruction`, the assistant role is spelled `model`,
 * and content is a list of `parts`. The API key travels in the `x-goog-api-key` header (kept out
 * of the URL so it never lands in logs). Uses the global `fetch`; no SDK dependency
 * (docs/ARCHITECTURE.md §10).
 */

const DEFAULT_BASE_URL = "https://generativelanguage.googleapis.com/v1beta";

export interface GoogleLlmOptions {
  id?: string;
  /** Base URL *without* the trailing `/models/…:generateContent`. */
  baseUrl?: string;
  apiKey: string;
  model: string;
  temperature?: number;
  maxTokens?: number;
  /** Injectable for tests. Defaults to the global `fetch`. */
  fetch?: FetchLike;
}

interface GenerateContentResponse {
  candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
}

export class GoogleLlmAdapter implements LlmAdapter {
  readonly id: string;
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly model: string;
  private readonly temperature: number | undefined;
  private readonly maxTokens: number | undefined;
  private readonly fetchImpl: FetchLike;

  constructor(options: GoogleLlmOptions) {
    this.id = options.id ?? "google";
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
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
    const system = joinSystem(messages);
    const contents = messages
      .filter((message) => message.role !== "system")
      .map((message) => ({
        role: message.role === "assistant" ? "model" : "user",
        parts: [{ text: message.content }],
      }));
    const generationConfig = {
      ...(temperature !== undefined ? { temperature } : {}),
      ...(maxTokens !== undefined ? { maxOutputTokens: maxTokens } : {}),
    };

    const response = await this.fetchImpl(
      `${this.baseUrl}/models/${this.model}:generateContent`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-goog-api-key": this.apiKey,
        },
        body: JSON.stringify({
          contents,
          ...(system !== undefined ? { systemInstruction: { parts: [{ text: system }] } } : {}),
          ...(Object.keys(generationConfig).length > 0 ? { generationConfig } : {}),
        }),
      },
    );

    if (!response.ok) {
      throw new Error(`LLM request failed: HTTP ${response.status}`);
    }

    const payload = (await response.json()) as GenerateContentResponse;
    const text = (payload.candidates?.[0]?.content?.parts ?? [])
      .map((part) => part.text ?? "")
      .join("");
    const usage =
      payload.usageMetadata !== undefined
        ? {
            promptTokens: payload.usageMetadata.promptTokenCount,
            completionTokens: payload.usageMetadata.candidatesTokenCount,
          }
        : undefined;

    return { text, ...(usage !== undefined ? { usage } : {}) };
  }
}

function joinSystem(messages: LlmMessage[]): string | undefined {
  const parts = messages.filter((message) => message.role === "system").map((message) => message.content);
  return parts.length > 0 ? parts.join("\n\n") : undefined;
}
