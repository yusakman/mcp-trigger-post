# Changelog

All notable changes to this project are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project aims to
follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- **Hosting seams** for embedded/hosted deployments. The `Store` contract is now asynchronous
  (the SQLite driver simply returns already-resolved values), storage drivers are chosen through
  `createStore` — the `driver` union gains `postgres` plus a registry (`registerStoreDriver`) —
  and the new `@mcp-trigger-post/store-postgres` package implements it with a table `prefix` and
  row-level `tenant` scoping for multi-tenant state. `EngineOptions` gains `persist` (replace the
  `triggers.yaml` writer with a database) and `resolveAuth` (inject decrypted per-tenant secrets
  at run time), the loader gains `resolveConfig` for object configs, `createEngine`'s trigger
  CRUD is async, and `PublishMode`/`Capability` gain a `repost` value.
- Ready-to-run `examples/`, one config per integration: `rss-hn-keyword-reply` (dry-runs with
  no keys), `reddit-brand-monitor`, `bluesky-mention-auto` (opt-in auto-post), and
  `firecrawl-page-watch` (content-addressed page-change detection → fan-out). Each ships a
  `triggers.yaml`, a README and a `.env.example`; `examples/config.test.ts` loads every config
  in CI so the set stays valid.
- Phase 5 harder networks: `@mcp-trigger-post/firecrawl`, a `source` provider that watches the
  web through Firecrawl. `scan: scrape` re-reads a configured `urls` watchlist and
  content-addresses each page (`<url>#<hash>`), so a *changed* page fires as a new post — the
  basis of "watch this page" triggers; `scan: search` runs a query and maps each hit to a post.
  Registered as a built-in in `@mcp-trigger-post/providers`. X/Twitter and LinkedIn ship
  **no package**: X scan/publish rides the generic `apify` source (plus a community Actor) and
  LinkedIn posting goes through the `bundlesocial` fan-out target.
- Phase 4 LLM depth: `AnthropicLlmAdapter` (Anthropic Messages API) and `GoogleLlmAdapter`
  (Gemini `generateContent`), both dependency-free `fetch` adapters plugged into
  `createLlmAdapter`. The system prompt is hoisted to Anthropic's `system` param /
  Gemini's `systemInstruction`, `max_tokens` is defaulted for Anthropic, assistant turns
  map to Gemini's `model` role, and token usage is normalized across all providers.
- Phase 3 free-API integrations:
  - `@mcp-trigger-post/bluesky` — AT Protocol provider (kind `both`): scan via search /
    author feed / home timeline / mentions, and publish posts, replies and quotes with a free
    app password. Replies resolve the parent's `cid` and thread root; links in generated text
    become `app.bsky.richtext.facet#link` facets.
  - `@mcp-trigger-post/reddit` — Reddit provider (kind `both`): scan subreddit listings or
    search (app-only token) and post self-posts or comments (user grant). `sourceId` is the
    submission fullname (`t3_…`), i.e. the `thing_id` the comment API expects.
  - Both are registered in `@mcp-trigger-post/providers` as built-ins.
- `@mcp-trigger-post/provider-kit`: `HttpClient` now supports url-encoded `form` request
  bodies (`application/x-www-form-urlencoded`), needed for OAuth2 token/form endpoints.
- Phase 2 MCP server (`@mcp-trigger-post/mcp`): a real stdio server built on
  `@modelcontextprotocol/sdk` exposing the full tool/resource surface — trigger CRUD,
  `run_trigger_now` / `test_source`, the approval tools, `list_providers` and `get_status`,
  plus `trigger://config` / `queue://pending` / `log://actions` resources. It runs the
  scheduler, logs to stderr, redacts secrets and rebuilds the schedule on config changes.
- Engine management API on `@mcp-trigger-post/core`: `getTrigger` / `upsertTrigger` /
  `deleteTrigger` (persisted to `triggers.yaml`), `testSource`, `draftReply`, `editAction`,
  `listActions`, `getAction` and `getStatus` (per-trigger rate budget + last-run info).
- Comment-preserving config writer (`upsertTriggerInFile` / `deleteTriggerInFile`) built on
  the `yaml` document model; only the matching trigger entry is touched.
- Actions now store a `raw`-free snapshot of the source post, so `draft_reply` can
  regenerate a reply without the original object.
- `Store.listActions` for listing actions (newest first, optionally by status).
- Phase 1 vertical slice: a runnable `scan → dedupe → match → policy → draft → queue/post`
  engine in `@mcp-trigger-post/core` (`createEngine`, `createScheduler`).
- Match engine: `keywords` / `regex` / `language` / `author` / `notAuthor` / `minScore`
  conditions composed via `any` / `all` / `not`, plus an LLM-judge condition and reply drafting.
- Policy engine: `approval` / `auto` / `block` with hourly/daily rate limits, per-author
  cooldowns and `blockIf` topic/word screening — all enforced in code.
- LLM layer: `TemplateLlmAdapter` (offline fallback), `OpenAiCompatibleLlmAdapter`
  (OpenAI / OpenAI-compatible / local servers) and `createLlmAdapter`.
- RSS/Atom source provider (`@mcp-trigger-post/rss`) with a dependency-free feed reader.
- CLI (`@mcp-trigger-post/cli`): `start`, `run`, `queue`, `approve`, `reject`, `status`.
- `Store.findAction` for looking up an action by its `(trigger, provider, source)` key.

## [0.0.0] - 2026-12-01

### Added

- Phase 0 skeleton: pnpm monorepo with `@mcp-trigger-post/core`, `-mcp` and `-cli`.
- Core domain types (`Post`, scan/publish requests) and the `ProviderModule` plugin
  contract with a builtin/npm resolver.
- Zod v1 config schema with a YAML/JSON loader, `${VAR}` interpolation and a
  secret-redaction helper.
- SQLite `Store`: post dedup, scan cursors, idempotent actions, rate events and
  per-author cooldowns (WAL, versioned migrations).
- Interface seams for the engine runner/scheduler, matchers, policy and LLM adapters.
- Unit tests (vitest) and a lint → typecheck → test → build CI workflow.
