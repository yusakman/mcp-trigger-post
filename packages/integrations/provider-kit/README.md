# @mcp-trigger-post/provider-kit

The shared toolkit every provider is built on. Import it instead of talking to `fetch`
directly so behaviour (auth errors, retries, rate limits, timeouts) is identical across
integrations and a new network stays a thin, reviewable file.

## Surface

| Export | Purpose |
| --- | --- |
| `defineProvider(module)` | Type-checks a module against the core `ProviderModule` contract. |
| `createHttpClient(options)` | `fetch` wrapper with exponential backoff, `Retry-After`, timeouts and JSON parsing. |
| `requiredAuth(auth, key, provider)` | Reads a required auth field or throws a `ProviderError`. |
| `ProviderError` / `RateLimitError` | Typed failures the engine can classify (retry vs. give up). |

## Minimal provider

```ts
import type { ProviderModule, ScanResult } from "@mcp-trigger-post/core";
import { createHttpClient, defineProvider, requiredAuth } from "@mcp-trigger-post/provider-kit";
import { z } from "zod";

const optionsSchema = z.object({ endpoint: z.string().url() });
type Options = z.infer<typeof optionsSchema>;

export const exampleProvider: ProviderModule<Options> = defineProvider({
  id: "example",
  kind: "source",
  capabilities: ["scan"],
  optionsSchema,
  create(cfg, ctx) {
    const http = createHttpClient({
      provider: "example",
      baseUrl: cfg.options.endpoint,
      headers: { authorization: `Bearer ${requiredAuth(cfg.auth, "token", "example")}` },
      fetch: ctx.fetch,
    });
    return {
      async scan(req): Promise<ScanResult> {
        const { data } = await http.request<{ items: unknown[] }>({ path: "/items" });
        return { posts: [], hasMore: false };
      },
    };
  },
});
```

## Testability

`createHttpClient({ fetch })` accepts a fetch stub, and `RuntimeContext.fetch` lets providers
honour an injected implementation. This is how the bundled integrations are unit-tested
without touching the network.
