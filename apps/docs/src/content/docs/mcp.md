---
title: Use it from an LLM host (MCP)
description: Point a host at the stdio MCP server and let the model drive the engine.
---

The same engine ships as a stdio MCP server (`@mcp-trigger-post/mcp`, bin `mcp-trigger-post-mcp`). Point a host — Claude Desktop, Cursor, VS Code, Claude Code, … — at it:

```json
{
  "mcpServers": {
    "mcp-trigger-post": {
      "command": "npx",
      "args": ["-y", "@mcp-trigger-post/mcp", "--config", "triggers.yaml"],
      "env": { "OPENAI_API_KEY": "${OPENAI_API_KEY}" }
    }
  }
}
```

The config key differs per host: Claude Desktop and Cursor use `mcpServers`, VS Code uses `servers`. All server logs go to **stderr** so stdout stays a clean JSON-RPC channel.

## Tools

| Tool | Purpose |
| --- | --- |
| `list_triggers` / `get_trigger` | Read the configured triggers |
| `upsert_trigger` / `delete_trigger` | Write triggers back to `triggers.yaml` (comments preserved) |
| `run_trigger_now` | Run a trigger on demand (`dryRun` supported) |
| `test_source` | Dry-run a single source scan |
| `list_pending` | List queued actions awaiting approval |
| `draft_reply` / `approve_reply` / `edit_and_approve` / `reject_reply` | The approval loop |
| `list_providers` | Capabilities per registered provider |
| `get_status` | Scheduler state, rate-limit budget, last runs |

## Resources

| Resource | Contents |
| --- | --- |
| `trigger://config` | The current `triggers.yaml` (secrets redacted) |
| `queue://pending` | Actions awaiting approval |
| `log://actions` | Paginated action log |

A host can describe a trigger in natural language, write it to `triggers.yaml`, dry-run it, and approve the replies it produces.

See the [architecture design doc](https://github.com/yusakman/mcp-trigger-post/blob/main/docs/ARCHITECTURE.md) for how the MCP server sits over the engine.
