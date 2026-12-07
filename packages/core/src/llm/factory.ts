import type { LlmConfig } from "../config/schema";
import { AnthropicLlmAdapter } from "./anthropic";
import { GoogleLlmAdapter } from "./google";
import { OpenAiCompatibleLlmAdapter, type FetchLike } from "./openai";
import { TemplateLlmAdapter } from "./template";
import type { LlmAdapter } from "./types";

/**
 * Resolves the configured `defaults.llm` block to a concrete adapter.
 *
 * - no config        → {@link TemplateLlmAdapter} (offline placeholder),
 * - `openai`         → OpenAI's endpoint, requires an `apiKey`,
 * - `openai-compatible` → any compatible server, requires a `baseUrl`,
 * - `local`          → a local server, defaulting to Ollama's port,
 * - `anthropic`      → Anthropic's Messages API, requires an `apiKey`,
 * - `google`         → Google's Gemini API, requires an `apiKey`.
 */

const DEFAULT_OPENAI_BASE_URL = "https://api.openai.com/v1";
const DEFAULT_LOCAL_BASE_URL = "http://localhost:11434/v1";

export interface CreateLlmAdapterDeps {
  fetch?: FetchLike;
}

export function createLlmAdapter(
  config: LlmConfig | undefined,
  deps: CreateLlmAdapterDeps = {},
): LlmAdapter {
  if (config === undefined) return new TemplateLlmAdapter();

  const shared = {
    model: config.model,
    ...(config.temperature !== undefined ? { temperature: config.temperature } : {}),
    ...(deps.fetch !== undefined ? { fetch: deps.fetch } : {}),
  };

  switch (config.provider) {
    case "openai": {
      if (config.apiKey === undefined || config.apiKey === "") {
        throw new Error('llm.apiKey is required for the "openai" provider');
      }
      return new OpenAiCompatibleLlmAdapter({
        id: "openai",
        baseUrl: config.baseUrl ?? DEFAULT_OPENAI_BASE_URL,
        apiKey: config.apiKey,
        ...shared,
      });
    }
    case "openai-compatible": {
      if (config.baseUrl === undefined) {
        throw new Error('llm.baseUrl is required for the "openai-compatible" provider');
      }
      return new OpenAiCompatibleLlmAdapter({
        id: "openai-compatible",
        baseUrl: config.baseUrl,
        ...(config.apiKey !== undefined ? { apiKey: config.apiKey } : {}),
        ...shared,
      });
    }
    case "local": {
      return new OpenAiCompatibleLlmAdapter({
        id: "local",
        baseUrl: config.baseUrl ?? DEFAULT_LOCAL_BASE_URL,
        ...(config.apiKey !== undefined ? { apiKey: config.apiKey } : {}),
        ...shared,
      });
    }
    case "anthropic": {
      if (config.apiKey === undefined || config.apiKey === "") {
        throw new Error('llm.apiKey is required for the "anthropic" provider');
      }
      return new AnthropicLlmAdapter({
        ...(config.baseUrl !== undefined ? { baseUrl: config.baseUrl } : {}),
        apiKey: config.apiKey,
        ...shared,
      });
    }
    case "google": {
      if (config.apiKey === undefined || config.apiKey === "") {
        throw new Error('llm.apiKey is required for the "google" provider');
      }
      return new GoogleLlmAdapter({
        ...(config.baseUrl !== undefined ? { baseUrl: config.baseUrl } : {}),
        apiKey: config.apiKey,
        ...shared,
      });
    }
  }
}
