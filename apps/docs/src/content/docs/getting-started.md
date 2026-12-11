---
title: Getting started
description: Install mcp-trigger-post, write a trigger, and run it end-to-end.
---

mcp-trigger-post is a long-running **local** worker. It scans sources on a schedule, dedupes against local state (SQLite), matches trigger conditions (cheap predicates first, an LLM judge last), then either queues an action for human approval or posts it — always under rate limits and per-author cooldowns enforced in code, never in the prompt.

## How it works

```
Source  ──scan──►  Post  ──match──►  MatchEvent  ──plan──►  Action  ──deliver──►  Target
(provider)        (canonical)       (trigger)     (reply/post)       (provider)
```

- **Thin core, fat plugins.** Each network is a plugin implementing one small interface.
- **MCP-first.** The model configures and operates the engine over stdio.
- **Approval by default.** Auto-posting is opt-in per trigger.
- **Runs on your machine.** No hosted backend, no accounts, no telemetry.

## Requirements

- **Node.js ≥ 20**
- An LLM API key (optional — you can dry-run with a template reply and no keys)

## Install

The CLI ships as `@mcp-trigger-post/cli` (bin `mcp-trigger-post`):

```bash
npx @mcp-trigger-post/cli --help
```

Or install it globally:

```bash
npm install -g @mcp-trigger-post/cli
```

## Write a trigger

Create a `triggers.yaml`. Point a source at a target and describe the match:

```yaml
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
```

Without an LLM configured, the reply text comes from `action.llm.template`. Configure `defaults.llm` (see [Configuration](/configuration/)) to have a model write the reply.

## Run it

```bash
# Preview matches without writing anything
npx @mcp-trigger-post/cli -c triggers.yaml run mentions --dry-run

# Watch and queue actions (approval by default)
npx @mcp-trigger-post/cli -c triggers.yaml start

# Review and decide on pending actions
npx @mcp-trigger-post/cli -c triggers.yaml queue
```

Every trigger is always dry-runnable: `run --dry-run` shows what would match without publishing anything.

## Next steps

- [Configuration](/configuration/) — the `triggers.yaml` reference.
- [Providers](/providers/) — the sources and targets that ship built-in.
- [MCP](/mcp/) — drive the engine from an LLM host.
- [Examples](/examples/) — ready-to-run configs.
