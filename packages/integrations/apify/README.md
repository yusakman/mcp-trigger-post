# @mcp-trigger-post/apify

Apify **source** provider. Runs an [Apify](https://apify.com) Actor or task and maps the
resulting dataset items onto the engine's canonical `Post`, so any scraper becomes a trigger
source without touching the core.

- **Kind:** `source`
- **Capabilities:** `scan`
- **Auth:** `token` (your Apify API token)
- **Endpoint:** `POST /v2/{actors|actor-tasks}/:id/run-sync-get-dataset-items`

## Config

```yaml
sources:
  apify-mentions:
    provider: apify
    auth:
      token: ${APIFY_TOKEN}
    options:
      actorId: "apify~google-search-scraper"   # or a task id
      task: false                              # true -> /actor-tasks
      maxItems: 50
      order: desc                              # newest first
      input:                                   # the Actor's INPUT payload
        queries: "acme.io"
      map:                                     # dot-paths into each dataset item
        sourceId: id
        url: url
        text: text
        createdAt: createdAt
        authorId: author.id
        authorHandle: author.username
        authorName: author.name
```

`options.map` is optional — the defaults above match common social/web Actors. Point each key
at a dot-path in the item your Actor returns (e.g. `author.username`, `tweet.createdAt`).
Missing fields fall back to sensible values (`sourceId` → `item-<index>`, `createdAt` → now,
`url`/`text` → empty).

## Notes

- Runs synchronously; Apify caps this endpoint at 300s. For longer scrapes, run the Actor on a
  schedule and use a dataset-based scan instead.
- Pagination is offset-based via the scan `cursor` (`nextCursor` is the next offset).
