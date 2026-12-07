# @mcp-trigger-post/firecrawl

Firecrawl **source** provider. Watches the web through [Firecrawl](https://firecrawl.dev):
scrape a fixed watchlist of pages, or run a search, and normalise each page into the engine's
canonical `Post` — so any page becomes a trigger source without touching the core.

- **Kind:** `source`
- **Capabilities:** `scan`
- **Auth:** `apiKey` (your Firecrawl API key)
- **Endpoints:** `POST /v1/scrape`, `POST /v1/search`

## Modes

| `scan` | What it does | `sourceId` |
|---|---|---|
| `scrape` | Fetches every URL in `options.urls` and emits one post per page. | `<url>#<content-hash>` |
| `search` | Runs `options.search.query` (or a `keywords` query) and emits one post per result. | `<url>` |

In `scrape` mode the id carries a hash of the page text, so the engine's dedupe fires again
only when the page **changes** — this is what makes "watch this pricing page" triggers work.
In `search` mode the id is the plain URL, so each hit is acted on at most once.

## Config

```yaml
sources:
  # Watch specific pages for changes.
  pricing-watch:
    provider: firecrawl
    auth: { apiKey: ${FIRECRAWL_API_KEY} }
    options:
      scan: scrape
      urls: ["https://acme.io/pricing", "https://acme.io/changelog"]
      onlyMainContent: true
      formats: [markdown]

  # Or search the web for mentions.
  web-buzz:
    provider: firecrawl
    auth: { apiKey: ${FIRECRAWL_API_KEY} }
    options:
      scan: search
      search:
        query: "acme.io"
        tbs: qdr:w          # past week (`qdr:h|d|w|m|y`)
        location: Germany   # optional
      limit: 20
```

## Options

| Key | Default | Notes |
|---|---|---|
| `scan` | `scrape` | `scrape` or `search`. |
| `urls` | `[]` | Pages to watch; required for `scan: scrape`. |
| `search.query` | — | Required for `scan: search` (unless a `keywords` query is passed). |
| `search.tbs` | — | Time filter, e.g. `qdr:d`. |
| `search.location` | — | Location hint. |
| `limit` | `50` | Search `limit` / max urls per scrape. |
| `formats` | `[markdown]` | Requested output formats; `markdown` becomes the post text. |
| `onlyMainContent` | `true` | Strip nav/footer boilerplate. |
| `baseUrl` | `https://api.firecrawl.dev` | Override for a self-hosted Firecrawl. |

## Notes

- A page has no social "author", so the site hostname stands in as the author id/handle and the
  page title (when known) becomes the author name. `context.channel` is the hostname.
- `createdAt` uses the page's `publishedTime`/`modifiedTime` metadata when Firecrawl provides it,
  otherwise the scan time.
- Scans return the full watchlist (no cursor); dedupe is handled by the engine via `sourceId`.
