# Changelog

All notable changes to this project are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project aims to
follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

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
