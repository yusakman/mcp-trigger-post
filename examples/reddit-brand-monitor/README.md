# Monitor Reddit for brand mentions

Searches Reddit for mentions of **acme**, filters by score and author, drafts a persona reply,
and queues a comment on the matched submission for approval.

- **Source:** `reddit` (app-only scan)
- **Target:** `reddit` (user-grant comment)
- **Keys:** `REDDIT_CLIENT_ID`, `REDDIT_CLIENT_SECRET`, `REDDIT_USERNAME`, `REDDIT_PASSWORD`,
  `OPENAI_API_KEY`

## Reddit setup

1. Create an app at <https://www.reddit.com/prefs/apps> → type **script**.
2. Copy the client id and secret into `REDDIT_CLIENT_ID` / `REDDIT_CLIENT_SECRET`.
3. Use the developer account (or add a dev) for `REDDIT_USERNAME` / `REDDIT_PASSWORD`.

## Run it

Set the variables from [`.env.example`](.env.example) in your environment, then:

```bash
# from the repo root
pnpm install && pnpm build

# preview matches (scans Reddit, writes nothing)
node packages/cli/dist/index.js -c examples/reddit-brand-monitor/triggers.yaml \
  run reddit-brand-monitor --dry-run

# watch and queue
node packages/cli/dist/index.js -c examples/reddit-brand-monitor/triggers.yaml start
node packages/cli/dist/index.js -c examples/reddit-brand-monitor/triggers.yaml queue
```

## Make it yours

- Swap the broad `search` for a subreddit listing: replace `reddit-search.options.search`
  with `subreddits: [saas, startups]` and keep `sort: new`.
- Tune `match.all[0].minScore` and the per-author cooldown to taste.
