import { describe, expect, it, vi } from "vitest";
import { LlmSchema } from "../config";
import { createLlmAdapter } from "./factory";
import { OpenAiCompatibleLlmAdapter } from "./openai";
import { TemplateLlmAdapter } from "./template";

const messages = [
  { role: "system" as const, content: "You are helpful." },
  { role: "user" as const, content: "Reply to: Acme shipped a thing" },
];

describe("TemplateLlmAdapter", () => {
  it("renders a deterministic placeholder", async () => {
    const adapter = new TemplateLlmAdapter();
    expect(adapter.id).toBe("template");
    const { text } = await adapter.complete(messages);
    expect(text).toContain("draft reply");
  });

  it("substitutes the prompt and system placeholders", async () => {
    const adapter = new TemplateLlmAdapter({ template: "SYS={{system}} | {{prompt}}" });
    const { text } = await adapter.complete(messages);
    expect(text).toBe("SYS=You are helpful. | Reply to: Acme shipped a thing");
  });
});

describe("OpenAiCompatibleLlmAdapter", () => {
  it("posts an OpenAI chat request and parses the reply", async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: "hello there" } }],
          usage: { prompt_tokens: 10, completion_tokens: 4 },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    const adapter = new OpenAiCompatibleLlmAdapter({
      baseUrl: "https://api.example.com/v1/",
      apiKey: "sk-test",
      model: "gpt-4o-mini",
      temperature: 0.2,
      fetch: fetchMock as unknown as typeof fetch,
    });

    const result = await adapter.complete(messages, { maxTokens: 32 });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.example.com/v1/chat/completions");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer sk-test");
    const body = JSON.parse(init.body as string);
    expect(body).toMatchObject({ model: "gpt-4o-mini", temperature: 0.2, max_tokens: 32 });
    expect(body.messages).toHaveLength(2);
    expect(result).toEqual({
      text: "hello there",
      usage: { promptTokens: 10, completionTokens: 4 },
    });
  });

  it("throws on a non-ok response", async () => {
    const fetchMock = vi.fn(
      async () => new Response("nope", { status: 401, headers: { "content-type": "text/plain" } }),
    );
    const adapter = new OpenAiCompatibleLlmAdapter({
      baseUrl: "https://api.example.com/v1",
      model: "m",
      fetch: fetchMock as unknown as typeof fetch,
    });
    await expect(adapter.complete(messages)).rejects.toThrow(/HTTP 401/);
  });
});

describe("createLlmAdapter", () => {
  it("falls back to the template adapter when unconfigured", () => {
    expect(createLlmAdapter(undefined)).toBeInstanceOf(TemplateLlmAdapter);
  });

  it("requires an api key for the openai provider and applies the default base URL", () => {
    expect(() => createLlmAdapter(LlmSchema.parse({ provider: "openai", model: "gpt-4o-mini" }))).toThrow(
      /apiKey is required/,
    );
    const adapter = createLlmAdapter(
      LlmSchema.parse({ provider: "openai", model: "gpt-4o-mini", apiKey: "sk" }),
    );
    expect(adapter).toBeInstanceOf(OpenAiCompatibleLlmAdapter);
  });

  it("requires a base URL for openai-compatible and defaults the local endpoint", () => {
    expect(() =>
      createLlmAdapter(LlmSchema.parse({ provider: "openai-compatible", model: "m" })),
    ).toThrow(/baseUrl is required/);
    expect(
      createLlmAdapter(LlmSchema.parse({ provider: "local", model: "llama3" })),
    ).toBeInstanceOf(OpenAiCompatibleLlmAdapter);
  });

  it("rejects not-yet-supported providers", () => {
    expect(() => createLlmAdapter(LlmSchema.parse({ provider: "anthropic", model: "claude" }))).toThrow(
      /not implemented yet/,
    );
  });
});
