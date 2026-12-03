# mcp-trigger-post

> Open-source (MIT) trigger engine + MCP server that watches social/web sources and
> reacts (reply / post / quote / comment) through the destinations you choose.
> Bring your own API keys. No SaaS, no hosted backend, no vendor lock-in.

Define a trigger in YAML ("reply to any post mentioning my brand"), point it at a
source and a target account, and let the LLM host (Claude / GPT / Gemini) drive the
whole thing over MCP.

> [!IMPORTANT]
> **Pre-alpha.** The Phase 1 vertical slice is runnable end-to-end from the CLI:
> an RSS source → keyword match → LLM/template reply → approval queue (or auto-post) →
> delivery. The provider seam (`apify` source, `bundlesocial` target) has landed, but the
> **MCP server is still a placeholder** (Phase 2). See the [roadmap](docs/ROADMAP.md).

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
  cli/    @mcp-trigger-post/cli    CLI runner (start/run/queue/approve/reject/status)
  integrations/
    provider-kit/   @mcp-trigger-post/provider-kit   shared toolkit (http, errors, defineProvider)
    providers/      @mcp-trigger-post/providers      registers the official providers as built-ins
    rss/            @mcp-trigger-post/rss            source: poll RSS/Atom feeds
    apify/          @mcp-trigger-post/apify          source: run Actors, map items → Posts
    bundlesocial/   @mcp-trigger-post/bundlesocial   target: fan a post out to many networks
docs/     design docs (roadmap + architecture)
```

## Quickstart

Requires **Node ≥ 20** and **pnpm**. The quickest end-to-end run needs no API keys:

```bash
pnpm install && pnpm build

cat > triggers.yaml <<'YAML'
version: 1
defaults:
  storage: { driver: sqlite, path: ./.mcp-trigger-post/state.db }
sources:
  hn: { provider: rss, options: { feeds: ["https://news.ycombinator.com/rss"] } }
targets:
  social: { provider: bundlesocial, auth: { token: "${BUNDLESOCIAL_TOKEN}" } }
triggers:
  - name: mentions
    sources: [hn]
    every: 5m
    match: { any: [{ keywords: ["your-brand"] }] }
    action:
      target: social
      mode: reply
      llm: { template: "Thanks for the mention!" }
YAML

node packages/cli/dist/index.js run mentions --dry-run   # preview matches, no writes
node packages/cli/dist/index.js start                    # watch and queue (approval by default)
node packages/cli/dist/index.js queue                    # list pending actions
```

Without an LLM configured, the reply text comes from `action.llm.template`; configure
`defaults.llm` (OpenAI / OpenAI-compatible / local) to have a model write the reply.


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
