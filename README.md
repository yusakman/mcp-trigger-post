# mcp-trigger-post

> Open-source (MIT) trigger engine + MCP server that watches social/web sources and
> reacts (reply / post / quote / comment) through the destinations you choose.
> Bring your own API keys. No SaaS, no hosted backend, no vendor lock-in.

Define a trigger in YAML ("reply to any post mentioning my brand"), point it at a
source and a target account, and let the LLM host (Claude / GPT / Gemini) drive the
whole thing over MCP.

## Background: why one MCP instead of many

Automating "watch X, then post to Y" today usually means **stitching together several
MCP servers**: one to gather content (`firecrawl`, `apify`, `rss`, …) and separate,
third-party ones to publish (`buffer`, `hootsuite`, `later`, `upload-post`, …), each with
its own auth, its own tool surface, and the glue between them that you rebuild for every
use case. Even with Claude / GPT / Gemini doing the reasoning, *you* still orchestrate the
plumbing — and every new trigger means wiring the same pieces again.

**mcp-trigger-post collapses all of that into a single MCP server.** Sources and
destinations are plugins inside one engine, so you point your model at *this* MCP, pick
a `provider:` for the source and the target in `triggers.yaml`, and each integration is
written once as a plugin instead of rebuilt for every trigger. The stitching lives in the
plugin registry, not in your prompt — so you describe the logic once instead of
reassembling MCPs per trigger.

To be precise: this replaces the *orchestration* of those integrations, not the underlying
platform work. Providers still talk to real APIs and still need real credentials — the
difference is that work happens once, in one place, instead of in every prompt and every
workflow.

> [!IMPORTANT]
> **Pre-alpha.** Phases 1–5 are runnable: the CLI vertical slice and the **stdio MCP server**
> that exposes the same engine to an LLM host, a provider-agnostic LLM layer
> (OpenAI / Anthropic / Google / OpenAI-compatible / local), and the official integrations —
> **Bluesky** (scan + post/reply/quote), **Reddit** (scan + post/comment), and **Firecrawl**
> (web scrape / search), plus the `apify` source and `bundlesocial` fan-out target.
> X/Twitter and LinkedIn are covered through those generic providers rather than dedicated
> packages — see the [roadmap](docs/ROADMAP.md).

## Documentation

User-facing guides (getting started, configuration, providers, MCP, examples) are built
with Starlight from [`apps/docs`](apps/docs). The design docs live in-repo:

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
  mcp/    @mcp-trigger-post/mcp    MCP server (stdio): tools + resources
  cli/    @mcp-trigger-post/cli    CLI runner (start/run/queue/approve/reject/status)
  integrations/
    provider-kit/   @mcp-trigger-post/provider-kit   shared toolkit (http, errors, defineProvider)
    providers/      @mcp-trigger-post/providers      registers the official providers as built-ins
    rss/            @mcp-trigger-post/rss            source: poll RSS/Atom feeds
    apify/          @mcp-trigger-post/apify          source: run Actors, map items → Posts
    firecrawl/      @mcp-trigger-post/firecrawl      source: scrape pages / search the web → Posts
    bundlesocial/   @mcp-trigger-post/bundlesocial   target: fan a post out to many networks
    bluesky/        @mcp-trigger-post/bluesky        scan + post/reply/quote (AT Protocol)
    reddit/         @mcp-trigger-post/reddit         scan + post/comment (OAuth2)
apps/
  docs/   @mcp-trigger-post/docs   Starlight documentation site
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
  social: { provider: bundlesocial, auth: { apiKey: "${BUNDLESOCIAL_API_KEY:-}" } }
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
`defaults.llm` (OpenAI / Anthropic / Google / OpenAI-compatible / local) to have a model
write the reply.


## Use it from an LLM host (MCP)

The same engine ships as a stdio MCP server (`@mcp-trigger-post/mcp`, bin
`mcp-trigger-post-mcp`). Point a host (Claude Desktop, Cursor, VS Code, ...) at it:

```json
{
  "mcpServers": {
    "mcp-trigger-post": {
      "command": "node",
      "args": ["packages/mcp/dist/index.js", "--config", "triggers.yaml"],
      "env": { "OPENAI_API_KEY": "${OPENAI_API_KEY}" }
    }
  }
}
```

The model then drives the engine over MCP:

- **tools** — `list_triggers`, `get_trigger`, `upsert_trigger`, `delete_trigger`,
  `run_trigger_now`, `test_source`, `list_pending`, `draft_reply`, `approve_reply`,
  `edit_and_approve`, `reject_reply`, `list_providers`, `get_status`
- **resources** — `trigger://config`, `queue://pending`, `log://actions`

So a host can describe a trigger in natural language, write it to `triggers.yaml`, dry-run
it, and approve the replies it produces. Trigger configs are written surgically (comments
preserved), secrets are redacted from `trigger://config`, and all server logs go to
**stderr** so stdout stays a clean JSON-RPC channel.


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
