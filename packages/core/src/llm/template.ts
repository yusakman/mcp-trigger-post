import type { LlmAdapter, LlmCompleteOptions, LlmCompletion, LlmMessage } from "./types";

/**
 * A deterministic, offline {@link LlmAdapter}.
 *
 * It renders a fixed template (with `{{prompt}}` / `{{system}}` placeholders) instead of
 * calling a model. The engine uses it when no LLM is configured, so dry-runs and tests
 * stay network-free; the resulting text is a placeholder a human edits before approving.
 */

export interface TemplateLlmAdapterOptions {
  id?: string;
  /** Supports the `{{prompt}}` (last user message) and `{{system}}` placeholders. */
  template?: string;
}

const DEFAULT_TEMPLATE =
  "(draft reply — configure an LLM provider, or edit this text before approving)";

export class TemplateLlmAdapter implements LlmAdapter {
  readonly id: string;
  private readonly template: string;

  constructor(options: TemplateLlmAdapterOptions = {}) {
    this.id = options.id ?? "template";
    this.template = options.template ?? DEFAULT_TEMPLATE;
  }

  async complete(
    messages: LlmMessage[],
    _options?: LlmCompleteOptions,
  ): Promise<LlmCompletion> {
    const system = messages.find((message) => message.role === "system")?.content ?? "";
    const prompt = lastUserMessage(messages);
    const text = this.template
      .replace(/\{\{system\}\}/g, system)
      .replace(/\{\{prompt\}\}/g, prompt);
    return { text };
  }
}

function lastUserMessage(messages: LlmMessage[]): string {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message?.role === "user") return message.content;
  }
  return "";
}
