# @mcp-trigger-post/reddit

Reddit provider — scan subreddit listings or search, and post self-posts or comments via the
OAuth2 API.

- **Kind:** `both`
- **Capabilities:** `scan`, `post`, `comment`, `reply`
- **Auth:** `clientId` + `clientSecret` (required); `username` + `password` **or**
  `refreshToken` for user-context actions
- **Hosts:** `baseUrl` (`https://oauth.reddit.com`) and `tokenUrl`

## Creating an app

1. Go to <https://www.reddit.com/prefs/apps> → **create another app…**
2. Choose type **script** (needed for the password/refresh grants) and set a redirect URI
   (unused here, but required).
3. Use the app id as `clientId` and the secret as `clientSecret`.

> Reddit requires a **descriptive, unique `User-Agent`**. Set `options.userAgent` to something
> like `my-org-trigger-bot/1.0 by u/yourusername` or your requests may be throttled or blocked.

## Config

```yaml
sources:
  reddit-mentions:
    provider: reddit
    auth:
      clientId: ${REDDIT_CLIENT_ID}
      clientSecret: ${REDDIT_CLIENT_SECRET}
    options:
      search: { query: "acme", sort: new, time: week }   # search, or use `subreddits`
      limit: 50

targets:
  my-reddit:
    provider: reddit
    auth:
      clientId: ${REDDIT_CLIENT_ID}
      clientSecret: ${REDDIT_CLIENT_SECRET}
      username: ${REDDIT_USERNAME}
      password: ${REDDIT_PASSWORD}
    options:
      subreddit: my_subreddit       # default subreddit for `post` mode

triggers:
  - name: reddit-brand-mentions
    sources: [reddit-mentions]
    every: 10m
    match: { any: [{ keywords: ["acme"] }] }
    action:
      target: my-reddit
      mode: reply                   # reply | comment | post
```

## Options

| Field         | Type                                    | Default                              | Notes |
| ------------- | --------------------------------------- | ------------------------------------ | ----- |
| `subreddits`  | `string[]`                              | `[]`                                 | Scanned via `/r/a+b+c/<sort>`. |
| `search`      | `{ query, sort?, time? }`               | —                                    | When set, scans search instead of a listing. |
| `sort`        | `new \| hot \| top \| rising`            | `new`                                | Listing sort. |
| `limit`       | `number` (1–100)                        | `50`                                 | Items per scan. |
| `subreddit`   | `string`                                | —                                    | Default subreddit for `post` mode; falls back to `subreddits[0]`. |
| `baseUrl`     | `string` (URL)                           | `https://oauth.reddit.com`           | OAuth API host. |
| `tokenUrl`    | `string` (URL)                           | `https://www.reddit.com/api/v1/access_token` | Token endpoint. |
| `userAgent`   | `string`                                | `mcp-trigger-post/0.0.0 (…)`         | Reddit requires a unique UA. |

## Notes

- **Token grants.** With no user credentials the provider uses `client_credentials`
  (app-only, good for scanning). Add `username`/`password` or a `refreshToken` to act as a
  user; tokens are cached and refreshed before expiry.
- **Scanning.** One subreddit + a `search` block → `GET /r/<sub>/search?restrict_sr=1`;
  otherwise a `search` block → site-wide `GET /search`. No search block → a listing at
  `GET /r/<subs>/<sort>`.
- **Mapping.** `sourceId` is the submission's **fullname** (`t3_…`), which is exactly the
  `thing_id` the comment API expects. `text` joins the title and self-text so keyword/regex
  conditions see both.
- **Replying.** `reply`/`comment` modes post to `/api/comment` with `thing_id` from the
  matched post; `post` mode files a self-post (`/api/submit`) in `subreddit` / `channel`.
- Respect each subreddit's rules and Reddit's API terms — approvals default on for a reason.
