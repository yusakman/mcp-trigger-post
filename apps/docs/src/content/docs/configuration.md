---
title: Configuration
description: The triggers.yaml reference — sources, targets, triggers, matching, and policy.
---

A trigger is defined declaratively in `triggers.yaml`. Secrets are referenced with `${VAR}` and resolved from the environment — values are never written to disk.

```yaml
version: 1

defaults:
  llm: { provider: openai, model: gpt-4o-mini, apiKey: ${OPENAI_API_KEY} }
  storage: { driver: sqlite, path: ./.mcp-trigger-post/state.db }
  policy:
    mode: approval            # approval | auto
    rateLimit: { maxPerHour: 5, maxPerDay: 30 }

sources:
  reddit-main:
    provider: reddit
    auth:
      clientId: ${REDDIT_CLIENT_ID}
      clientSecret: ${REDDIT_CLIENT_SECRET}
    options: { subreddits: [saas, startups], sort: new, limit: 50 }
  rss-blogs:
    provider: rss
    options: { feeds: ["https://news.ycombinator.com/rss"] }

targets:
  my-bluesky: { provider: bluesky, auth: { handle: ${BSKY_HANDLE}, password: ${BSKY_APP_PASSWORD} } }
  social:     { provider: bundlesocial, auth: { apiKey: ${BUNDLESOCIAL_API_KEY} } }

triggers:
  - name: brand-mentions
    sources: [reddit-main, rss-blogs]
    schedule: "*/5 * * * *"          # or: every: 5m
    match:
      any:                            # OR across branches
        - keywords: ["acme", "acme.io"]
        - regex: "(?i)\\bacme\\s+(app|tool)\\b"
        - llm: { prompt: "Does this post mention or ask about the product Acme?", threshold: 0.7 }
      all:                            # AND
        - language: [en]
        - minScore: 1
        - notAuthor: ["acmebot"]
    action:
      target: my-bluesky
      mode: reply                     # reply | post | quote | dm | comment
      replyTo: original               # reply in-thread to the matched post
      llm:
        persona: "Friendly Acme founder. Helpful, never spammy, disclose affiliation."
        maxChars: 300
      policy:
        mode: approval
        cooldownPerAuthor: 7d
        blockIf: ["politics", "nsfw"]
```

## Sections

| Key | Purpose |
| --- | --- |
| `defaults` | Shared `llm`, `storage`, and `policy` applied to every trigger. |
| `sources` | Named scan providers (`provider` + `auth` + `options`). |
| `targets` | Named publish providers. |
| `triggers` | The rules: `sources`, a schedule (`every` or cron), `match`, and `action`. |
| `providers` | Extra provider packages to load by npm name (e.g. `mcp-trigger-post-mastodon`). |

## Matching

Conditions compose with `any` (OR), `all` (AND), and `not`. Cheap predicates run first; the LLM judge runs last. Shipped condition types:

- `keywords` / phrases and `regex`
- `language`, `channel`, and `author` filters — including `notAuthor`
- engagement/metrics thresholds (`minScore`, likes, …)
- `llm` — a semantic judge with a prompt and `threshold`

## Actions & policy

| Field | Purpose |
| --- | --- |
| `action.mode` | `reply`, `post`, `quote`, `dm`, or `comment`. |
| `action.replyTo` | Reply in-thread to the matched post. |
| `action.llm` | `persona`, `maxChars`, and template fallback for the generated text. |
| `action.policy.mode` | `approval` (default, human-in-the-loop) or `auto`. |
| `action.policy.cooldownPerAuthor` | Per-author quiet period (e.g. `7d`). |
| `action.policy.blockIf` | Blocked topics/words. |

:::caution[Policy is enforced in code]
Rate limits, cooldowns, and approval live **below** the LLM layer. A model cannot bypass them with prompting, and auto-posting is opt-in per trigger.
:::

The full schema, contracts, and rationale live in the [roadmap design doc](https://github.com/yusakman/mcp-trigger-post/blob/main/docs/ROADMAP.md).
