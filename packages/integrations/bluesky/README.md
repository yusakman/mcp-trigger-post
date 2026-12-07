# @mcp-trigger-post/bluesky

Bluesky ([AT Protocol](https://atproto.com)) provider — scan posts and publish
posts, replies and quotes. Auth is a handle plus a free **app password**: no OAuth flow, which
makes Bluesky the first full scan+post network after the reference RSS source.

- **Kind:** `both`
- **Capabilities:** `scan`, `post`, `reply`, `quote`
- **Auth:** `identifier` (handle or DID) + `password` (an app password)
- **Hosts:** `pdsUrl` (session + writes) and `appviewUrl` (public read/search)

> Create an app password at **Settings → App Passwords** in the Bluesky app. Never use your
> main account password, and never put either in the config file — reference env vars instead.

## Config

```yaml
sources:
  bsky-mentions:
    provider: bluesky
    auth:
      identifier: ${BSKY_HANDLE}
      password: ${BSKY_APP_PASSWORD}
    options:
      scan: search                          # search | author | timeline | mentions
      search:
        query: "acme.io"
        sort: latest                        # latest | top
        lang: en                            # optional
      limit: 50                             # 1..100

targets:
  my-bsky:
    provider: bluesky
    auth:
      identifier: ${BSKY_HANDLE}
      password: ${BSKY_APP_PASSWORD}
    options:
      langs: [en]

triggers:
  - name: bsky-brand-mentions
    sources: [bsky-mentions]
    every: 5m
    match: { any: [{ keywords: ["acme"] }] }
    action:
      target: my-bsky
      mode: reply                           # reply | post | quote
```

## Options

| Field        | Type                                                | Default                          | Notes |
| ------------ | --------------------------------------------------- | -------------------------------- | ----- |
| `scan`       | `search \| author \| timeline \| mentions`          | `search`                         | Feed a scan reads. |
| `search`     | `{ query, sort?, lang?, since?, until? }`           | —                                | Required when `scan: search`. |
| `actor`      | `string`                                            | —                                | Handle/DID; required when `scan: author`. |
| `filter`     | author-feed filter enum                             | `posts_no_replies`               | Only used when `scan: author`. |
| `limit`      | `number` (1–100)                                    | `50`                             | Items per scan. |
| `pdsUrl`     | `string` (URL)                                       | `https://bsky.social`            | Your PDS/home server. |
| `appviewUrl` | `string` (URL)                                       | `https://public.api.bsky.app`    | Public AppView for read/search. |
| `langs`      | `string[]`                                          | `[]`                             | Language tags set on created posts. |

## Notes

- **Scan modes.** `search` uses `app.bsky.feed.searchPosts` (public AppView); `author` uses
  `getAuthorFeed`; `timeline` reads your home feed; `mentions` reads
  `listNotifications`, filtered to `mention` / `reply` / `quote`.
- **Pagination** is cursor-based; the opaque `nextCursor` is stored per trigger.
- **Replies** require the parent's `cid`, which the engine does not carry. The provider
  refetches it via `getRecord` and — when the parent is itself a reply — reuses its thread
  `root`, so replies land in the right thread.
- **Facets.** Links in generated text are turned into `app.bsky.richtext.facet#link` facets
  (UTF-8 byte offsets) so they render as clickable. Mentions/hashtags are left as plain text
  to keep the provider thin.
- A `post` maps to `sourceId = <at-uri>`, which is what a later reply quotes back to the API.
