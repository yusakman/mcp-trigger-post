---
title: Examples
description: Ready-to-run triggers.yaml configs, one directory each.
---

Ready-to-run `triggers.yaml` configs — one directory each. Copy one, set the environment variables it lists, and point the CLI at its config file.

```bash
npx @mcp-trigger-post/cli -c examples/rss-hn-keyword-reply/triggers.yaml run --dry-run
```

| Example | Source → target | Demonstrates | Keys to run |
| --- | --- | --- | --- |
| `rss-hn-keyword-reply` | `rss` (Hacker News) → `bundlesocial` | keyword/regex match, template reply, approval queue | **none to dry-run**; posting needs bundle.social |
| `reddit-brand-monitor` | `reddit` → `reddit` | app-only scan + user-grant comment, `minScore`, per-author cooldown | Reddit + OpenAI |
| `bluesky-mention-auto` | `bluesky` → `bluesky` | mention scanning, LLM-judged match, **opt-in auto-post** under rate limits | Bluesky + Anthropic |
| `firecrawl-page-watch` | `firecrawl` → `bundlesocial` | watch a page for changes (content-addressed), LLM-judged change, LinkedIn/X fan-out | Firecrawl + OpenAI + bundle.social |

Browse the configs in the [repository](https://github.com/yusakman/mcp-trigger-post/tree/main/examples). Every `triggers.yaml` is loaded in CI, so the set stays valid against the v1 schema.

## Notes

- **`${VAR:-}` fallbacks.** A bare `${VAR}` throws when unset; examples that must load without credentials use `${VAR:-}` (empty default). Replace it with `${VAR}` to make the value required.
- **Approval is the default.** Every example queues for human approval except `bluesky-mention-auto`, which opts into `mode: auto` and stays bounded by rate limits.
