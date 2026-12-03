# mcp-trigger-post

> Open-source (MIT) trigger engine + MCP server that watches social/web sources and
> reacts (reply / post / quote / comment) through the destinations you choose.
> Bring your own API keys. No SaaS, no hosted backend, no vendor lock-in.

Define a trigger in YAML ("reply to any post mentioning my brand"), point it at a
source and a target account, and let the LLM host (Claude / GPT / Gemini) drive the
whole thing over MCP.

> [!IMPORTANT]
> **Pre-alpha.** Phase 0 (the foundation) is complete and the repo builds, lints and
> tests clean — but the engine is **not yet runnable end-to-end**. The first provider
> integrations (`apify` source, `bundlesocial` target) have landed, but the runner and the
> MCP server are still placeholders. See the [roadmap](docs/ROADMAP.md) for what lands next.

## Documentation

| Doc                                       | Contents                                                                                  |
| ----------------------------------------- | ----------------------------------------------------------------------------------------- |
| [docs/ROADMAP.md](docs/ROADMAP.md)         | Pitch, scope, locked decisions, config/provider contracts, phased roadmap                  |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | System context, runtime pipeline, monorepo layout, store schema, threat model            |

## How it works

```
Source  ──scan──►  Post  ──match──►  MatchEvent  ──plan──►  Action  ──deliver──►  Target
(provider)        (canonical)       (trigger)     (reply/post)       (provider)
```

The engine is a long-running **local** worker. It scans sources on a schedule, dedupes
against local state (SQLite), matches trigger conditions (cheap predicates first, an
LLM judge last), then either queues an action for human approval or posts it — always
under rate limits and per-author cooldowns enforced in code, never in the prompt.

- **Thin core, fat plugins.** Each network is a plugin implementing one small
  interface, so a platform API change bumps one package, not the core.
- **MCP-first.** The model configures and operates the engine over stdio — natural
  language in, live triggers out.
- **Approval by default.** Auto-posting is opt-in per trigger.
- **Runs on your machine.** No hosted backend, no accounts, no telemetry.

## Repository layout

```
packages/
  core/   @mcp-trigger-post/core   trigger engine: config, providers, match, policy, store
  mcp/    @mcp-trigger-post/mcp    MCP server (stdio)                 — placeholder, Phase 2
  cli/    @mcp-trigger-post/cli    CLI runner (start/run/queue/approve) — placeholder, Phase 1
  integrations/
    provider-kit/   @mcp-trigger-post/provider-kit   shared toolkit (http, errors, defineProvider)
    providers/      @mcp-trigger-post/providers      registers the official providers as built-ins
    apify/          @mcp-trigger-post/apify          source: run Actors, map items → Posts
    bundlesocial/   @mcp-trigger-post/bundlesocial   target: fan a post out to many networks
docs/     design docs (roadmap + architecture)
```

## Development

Requires **Node ≥ 20** and **pnpm**.

```bash
pnpm install
pnpm typecheck   # tsc across packages
pnpm lint        # eslint
pnpm test        # vitest
pnpm build       # tsup -> dist/
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for the plugin contribution flow.

## License

[MIT](LICENSE)
