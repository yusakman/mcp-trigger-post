# @mcp-trigger-post/core

Vendor-neutral trigger engine: YAML config, a provider-plugin contract, matching, policy and
an async store. The MCP server and the CLI are thin adapters over this package.

## What's in the box

| Area | Key exports | Purpose |
| --- | --- | --- |
| Config | `loadConfig`, `resolveConfig`, `upsertTriggerInFile`, `deleteTriggerInFile`, `interpolate`, `redact` | Zod-validated YAML/JSON with `${VAR}` interpolation, secret redaction and comment-preserving writes. |
| Engine | `createEngine`, `createScheduler` | The `scan → dedupe → match → policy → draft → queue/post` pipeline and its scheduler. |
| Providers | `createRegistry`, `loadProviderModules` | The `ProviderModule` plugin contract and the builtin/npm resolver. |
| Matching | `createMatcher`, `createLlmJudge` | Cheap predicates first (keywords / regex / language / author), an LLM judge last. |
| Policy | `createPolicyEngine` | `approval` / `auto` / `block`, hourly + daily rate limits, per-author cooldowns, `blockIf` screening. |
| Store | `createStore`, `registerStoreDriver`, `SqliteStore` | Async `Store` contract. SQLite is built in; Postgres ships as `@mcp-trigger-post/store-postgres`. |
| LLM | `createLlmAdapter` | OpenAI, OpenAI-compatible, local, Anthropic and Google behind one `complete()` contract. |

## Quickstart

```ts
import { createEngine, createRegistry, createStore, loadConfig } from "@mcp-trigger-post/core";
import { builtinProviders } from "@mcp-trigger-post/providers";

const engine = createEngine({
  config: loadConfig("triggers.yaml"),
  registry: createRegistry(builtinProviders),
  store: createStore({ driver: "sqlite", path: ".mcp-trigger-post/state.db" }),
  logger: console,
  configPath: "triggers.yaml",
});

const summary = await engine.runTrigger("mentions", { dryRun: true });
console.log(`${summary.matched} matched, ${summary.actions} actions`);
```

`createEngine` also exposes the trigger CRUD (`upsertTrigger` / `deleteTrigger`),
`testSource`, the approval queue (`listPending` / `draftReply` / `approve` / `reject`) and
`getStatus` — the same surface the MCP server and CLI drive.

## Design principles

- **Thin core, fat plugins** — a platform API change bumps one provider package, never the core.
- **Rate limits and cooldowns live in code**, enforced by the policy engine, never in the prompt.
- **Approval by default** — auto-posting is opt-in per trigger.

See the [repository README](https://github.com/yusakman/mcp-trigger-post#readme) and
[`docs/ARCHITECTURE.md`](https://github.com/yusakman/mcp-trigger-post/blob/main/docs/ARCHITECTURE.md)
for the full design.
