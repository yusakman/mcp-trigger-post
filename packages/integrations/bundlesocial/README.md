# @mcp-trigger-post/bundlesocial

[bundle.social](https://bundle.social) **target** provider. Fans a single post out to many
connected networks in one request — the "buffer-like" fan-out destination.

- **Kind:** `target`
- **Capabilities:** `post`
- **Auth:** `apiKey` (your organisation key, sent as the `x-api-key` header)
- **Endpoint:** `POST /api/v1/post`

## Config

```yaml
targets:
  bundle-main:
    provider: bundlesocial
    auth:
      apiKey: ${BUNDLE_SOCIAL_API_KEY}
    options:
      teamId: "team_123"
      socialAccountTypes: [LINKEDIN, BLUESKY, THREADS]
      status: SCHEDULED          # SCHEDULED publishes immediately (postDate = now); DRAFT saves only
      data:                       # optional per-network overrides
        LINKEDIN:
          visibility: PUBLIC
```

## Behaviour

- `publish({ mode: "post", text })` builds one `data` entry per network (`{ text, ...overrides }`)
  and posts to bundle.social. `title` is taken from `options.title` or derived from the text.
- `dryRun: true` returns `{ ok: true }` without hitting the network.
- Modes other than `post` (e.g. `reply`) are rejected with a `ProviderError`, because
  bundle.social's create endpoint publishes top-level posts rather than threaded replies.
- Team & organisation matter: an API key is organisation-scoped and `teamId` selects the
  workspace whose connected accounts receive the post.
