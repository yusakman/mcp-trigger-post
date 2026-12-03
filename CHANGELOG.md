# Changelog

All notable changes to this project are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project aims to
follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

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
