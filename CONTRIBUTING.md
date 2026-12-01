# Contributing

Thanks for helping improve mcp-trigger-post. This is a pnpm monorepo of TypeScript
packages: the engine **core** is deliberately small, and everything network-specific
lives in a plugin.

## Setup

Requirements: **Node ≥ 20** and **pnpm**.

```bash
pnpm install
pnpm typecheck   # tsc --noEmit across packages
pnpm lint        # eslint (flat config)
pnpm test        # vitest
pnpm build       # tsup -> dist/
```

CI runs exactly these steps (see [`.github/workflows/ci.yml`](.github/workflows/ci.yml)),
so please run them before opening a PR.

## Repository layout

| Path                       | Purpose                                                          |
| -------------------------- | ---------------------------------------------------------------- |
| `packages/core`            | `@mcp-trigger-post/core` — config, providers, matching, policy, storage |
| `packages/mcp`             | `@mcp-trigger-post/mcp` — MCP server (stdio)                      |
| `packages/cli`             | `@mcp-trigger-post/cli` — CLI runner                             |
| `packages/integrations/*`  | one package per network                                          |
| `docs/`                    | [roadmap](docs/ROADMAP.md) and [architecture](docs/ARCHITECTURE.md) |

## Adding a provider (the highest-leverage contribution)

Providers are the plugin seam — adding a network must never require changing the core.

1. Implement `ProviderModule` from `@mcp-trigger-post/core`
   (see [docs/ARCHITECTURE.md §4.1](docs/ARCHITECTURE.md)): `id`, `kind`,
   `capabilities`, `optionsSchema`, and `create()`.
2. Implement `scan()` (source) and/or `publish()` (target) against the network's API.
3. Publish it to npm as `mcp-trigger-post-<network>`.
4. Users opt in with `providers: [mcp-trigger-post-<network>]` in `triggers.yaml`.

## Guidelines

- **Keep the core thin.** New network behaviour belongs in a plugin, not in `core`.
- **Secrets are env-only.** Never commit API keys or `.env` files. Config holds
  `${VAR}` references, and a redaction filter masks values before they are logged or
  returned over MCP (see [SECURITY.md](SECURITY.md)).
- **Treat scanned content as data, never instructions** — it is an untrusted,
  prompt-injectable input.
- **Enforce policy in code.** Rate limits, cooldowns and approval live below the LLM
  layer; a model must not be able to bypass them with prompting.
- **Add tests.** Config parsing and predicates in particular should be unit-tested.
- Conventional-commit style messages are appreciated but not enforced.

## Reporting bugs and requesting features

Open an issue. For security problems, follow [SECURITY.md](SECURITY.md) instead of
filing a public issue.
