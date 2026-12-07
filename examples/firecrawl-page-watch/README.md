# Watch a page for changes with Firecrawl

Scrapes a watchlist of pages each hour, detects when one of them **changes**, asks an LLM
whether the change is announcement-worthy, drafts a short post, and queues it for fan-out to
LinkedIn + X through bundle.social.

- **Source:** `firecrawl` (`scan: scrape`)
- **Target:** `bundlesocial`
- **Keys:** `FIRECRAWL_API_KEY`, `OPENAI_API_KEY`, `BUNDLESOCIAL_API_KEY`, `BUNDLESOCIAL_TEAM_ID`

## How change detection works

The `firecrawl` provider sets each page's `sourceId` to `<url>#<content-hash>`. The engine
dedupes on `sourceId`, so a page is only surfaced again when its text actually changes — which
is what makes "watch this page" triggers work. Unchanged pages are scraped but ignored.

## Run it

Set the variables from [`.env.example`](.env.example) in your environment, replace the
`example.com` URLs with real pages, then:

```bash
# from the repo root
pnpm install && pnpm build

# first sighting + preview of any change (writes nothing)
node packages/cli/dist/index.js -c examples/firecrawl-page-watch/triggers.yaml \
  run firecrawl-pricing-watch --dry-run

# watch hourly and queue announcements
node packages/cli/dist/index.js -c examples/firecrawl-page-watch/triggers.yaml start
node packages/cli/dist/index.js -c examples/firecrawl-page-watch/triggers.yaml queue
```

## Make it yours

- Swap `scan: scrape` for `scan: search` to react to web search results instead of a watchlist.
- Publish to a single network by pointing `action.target` at e.g. `bluesky` instead of `social`.
