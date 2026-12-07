# Reply to Hacker News brand mentions

Watches Hacker News (plus an HN search feed) for posts that mention **acme**, matches them
with keyword/regex conditions, drafts a reply, and queues it for approval before fanning it
out to Bluesky + LinkedIn through bundle.social.

- **Source:** `rss` — no auth
- **Target:** `bundlesocial`
- **Keys:** none to dry-run; `BUNDLESOCIAL_API_KEY` + `BUNDLESOCIAL_TEAM_ID` to publish

## Run it

```bash
# from the repo root
pnpm install && pnpm build

# preview matches — no network writes, no keys required
node packages/cli/dist/index.js -c examples/rss-hn-keyword-reply/triggers.yaml \
  run hn-brand-mentions --dry-run

# go live (approval queue) — set BUNDLESOCIAL_API_KEY / BUNDLESOCIAL_TEAM_ID first
node packages/cli/dist/index.js -c examples/rss-hn-keyword-reply/triggers.yaml start
node packages/cli/dist/index.js -c examples/rss-hn-keyword-reply/triggers.yaml queue
```

`approve <actionId>` posts a queued reply; `reject <actionId> [reason]` drops it.

## Make it yours

- Swap `acme` / `acme.io` in `match.any` and add feeds under `sources.hacker-news.options.feeds`.
- Configure `defaults.llm` (OpenAI / Anthropic / Google / local) to have a model write the reply
  instead of the fixed `llm.template`.
- Point `action.target` at a single-network target (e.g. `bluesky`) to skip the fan-out.
