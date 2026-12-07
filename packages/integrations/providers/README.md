# @mcp-trigger-post/providers

The first-party provider bundle. It registers the official integrations (`rss`, `apify`,
`firecrawl`, `bundlesocial`, `bluesky`, `reddit`) as **built-ins** so a user can reference
them by id without an npm lookup, while keeping the core free of any dependency on specific
networks.

```ts
import { createRegistry, loadProviderModules } from "@mcp-trigger-post/core";
import { builtinProviders, builtinProviderMap } from "@mcp-trigger-post/providers";

const registry = createRegistry(builtinProviders);

// or, letting the config's `providers:` list resolve extra npm packages on top:
const modules = await loadProviderModules(ids, { builtins: builtinProviderMap });
```

| Export | Purpose |
| --- | --- |
| `builtinProviders` | `ProviderModule[]` for the official integrations. |
| `builtinProviderMap` | The same modules keyed by id, for the loader's `builtins` option. |

Adding a provider to the built-in set is a one-line change here — the core, MCP server and
CLI are untouched, which is the "thin core, fat plugins" rule in practice.
