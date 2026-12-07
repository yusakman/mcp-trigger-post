# Auto-reply to Bluesky mentions

Watches your Bluesky mentions, matches with an English + keyword **or** LLM-judged condition,
and replies automatically — bounded by hard rate limits and a blocked-topic guardrail.

- **Source:** `bluesky` (mentions)
- **Target:** `bluesky` (reply)
- **Keys:** `BSKY_HANDLE`, `BSKY_APP_PASSWORD`, `ANTHROPIC_API_KEY`

> **Auto-posting.** This is the one example that uses `policy.mode: auto`. Posts go out
> without approval, so it is capped at 6/hour and 20/day and blocked on `nsfw`. Change
> `mode: approval` to review each reply first.

## Bluesky setup

Create an **app password** in the Bluesky app (Settings → Privacy and security → App
passwords) and use your handle (e.g. `you.bsky.social`) as `BSKY_HANDLE`.

## Run it

Set the variables from [`.env.example`](.env.example) in your environment, then:

```bash
# from the repo root
pnpm install && pnpm build

# preview what would be auto-posted (writes nothing)
node packages/cli/dist/index.js -c examples/bluesky-mention-auto/triggers.yaml \
  run bsky-mention-auto --dry-run

# watch and auto-reply
node packages/cli/dist/index.js -c examples/bluesky-mention-auto/triggers.yaml start
```

## Make it yours

- Use `scan: search` with `search: { query: "acme.io" }` to watch the whole firehose instead
  of just your mentions.
- Raise `threshold` or add keywords under `match.any` to cut down false positives.
