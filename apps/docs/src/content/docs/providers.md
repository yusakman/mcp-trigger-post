---
title: Providers
description: The sources and targets that ship built-in, and how to add your own.
---

Providers are the plugin seams — adding a network never requires changing the core. Each provider is a small module (`id`, `kind`, `capabilities`, `optionsSchema`, `create`) that implements `scan()` (source), `publish()` (target), or both.

## Built-in sources

| Provider | Package | Capabilities |
| --- | --- | --- |
| `rss` | `@mcp-trigger-post/rss` | Poll RSS/Atom feeds (no auth) |
| `apify` | `@mcp-trigger-post/apify` | Run Actors/tasks and map items → Posts |
| `firecrawl` | `@mcp-trigger-post/firecrawl` | Scrape a page watchlist (content-addressed) or search the web |
| `bluesky` | `@mcp-trigger-post/bluesky` | Scan via search / author feed / timeline / mentions |
| `reddit` | `@mcp-trigger-post/reddit` | Scan subreddit listings or search |

## Built-in targets

| Provider | Package | Capabilities |
| --- | --- | --- |
| `bundlesocial` | `@mcp-trigger-post/bundlesocial` | Fan a post out to many networks |
| `bluesky` | `@mcp-trigger-post/bluesky` | Post, reply, quote (AT Protocol) |
| `reddit` | `@mcp-trigger-post/reddit` | Post, comment (OAuth2) |

:::note[X/Twitter and LinkedIn]
These two ship **no dedicated package** on purpose — both are paid, ToS-restricted APIs. X scan/publish rides the generic `apify` source (plus a community Actor), and LinkedIn posting goes through the `bundlesocial` fan-out target.
:::

## Adding a provider

1. Copy an existing integration (e.g. `packages/integrations/rss` for a source, `bundlesocial` for a target).
2. Implement the module with `defineProvider()` from `@mcp-trigger-post/provider-kit` and use `createHttpClient()` for retries, `Retry-After`, and timeouts.
3. Publish it to npm as `mcp-trigger-post-<network>`.
4. Users opt in with `providers: [mcp-trigger-post-<network>]` in `triggers.yaml`.

Third-party integrations can also be delegated to external MCP servers. See the [architecture design doc](https://github.com/yusakman/mcp-trigger-post/blob/main/docs/ARCHITECTURE.md) for the full provider contract.
