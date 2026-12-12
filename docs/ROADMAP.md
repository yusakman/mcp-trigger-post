# mcp-trigger-post — Roadmap

> Open-source (MIT) trigger engine + MCP server that watches social/web sources and
> reacts (reply / post / quote / comment) through the destinations you choose.
> Bring your own API keys. No SaaS, no hosted backend, no vendor lock-in.

Project scope, locked decisions, the config/provider contracts, and the phased roadmap.
For the system design, see [`ARCHITECTURE.md`](./ARCHITECTURE.md).

---

## 1. The one-sentence pitch

**Define a trigger in YAML ("reply to any post mentioning my brand"), point it at a
source and a target account, and let the LLM host (Claude / GPT / Gemini) drive the
whole thing over MCP.**

---

## 2. What we're building (and what we are NOT)

**We build the layer, not the product.**

| In scope (we build) | Out of scope (user / ecosystem) |
|---|---|
| Trigger engine: scan → match → decide → act | Hosting, servers, uptime, billing |
| Provider interface + plugin loader | Every possible network on day one |
| MCP server (stdio) exposing tools/resources | A GUI SaaS product |
| Config schema (YAML/JSON) + validation | Managing/owning user secrets |
| State, dedup, rate limits, approval queue | Content strategy / copywriting for the user |
| LLM adapter (provider-agnostic) | Fine-tuned models |
| Reference integrations + example projects | Multi-tenant user accounts |

This is a **library + local runner**, MIT-licensed, that a user clones, drops their
API keys into env vars, edits `triggers.yaml`, and runs.

---

## 3. Locked decisions

| Area | Decision |
|---|---|
| Language / runtime | **TypeScript / Node** (≥ 20, ESM) |
| Deliverable | **Core library + MCP server** (stdio) |
| Trigger definition | **Declarative `triggers.yaml`** (+ optional code hooks later) |
| Execution model | **Long-running worker**, poll/interval (per-trigger cron or `every: 5m`) |
| State / dedup | **Local SQLite** (zero-config, file-based) |
| LLM layer | **Provider-agnostic adapter** (OpenAI / Anthropic / Google / local) |
| Approval | **Human-in-the-loop by default** (per-trigger opt-out to auto) |
| Secrets | **Env vars + `${VAR}` refs in config**, never logged |
| Repo shape | **pnpm monorepo** (`packages/*`, `packages/integrations/*`) |
| Extensibility | **Provider interface + plugin loader** (integrations ship as npm packages) |
| MCP transport | **stdio** first; HTTP/SSE + embeddable API later |
| Approval surfaces | **MCP tools + CLI + pending file/queue + (later) local web dashboard** |
| Distribution | **published npm package(s) + install-spec URL** (desktop app as turnkey path, later) |

**MVP integrations (priority order):** RSS/HN (scan, no auth) → Bluesky (scan+post, free)
→ Reddit (scan+post) → BundleSocial (post fan-out to many) → Firecrawl/Apify (generic scan)
→ X/Twitter → LinkedIn.

---

## 4. Concept model

```
Source  ──scan──►  Post  ──match──►  MatchEvent  ──plan──►  Action  ──deliver──►  Target
(provider)                (canonical)  (trigger)             (reply/post)       (provider)
```

- **SourceProvider** — produces `Post`s (Reddit, Bluesky, RSS, Firecrawl, ...).
- **TargetProvider** — publishes content (post/reply/quote/comment/DM).
- **Trigger** — a rule: which sources, what conditions, what action, what policy.
- **Matcher** — predicate pipeline over a `Post` (cheap filters first, LLM judge last).
- **Action** — a concrete intended publish (reply text + destination), may be queued.
- **Policy** — approval mode, rate limits, cooldowns, safety guardrails.
- **Store** — SQLite: seen posts, cursors, actions, rate counters, cooldowns.

---

## 5. Trigger lifecycle (the product loop)

```
  ┌─────────┐   ┌──────────┐   ┌─────────┐   ┌──────────┐   ┌────────────┐   ┌──────────┐
  │ Schedule│──►│  Scan    │──►│ Normalize│──►│  Dedupe  │──►│  Match      │──►│  Plan     │
  │  tick   │   │  sources │   │  → Post  │   │ (SQLite) │   │ conditions  │   │  action   │
  └─────────┘   └──────────┘   └─────────┘   └──────────┘   └────────────┘   └────┬─────┘
                                                                                  │
        ┌─────────────────────────────────────────────────────────────────────────┘
        ▼
  ┌──────────┐   auto    ┌────────────┐   ┌──────────┐   ┌───────────┐   ┌──────────────┐
  │  Policy  │──────────►│  Generate  │──►│  Deliver │──►│  Record   │──►│  Checkpoint  │
  │  guard   │  (or)     │  reply     │   │  target  │   │  result   │   │  cursor      │
  └────┬─────┘           │  (LLM)     │   └──────────┘   └───────────┘   └──────────────┘
       │ approval        └─────▲──────┘
       ▼                       │
  ┌──────────┐   approve   ┌───┴──────┐
  │ Pending  │────────────►│ re-enter │
  │ queue    │  (CLI/MCP/  │ pipeline │
  └──────────┘   file/web) └──────────┘
```

**Idempotency guarantee:** unique key `(trigger_id, provider, source_id)` in the
`actions` table. A post is only ever acted on once per trigger, even across restarts.

---

## 6. Config schema (v1 sketch)

```yaml
version: 1

defaults:
  llm: { provider: openai, model: gpt-4o-mini, apiKey: ${OPENAI_API_KEY} }
  storage: { driver: sqlite, path: ./.mcp-trigger-post/state.db }
  policy:
    mode: approval            # approval | auto
    rateLimit: { maxPerHour: 5, maxPerDay: 30 }

sources:
  reddit-main:
    provider: reddit
    auth:
      clientId: ${REDDIT_CLIENT_ID}
      clientSecret: ${REDDIT_CLIENT_SECRET}
    options: { subreddits: [saas, startups], sort: new, limit: 50 }
  rss-blogs:
    provider: rss
    options: { feeds: ["https://news.ycombinator.com/rss"] }

targets:
  my-bluesky: { provider: bluesky, auth: { handle: ${BSKY_HANDLE}, password: ${BSKY_APP_PASSWORD} } }
  social: { provider: bundlesocial, auth: { apiKey: ${BUNDLESOCIAL_API_KEY} } }

triggers:
  - name: brand-mentions
    sources: [reddit-main, rss-blogs]
    schedule: "*/5 * * * *"          # or: every: 5m
    match:
      any:                            # OR across branches
        - keywords: ["acme", "acme.io"]
        - regex: "(?i)\\bacme\\s+(app|tool)\\b"
        - llm: { prompt: "Does this post mention or ask about the product Acme?", threshold: 0.7 }
      all:                            # AND
        - language: [en]
        - minScore: 1
        - notAuthor: ["acmebot"]
    action:
      target: my-bluesky
      mode: reply                     # reply | post | quote | dm | comment
      replyTo: original               # reply in-thread to the matched post
      llm:
        persona: "Friendly Acme founder. Helpful, never spammy, disclose affiliation."
        maxChars: 300
      policy:
        mode: approval
        cooldownPerAuthor: 7d
        blockIf: ["politics", "nsfw"]
```

**Condition types shipped in v1:** keyword/phrase, regex, author/account filter,
LLM-judged semantic match, engagement/metadata thresholds (score, likes…), and
time/channel/language filters. All are composable via `any` / `all` / `not`.

---

## 7. Provider contract (the "no lock-in" core)

```ts
type Capability = "scan" | "post" | "reply" | "quote" | "comment" | "dm";

interface ProviderModule {
  id: string;                        // "reddit", "bluesky", "bundlesocial"...
  kind: "source" | "target" | "both";
  capabilities: Capability[];
  create(cfg: ProviderConfig, ctx: RuntimeContext): SourceProvider | TargetProvider;
}

interface SourceProvider {
  scan(req: ScanRequest): Promise<ScanResult>;     // { posts, nextCursor, hasMore }
}
interface TargetProvider {
  publish(req: PublishRequest): Promise<PublishResult>;
}
```

Adding Mastodon/Threads = publish one npm package implementing this interface and add
`provider: my-pkg` in YAML. **Core never changes.** Third-party integrations may also
be delegated to external MCP servers (hybrid, later).

Canonical `Post`:

```ts
interface Post {
  provider: string; sourceId: string; url: string;
  author: { id: string; handle: string; name?: string };
  text: string; createdAt: string; lang?: string;
  metrics?: { likes?: number; replies?: number; reposts?: number; score?: number };
  context?: { channel?: string; threadId?: string; parentId?: string };
  raw: unknown;
}
```

---

## 8. MCP surface

**Tools**
- `list_triggers` / `get_trigger` / `upsert_trigger` / `delete_trigger`
- `run_trigger_now` (supports `dryRun`)
- `list_pending` / `draft_reply` / `approve_reply` / `edit_and_approve` / `reject_reply`
- `list_providers` (capabilities per provider)
- `test_source` (dry-run scan)
- `get_status` (scheduler state, rate-limit budget, last runs)

**Resources:** `trigger://config`, `queue://pending`, `log://actions`

The LLM host can describe a trigger in natural language, the server writes it to
`triggers.yaml`, then runs it in dry-run mode before anything goes live.

---

## 9. Distribution & integration UX

The MCP never needs a hosted server — it is a local stdio process. But *how a user
gets it installed* is a first-class concern, because we cannot assume we will be
listed in any host's official marketplace/directory. Self-serve distribution is the
primary path, not the marketplace.

**Two kinds of "maintenance," kept separate:**

| Type | Us? | Notes |
|---|---|---|
| Uptime / hosting / billing | **No** | stdio runs on the user's machine (§2) |
| Publishing the npm package(s) | **Yes** | semver, releases, changelog, Node ≥20 |
| Dependency upkeep | **Yes** | MCP SDK, SQLite driver, provider SDKs, security patches |
| Integration rot | **Partly** | core stable; plugins lag platform API changes |

### 9.1 Installation surfaces

| Path | What it is | Audience | Friction |
|---|---|---|---|
| npm package (`npx mcp-trigger-post`) | published core + MCP | devs, agentic hosts | low |
| Install-spec URL | machine-readable setup guide (llms.txt-style) | agentic hosts, humans | low–medium |
| Desktop app | bundled process + GUI | non-devs | lowest |

All three share the **same local stdio core** — no fork in the engine.

### 9.2 The install spec (the "link")

A stable, versioned URL serving setup instructions that a **coding agent** fetches and
executes. It is *not* hosting and *not* a server. Behavior depends on the host:

| Host | Paste link → outcome |
|---|---|
| **Agentic** — Cursor, Claude Code, Windsurf, Cline, Claude Desktop (fs + terminal) | Agent fetches spec, writes MCP config, runs install, edits `triggers.yaml` → **automated setup** |
| **Plain web chat** — claude.ai, chatgpt.com, gemini | Spec is human-readable docs only → **manual copy-paste**, nothing executes |

Document this limit explicitly so the pitch is honest: on plain web chats the link is
documentation, not automation.

### 9.3 What the spec must contain

- install command (`npx mcp-trigger-post` or clone)
- the MCP client block + its location per host (key name differs):
  - Claude Desktop → `claude_desktop_config.json` (key `mcpServers`)
  - Cursor → `.cursor/mcp.json` (key `mcpServers`)
  - VS Code → `.vscode/mcp.json` (key `servers`)
- env-var / `.env` contract for API keys
- a minimal working `triggers.yaml`
- a verify step (`list_providers`, then a dry-run)
- a **copy-paste prompt block** for hosts that cannot fetch URLs

```json
{
  "mcpServers": {
    "mcp-trigger-post": {
      "command": "npx",
      "args": ["-y", "mcp-trigger-post"],
      "env": { "OPENAI_API_KEY": "${OPENAI_API_KEY}" }
    }
  }
}
```

### 9.4 Desktop app (turnkey path, Phase 6+)

The same stdio core, wrapped so non-devs skip config files entirely:

- bundles and supervises the MCP process (no JSON editing)
- writes the host client config on the user's behalf
- hosts the local approval dashboard
- **adds** packaging maintenance: code-signing, Windows/macOS installers

### 9.5 Keeping maintenance cheap

No uptime to run, but packages must ship and stay current. Mitigate with the
already-decided architecture:

- **Thin core, fat plugins** (§7, §12): publish `mcp-trigger-post` (core + MCP) as one
  low-churn package; each network as its own package (`@mcp-trigger-post/bluesky`).
- A platform API change bumps **one plugin**, never the core major.
- Alternatives trade one cost for another: `npx github:you/mcp-trigger-post` or release
  tarballs skip the npm registry but still need the repo maintained.

---

## 10. Safety & compliance (non-negotiable for public OSS)

- **Approval is the default.** Auto-post is opt-in per trigger.
- **Rate limits + per-author cooldown** enforced in the engine, not the prompt.
- **Guardrails:** disclosure required, blocked-topic/word lists, max length, link policy.
- **Always dry-runnable:** every trigger can preview matches without publishing.
- **Secrets:** env only, `${VAR}` refs, redacted from logs and MCP output.
- **Respect platform ToS:** official APIs where possible; document scraping caveats.

---

## 11. Roadmap

| Phase | Goal | Deliverable |
|---|---|---|
| **0** | Skeleton | pnpm monorepo, `core` types, provider interface, Zod config loader, SQLite store — **done** |
| **1** | Vertical slice | RSS source → keyword match → LLM reply → approval queue → CLI — **shipped** |
| **2** | MCP | stdio MCP server exposing the tool/resource surface — **shipped** |
| **3** | Free APIs | Reddit + Bluesky full scan+post; BundleSocial target for fan-out — **shipped** |
| **4** | LLM depth | Adapters (OpenAI/Anthropic/Google/local) + LLM-judge matcher — **shipped** |
| **5** | Harder nets | X/Twitter, LinkedIn, Firecrawl/Apify generic scan — **shipped** |
| **6** | Polish | Local web dashboard, retries/backoff, metrics, docs site |

> **Status.** The Phase 1 slice is runnable today: `createEngine` walks
> scan → dedupe → match → policy → draft → queue/post, `createScheduler` drives `every`/cron,
> and the CLI (`@mcp-trigger-post/cli`) exposes `start` / `run` / `queue` / `approve` /
> `reject` / `status`. The `rss` source plus a stub-LLM path make it testable with no keys.
>
> Phase 2 has shipped: `@mcp-trigger-post/mcp` is a real stdio server (`@modelcontextprotocol/sdk`)
> exposing the full §8 surface — trigger CRUD (persisted surgically back to `triggers.yaml`,
> comments preserved), `run_trigger_now` / `test_source`, the approval tools, `list_providers`
> and `get_status`, plus the `trigger://config` / `queue://pending` / `log://actions` resources.
> It runs the scheduler so triggers fire while a host is connected, logs to stderr, and
> redacts secrets from every response.
>
> Phase 3 has shipped the two free-API networks. `@mcp-trigger-post/bluesky` scans via
> search / author feed / timeline / mentions and publishes posts, replies and quotes with a
> free app password (resolving the parent `cid`/thread root on replies and emitting link
> facets). `@mcp-trigger-post/reddit` scans subreddit listings or search with an app-only
> token and posts self-posts or comments with a user grant, keying each match by its
> submission fullname. Both are `kind: both` and registered as built-ins; the fan-out target
> role is covered by the already-shipped `bundlesocial`.
>
> Phase 4 has shipped the full provider-agnostic LLM layer. `createLlmAdapter` now resolves
> all five providers: `openai`, `openai-compatible`, `local`, `anthropic` (Messages API) and
> `google` (Gemini `generateContent`). `AnthropicLlmAdapter` and `GoogleLlmAdapter` are
> dependency-free `fetch` adapters that normalize each vendor's quirks — Anthropic's top-level
> `system` field and mandatory `max_tokens`, Gemini's `model` role and `systemInstruction` /
> `parts` envelope — behind the same `complete(messages)` contract, so matcher, drafting and
> policy never special-case a vendor. The LLM-judge matcher (`createLlmJudge`) already lands
> on top of any adapter.
>
> Phase 5 has shipped the generic web source and settled the two gated networks.
> `@mcp-trigger-post/firecrawl` watches the web through Firecrawl: `scan: scrape` re-reads a
> configured `urls` watchlist and content-addresses each page (`<url>#<hash>`), so a *changed*
> page fires as a new post — the basis of "watch this page" triggers — while `scan: search`
> runs a query and maps each hit to a post. It joins `apify` as a built-in source. X/Twitter
> and LinkedIn intentionally ship **no package**: X scan/publish rides the generic `apify`
> source plus a community Actor, and LinkedIn posting goes through the `bundlesocial` fan-out
> target — keeping the core free of two paid, ToS-restricted, auth-walled APIs.

**Definition of done for MVP (Phase 0–3):** a user clones the repo, sets 2 API keys,
edits `triggers.yaml`, runs `npx mcp-trigger-post start`, and Claude (over MCP) can
list matches and approve replies that actually post to Bluesky/Reddit.

---

## 12. Opinion: is the trigger engine worth building?

**Yes — the trigger engine *is* the product.** Scraping (Firecrawl/Apify) and posting
(Buffer) already exist as commodities. Nobody has packaged a **vendor-neutral,
config-driven, LLM-host-native trigger layer** you can drop in and point at anything.
That glue — condition composition, dedup, approval, policy, provider abstraction — is
the differentiator.

But keep the philosophy strict:

- **Thin core, fat plugins.** The engine stays small and stable; every network is a
  plugin so nothing rots when a platform changes its API.
- **Don't rebuild what exists.** Delegate scanning/posting to commodity APIs; own only
  the *decision* layer (what to react to, when, and whether a human signs off).
- **MCP-first UX.** The differentiator vs. n8n/Zapier is that the *model* configures and
  operates it — natural language in, live triggers out.

---

## 13. Open questions (park for later)

1. Scheduling: in-process cron vs. croner dep vs. relying on host scheduler?
2. Multi-process safety on a single SQLite file (WAL + busy timeout likely enough).
3. Reply threading per network (Reddit comments vs. X replies vs. Bluesky thread).
4. Do we ever store user secrets, or strictly env/`${VAR}` forever? (Windows manager later.)
5. Hosted-login/OAuth flows for X/LinkedIn — how much CLI hand-holding is acceptable?
