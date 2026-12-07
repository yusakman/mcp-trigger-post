import { describe, expect, it, vi } from "vitest";
import { LlmSchema } from "../config";
import { AnthropicLlmAdapter } from "./anthropic";
import { createLlmAdapter } from "./factory";
import { GoogleLlmAdapter } from "./google";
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

describe("AnthropicLlmAdapter", () => {
  it("lifts the system prompt, sends max_tokens and joins text blocks", async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) =>
      new Response(
        JSON.stringify({
          content: [
            { type: "text", text: "hello " },
            { type: "text", text: "there" },
          ],
          usage: { input_tokens: 12, output_tokens: 3 },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    const adapter = new AnthropicLlmAdapter({
      baseUrl: "https://api.example.com/v1/",
      apiKey: "sk-ant",
      model: "claude-3-5-sonnet",
      temperature: 0.2,
      fetch: fetchMock as unknown as typeof fetch,
    });

    const result = await adapter.complete(messages, { maxTokens: 64 });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.example.com/v1/messages");
    const headers = init.headers as Record<string, string>;
    expect(headers["x-api-key"]).toBe("sk-ant");
    expect(headers["anthropic-version"]).toBe("2023-06-01");
    const body = JSON.parse(init.body as string);
    expect(body).toMatchObject({ model: "claude-3-5-sonnet", max_tokens: 64, temperature: 0.2 });
    expect(body.system).toBe("You are helpful.");
    expect(body.messages).toEqual([{ role: "user", content: "Reply to: Acme shipped a thing" }]);
    expect(result).toEqual({ text: "hello there", usage: { promptTokens: 12, completionTokens: 3 } });
  });

  it("defaults max_tokens (required by the API) and throws on a non-ok response", async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) =>
      new Response(JSON.stringify({ content: [{ type: "text", text: "ok" }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    const adapter = new AnthropicLlmAdapter({
      apiKey: "k",
      model: "m",
      fetch: fetchMock as unknown as typeof fetch,
    });
    await adapter.complete([{ role: "user", content: "hi" }]);
    const body = JSON.parse((fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string);
    expect(body.max_tokens).toBe(1024);
    expect(body.system).toBeUndefined();

    const errMock = vi.fn(async () => new Response("no", { status: 401 }));
    const errAdapter = new AnthropicLlmAdapter({
      apiKey: "k",
      model: "m",
      fetch: errMock as unknown as typeof fetch,
    });
    await expect(errAdapter.complete(messages)).rejects.toThrow(/HTTP 401/);
  });
});

describe("GoogleLlmAdapter", () => {
  it("maps roles to model/user and hoists the system prompt into systemInstruction", async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) =>
      new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: "hey " }, { text: "there" }] } }],
          usageMetadata: { promptTokenCount: 9, candidatesTokenCount: 2 },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    const adapter = new GoogleLlmAdapter({
      baseUrl: "https://generativelanguage.googleapis.com/v1beta/",
      apiKey: "goog",
      model: "gemini-1.5-flash",
      fetch: fetchMock as unknown as typeof fetch,
    });

    const result = await adapter.complete(
      [
        { role: "system", content: "You are helpful." },
        { role: "user", content: "Hi" },
        { role: "assistant", content: "Hello" },
      ],
      { temperature: 0.5, maxTokens: 128 },
    );

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent",
    );
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe("goog");
    const body = JSON.parse(init.body as string);
    expect(body.systemInstruction).toEqual({ parts: [{ text: "You are helpful." }] });
    expect(body.contents).toEqual([
      { role: "user", parts: [{ text: "Hi" }] },
      { role: "model", parts: [{ text: "Hello" }] },
    ]);
    expect(body.generationConfig).toEqual({ temperature: 0.5, maxOutputTokens: 128 });
    expect(result).toEqual({ text: "hey there", usage: { promptTokens: 9, completionTokens: 2 } });
  });

  it("omits generationConfig when unset and throws on a non-ok response", async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) =>
      new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "x" }] } }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    const adapter = new GoogleLlmAdapter({
      apiKey: "k",
      model: "m",
      fetch: fetchMock as unknown as typeof fetch,
    });
    await adapter.complete([{ role: "user", content: "hi" }]);
    const body = JSON.parse((fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string);
    expect(body.generationConfig).toBeUndefined();

    const errMock = vi.fn(async () => new Response("no", { status: 429 }));
    const errAdapter = new GoogleLlmAdapter({
      apiKey: "k",
      model: "m",
      fetch: errMock as unknown as typeof fetch,
    });
    await expect(errAdapter.complete(messages)).rejects.toThrow(/HTTP 429/);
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

  it("requires an api key for the anthropic and google providers", () => {
    expect(() =>
      createLlmAdapter(LlmSchema.parse({ provider: "anthropic", model: "claude-3-5-sonnet" })),
    ).toThrow(/apiKey is required/);
    expect(() =>
      createLlmAdapter(LlmSchema.parse({ provider: "google", model: "gemini-1.5-flash" })),
    ).toThrow(/apiKey is required/);
  });

  it("creates anthropic and google adapters when keys are present", () => {
    expect(
      createLlmAdapter(
        LlmSchema.parse({ provider: "anthropic", model: "claude-3-5-sonnet", apiKey: "sk-ant" }),
      ),
    ).toBeInstanceOf(AnthropicLlmAdapter);
    expect(
      createLlmAdapter(
        LlmSchema.parse({ provider: "google", model: "gemini-1.5-flash", apiKey: "goog" }),
      ),
    ).toBeInstanceOf(GoogleLlmAdapter);
  });
});
