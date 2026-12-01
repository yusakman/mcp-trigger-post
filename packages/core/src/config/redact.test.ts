import { describe, expect, it } from "vitest";
import { REDACTED, redact } from "./redact";

describe("redact", () => {
  it("masks secret-looking string values", () => {
    const input = {
      provider: "bluesky",
      auth: {
        handle: "acme.bsky.social",
        password: "app-password",
        clientId: "public-id",
        token: "bearer-xyz",
      },
      llm: { apiKey: "sk-secret", model: "gpt-4o-mini" },
    };

    const safe = redact(input);

    expect(safe.auth.password).toBe(REDACTED);
    expect(safe.auth.token).toBe(REDACTED);
    expect(safe.llm.apiKey).toBe(REDACTED);
    expect(safe.auth.handle).toBe("acme.bsky.social");
    expect(safe.auth.clientId).toBe("public-id");
    expect(safe.llm.model).toBe("gpt-4o-mini");
  });

  it("does not mutate the input", () => {
    const input = { token: "secret" };
    redact(input);
    expect(input.token).toBe("secret");
  });

  it("leaves non-string secrets (e.g. counts) untouched", () => {
    expect(redact({ maxTokens: 100 })).toEqual({ maxTokens: 100 });
  });
});
