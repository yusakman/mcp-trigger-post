# @mcp-trigger-post/rss

RSS/Atom **source** provider: poll feeds and normalise their entries onto the canonical
[`Post`](https://github.com/yusakman/mcp-trigger-post) shape. No auth, which makes it the
quickest integration to run the engine against.

## Configure

```yaml
sources:
  blogs:
    provider: rss
    options:
      feeds:
        - https://news.ycombinator.com/rss
        - https://example.com/blog/atom.xml
      # optional
      maxItems: 50
      userAgent: mcp-trigger-post/0.0.0
```

## Options

| Field       | Type       | Default | Notes                                                   |
| ----------- | ---------- | ------- | ------------------------------------------------------- |
| `feeds`     | `string[]` | —       | Feed URLs to poll (RSS 2.0 or Atom). At least one.      |
| `maxItems`  | `number`   | —       | Cap on total entries returned per scan, across all feeds. |
| `userAgent` | `string`   | —       | Sent as the `User-Agent` header.                        |

## Notes

- `sourceId` is namespaced as `<feed-url>#<entry-id>` so the same entry id in two feeds
  never collides in the dedup store.
- Feeds are naturally bounded, so a scan returns everything with `hasMore: false`; repeats
  are removed by the engine's dedup step, not by cursors.
- The feed reader (`src/parse.ts`) is a small, tolerant RSS 2.0 / Atom reader rather than a
  full XML parser. It handles the common element names, CDATA and entities; swap it for a
  real parser if you need full XML semantics.
