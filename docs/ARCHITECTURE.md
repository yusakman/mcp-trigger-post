# mcp-trigger-post — Architecture

Companion to [`ROADMAP.md`](./ROADMAP.md). Diagrams are given in ASCII (renders anywhere)
and Mermaid (renders on GitHub).

---

## 1. System context

```
                          ┌───────────────────────────────┐
                          │  LLM Host                      │
                          │  Claude Desktop / Claude CLI / │
                          │  Cursor / ChatGPT / Gemini     │
                          └───────────────┬───────────────┘
                                          │  MCP (stdio, JSON-RPC)
                          ┌───────────────▼───────────────┐
                          │  @mcp-trigger-post/mcp         │
                          │  tools · resources · prompts    │
                          └───────────────┬───────────────┘
                                          │  in-process API
   ┌──────────────────────────────────────▼──────────────────────────────────────┐
   │                          @mcp-trigger-post/core                              │
   │                                                                              │
   │  Scheduler ─► Engine ─► Matcher ─► Planner ─► Policy ─► Dispatcher            │
   │      │           │         │          │          │           │                │
   │      └───────────┴─────────┴──────────┴──────────┴───────────┘                │
   │                             Store (SQLite)                                    │
   │        seen_posts · cursors · actions · rate_events · author_cooldowns        │
   └────────┬───────────────────────────────────────────────────────┬─────────────┘
            │  SourceProvider interface                TargetProvider interface    │
   ┌────────▼───────────────────────┐                ┌───────────────▼────────────┐
   │ reddit  bluesky  rss/hn        │                │ reddit  bluesky  x          │
   │ x  firecrawl  apify  linkedin  │                │ linkedin  buffer            │
   └────────────────────────────────┘                └─────────────────────────────┘
```

```mermaid
flowchart TB
  Host[LLM Host: Claude / GPT / Gemini] -->|MCP stdio| MCP[MCP Server]
  MCP -->|in-process| Core[Core Engine]
  Core --> Store[(SQLite Store)]
  Core -->|SourceProvider| S[Sources: reddit, bluesky, rss, x, firecrawl, apify]
  Core -->|TargetProvider| T[Targets: reddit, bluesky, x, linkedin, buffer]
  Core -->|LLM adapter| LLM[OpenAI / Anthropic / Google / local]
```

---

## 2. Runtime pipeline

```
            ┌──────────────────────────────────────────────────────────────┐
            │                         SCHEDULER                             │
            │  per-trigger cron / every:5m   (long-running worker process)   │
            └───────────────────────────┬──────────────────────────────────┘
                                        │ due triggers
                                        ▼
   ┌───────────┐   posts    ┌───────────┐   Post   ┌───────────┐  unseen  ┌───────────┐
   │  SCAN     │──────────► │ NORMALIZE │────────► │  DEDUPE   │────────► │  MATCH    │
   │  sources  │            │ → Post    │          │ (Store)   │          │ conditions│
   └───────────┘            └───────────┘          └───────────┘          └─────┬─────┘
                                                                                │ match
                                                                                ▼
   ┌───────────┐  auto   ┌───────────┐  ┌───────────┐  ┌───────────┐  ┌───────────┐
   │  DELIVER  │◄────────│  GENERATE │◄─│  POLICY   │◄─│  PLANNER  │◄─│ MatchEvent│
   │  target   │         │  reply    │  │ guard/rate│  │  → Action │  └───────────┘
   └─────┬─────┘         │  (LLM)    │  └─────┬─────┘  └───────────┘
         │               └───────────┘        │ approval
         ▼                                     ▼
   ┌───────────┐                          ┌───────────┐       approve
   │  RECORD   │                          │  PENDING  │◄─────────────────────┐
   │  result   │                          │  QUEUE    │    CLI · MCP tool ·   │
   └─────┬─────┘                          └───────────┘    file · web UI      │
         ▼                                                                     │
   ┌───────────┐   ┌───────────────────────────────────────────────────────┐  │
   │ CHECKPOINT│   │  Human reviews pending action ────────────────────────┘  │
   │  cursor   │   │  (edit text → approve → re-enters Delivered)            │
   └───────────┘   └─────────────────────────────────────────────────────────┘
```

```mermaid
sequenceDiagram
  participant Sch as Scheduler
  participant Src as SourceProvider
  participant St as Store (SQLite)
  participant Mt as Matcher
  participant LLM as LLM Adapter
  participant Po as Policy
  participant Tgt as TargetProvider
  participant Hu as Human (CLI/MCP)

  Sch->>Src: scan(trigger, cursor)
  Src-->>Sch: posts[] + nextCursor
  Sch->>St: dedupe(provider, sourceId)
  St-->>Sch: unseen posts
  Sch->>Mt: evaluate(conditions)
  Mt->>LLM: judge (only if llm-condition)
  LLM-->>Mt: score/decision
  Mt-->>Sch: match events
  Sch->>Po: check(rateLimit, cooldown, guardrails)
  Po-->>Sch: decision (approval | auto | block)
  Sch->>LLM: generate reply (persona + context)
  LLM-->>Sch: reply text
  alt auto
    Sch->>Tgt: publish(reply)
    Tgt-->>Sch: result
  else approval
    Sch->>St: enqueue(pending action)
    Hu->>St: list_pending
    Hu->>Sch: approve_reply(id)
    Sch->>Tgt: publish(reply)
  end
  Sch->>St: record result + checkpoint(cursor)
```

---

## 3. Monorepo layout

```
mcp-trigger-post/
├─ package.json                 # pnpm workspaces root
├─ pnpm-workspace.yaml
├─ tsconfig.base.json
├─ README.md
├─ LICENSE                      # MIT
├─ CONTRIBUTING.md
├─ CODE_OF_CONDUCT.md
├─ SECURITY.md
├─ CHANGELOG.md
├─ .gitattributes
├─ apps/
│  └─ docs/                     # @mcp-trigger-post/docs — Starlight site (published docs)
├─ docs/
│  ├─ ROADMAP.md                # scope, decisions, config/provider contracts, roadmap
│  └─ ARCHITECTURE.md           # this file
├─ packages/
│  ├─ core/                     # @mcp-trigger-post/core
│  │  ├─ src/config/            # Zod schema + YAML loader + ${VAR} interpolation
│  │  ├─ src/engine/            # scheduler, runner, pipeline stages
│  │  ├─ src/match/             # keyword/regex/author/metrics/llm matchers
│  │  ├─ src/policy/            # rate limit, cooldown, guardrails
│  │  ├─ src/llm/               # provider-agnostic adapter + adapters/*
│  │  ├─ src/store/             # SQLite driver + migrations
│  │  ├─ src/providers/         # ProviderModule interface + loader/registry
│  │  └─ src/types.ts           # Post, ScanRequest, PublishRequest, ...
│  ├─ mcp/                      # @mcp-trigger-post/mcp  (stdio server)
│  ├─ cli/                      # @mcp-trigger-post/cli  (start, run, queue, approve)
│  ├─ integrations/             # one package per network (community-friendly)
│  │  ├─ provider-kit/          # @mcp-trigger-post/provider-kit (shared toolkit)
│  │  ├─ providers/             # @mcp-trigger-post/providers (registers the built-ins)
│  │  ├─ rss/                   # shipped — RSS/Atom feed scanning (no auth)
│  │  ├─ apify/                 # shipped — generic scan via Actors/tasks
│  │  ├─ firecrawl/             # shipped — web scrape/search via Firecrawl
│  │  ├─ bundlesocial/          # shipped — multi-network post fan-out (buffer-like)
│  │  ├─ bluesky/               # shipped — AT Protocol scan + post/reply/quote
│  │  ├─ reddit/                # shipped — subreddit scan + post/comment
│  │  └─ twitter/ linkedin/     # (no package — via apify / bundlesocial)
│  └─ web/                      # (phase 6) local approval dashboard
├─ examples/                    # ready-to-run triggers.yaml configs (validated in CI)
│  ├─ rss-hn-keyword-reply/     # RSS → keyword match → reply (no keys to dry-run)
│  ├─ reddit-brand-monitor/     # reddit scan + comment
│  ├─ bluesky-mention-auto/     # bluesky mentions → auto-reply
│  └─ firecrawl-page-watch/     # watch a page for changes → fan-out
└─ .github/workflows/           # ci (lint, typecheck, test), release, docs (Starlight → Cloudflare Pages)
```

---

## 4. Core interfaces

### 4.1 Provider module (the plugin contract)

```ts
export type Capability = "scan" | "post" | "reply" | "quote" | "comment" | "dm";

export interface ProviderModule<Opts = unknown> {
  id: string;                               // "reddit" | "bluesky" | ...
  kind: "source" | "target" | "both";
  capabilities: Capability[];
  optionsSchema: ZodSchema<Opts>;           // validates YAML `options`
  create(cfg: ProviderConfig<Opts>, ctx: RuntimeContext): SourceProvider | TargetProvider;
}

export interface SourceProvider {
  scan(req: ScanRequest): Promise<ScanResult>;
}

export interface TargetProvider {
  publish(req: PublishRequest): Promise<PublishResult>;
}
```

### 4.2 Exchange types

```ts
export interface ScanRequest {
  query: { keywords?: string[]; accounts?: string[]; channels?: string[]; since?: string };
  cursor?: string;
  limit?: number;
}
export interface ScanResult { posts: Post[]; nextCursor?: string; hasMore: boolean; }

export interface PublishRequest {
  mode: "reply" | "post" | "quote" | "comment" | "dm";
  text: string;
  inReplyTo?: { provider: string; sourceId: string; url: string };
  channel?: string;                         // subreddit / board
  dryRun?: boolean;
}
export interface PublishResult { ok: boolean; url?: string; id?: string; error?: string; }

export interface Post {
  provider: string; sourceId: string; url: string;
  author: { id: string; handle: string; name?: string };
  text: string; createdAt: string; lang?: string;
  metrics?: { likes?: number; replies?: number; reposts?: number; score?: number };
  context?: { channel?: string; threadId?: string; parentId?: string };
  raw: unknown;
}
```

---

## 5. Storage (SQLite)

```
posts_seen        (trigger_id, provider, source_id, first_seen)
                  PRIMARY KEY (trigger_id, provider, source_id)

cursors           (provider, source_name, cursor, updated_at)

actions           (id, trigger_id, provider, source_id, target_id, mode,
                   status, reply_text, context_json,
                   created_at, decided_at, posted_at, result_json, error)
                  status ∈ pending|approved|posted|rejected|failed|skipped|blocked
                  UNIQUE (trigger_id, provider, source_id)   -- idempotency

rate_events       (trigger_id, ts)                          -- windowed rate limits
author_cooldowns  (trigger_id, provider, author_id, last_action_at)
```

- **WAL mode** + busy timeout for single-file, multi-process safety.
- Migrations are versioned (`store/migrations/*.sql`), applied on startup.
- The `Store` contract is **asynchronous** so networked databases fit the same seam. Drivers
  register with `createStore`: `sqlite` is built in, and
  `@mcp-trigger-post/store-postgres` adds a multi-tenant Postgres driver (table `prefix` +
  row-level `tenant` scoping) for hosted deployments.

---

## 6. MCP server surface

```
TOOLS
  triggers:  list_triggers · get_trigger · upsert_trigger · delete_trigger
  run:       run_trigger_now { name, dryRun } · test_source { source, query }
  approvals: list_pending · draft_reply · approve_reply · edit_and_approve · reject_reply
  meta:      list_providers · get_status

RESOURCES
  trigger://config     (read/write triggers.yaml)
  queue://pending      (read)
  log://actions        (read, paginated)
```

Transport: **stdio** (shipped as the `mcp-trigger-post-mcp` bin). The MCP server is a thin
adapter over `core` — all business logic lives in core so the CLI and library share it.

---

## 7. Extension flow (how a third party adds Mastodon)

```
1. copy packages/integrations/apify (source) or .../bundlesocial (target)
2. implement the module with defineProvider() from @mcp-trigger-post/provider-kit
   (id, kind, capabilities, optionsSchema, create)
3. implement scan() and/or publish() using createHttpClient() against the Mastodon API
4. publish to npm as  mcp-trigger-post-mastodon
5. user:  providers: [mcp-trigger-post-mastodon]   in YAML
6. done — core, mcp, cli untouched.
```

Provider loader resolves modules from: built-ins → local `providers:` list → npm names.

### 7.1 The provider-kit (why a provider stays small)

`@mcp-trigger-post/provider-kit` is the shared seam every integration (first- or third-party)
is built on, so adding a network never re-invents plumbing:

| Export | Purpose |
|---|---|
| `defineProvider(module)` | Type-checks a module against the core `ProviderModule` contract. |
| `createHttpClient(options)` | `fetch` wrapper with exponential backoff, `Retry-After`, timeouts and JSON parsing. |
| `requiredAuth(auth, key, provider)` | Reads a required auth field or throws. |
| `ProviderError` / `RateLimitError` | Typed failures the engine can classify (retry vs. give up). |

`RuntimeContext.fetch` is an optional injectable fetch, so providers are unit-tested against a
stub rather than the live network.

### 7.2 Built-ins vs. plugins, without a dependency cycle

The core never imports an integration. Instead `@mcp-trigger-post/providers` depends on core
*and* on the official integrations, exporting `builtinProviders` / `builtinProviderMap` for
`createRegistry()` and `loadProviderModules({ builtins })`. Adding an official provider is one
line there; anything else still resolves by npm name from `providers:` in the config. The
reference integrations shipped this way are `rss` / `apify` / `firecrawl` (sources),
`bundlesocial` (target), and `bluesky` / `reddit` (`kind: both` — full scan + publish).
The two gated networks, X/Twitter and LinkedIn, deliberately ship **no package**: X rides the
generic `apify` source (plus a community Actor) and LinkedIn goes through `bundlesocial`, which
keeps the core clear of two paid/ToS-restricted APIs.

---

## 8. Failure & reliability model

| Concern | Handling |
|---|---|
| Duplicate actions | DB unique `(trigger_id, provider, source_id)` — insert-or-skip |
| Source rate limits | Per-provider token bucket + exponential backoff; honor `Retry-After` |
| Partial scan failure | Per-source try/catch; one bad source never aborts a tick; cursor not advanced |
| Crash mid-publish | Actions are transactional: `pending` rows replay after restart |
| LLM refusal / failure | Falls back to `pending` (never auto-posts ungenerated text) |
| Secret leakage | Env-only, `${VAR}` interpolation, redaction filter on all logs + MCP output |
| Runaway posting | Hard rate caps + cooldown, enforced below the LLM layer |

---

## 9. Threat model (brief)

- **Prompt injection via scanned content** → scan text is treated as *data*, never
  instructions; matcher/planner prompts are structured and content is fenced.
- **Model trying to auto-post** → the model cannot bypass `Policy`; approval + rate
  limits are code, not prompt rules.
- **Malicious provider plugin** → plugins are user-installed code (documented trust
  boundary); core validates all plugin I/O against schemas.
- **Config exfiltration** → `${VAR}` names persisted, values never written to disk/MCP.

---

## 10. Build / tooling

- **Package manager:** pnpm workspaces · **Language:** TypeScript (ESM, ≥ Node 20)
- **Validation:** Zod for config + provider options
- **DB:** better-sqlite3 (sync under the hood) behind an async `Store` interface; a Postgres
  driver (`@mcp-trigger-post/store-postgres`) ships separately for hosted, multi-tenant state
- **Scheduling:** croner (in-process) — revisit in open question #1
- **MCP:** `@modelcontextprotocol/sdk` (stdio)
- **LLM:** thin adapter interface; OpenAI, Anthropic (Messages API) and Google (Gemini) over
  `fetch` — no SDKs — plus any OpenAI-compatible base URL (Ollama / LM Studio / OpenRouter / …)
- **Testing:** vitest unit + recorded-fixture integration tests per provider
- **CI:** lint (eslint) · typecheck (tsc) · test · changesets for versioning
