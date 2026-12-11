# @mcp-trigger-post/mcp

The stdio MCP server. It exposes the trigger engine to any MCP host (Claude Desktop, Cursor,
VS Code, ...) so a model can describe a trigger in natural language, write it to
`triggers.yaml`, dry-run it, and approve the replies it produces.

## Run

```bash
npx -y @mcp-trigger-post/mcp --config triggers.yaml
```

| Option | Purpose |
| --- | --- |
| `-c, --config <path>` | Config file (default `triggers.yaml`). |
| `-v, --verbose` | Debug logging. |
| `--version` | Print the version. |
| `-h, --help` | Show usage. |

All logs go to **stderr**, so stdout stays a clean JSON-RPC channel.

## Register with a host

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

## Tools

`list_triggers`, `get_trigger`, `upsert_trigger`, `delete_trigger`, `run_trigger_now`,
`test_source`, `list_pending`, `draft_reply`, `approve_reply`, `edit_and_approve`,
`reject_reply`, `list_providers`, `get_status`.

## Resources

`trigger://config`, `queue://pending`, `log://actions`.

Trigger configs are written surgically (comments preserved) and secrets are redacted from
`trigger://config`. See the [repository README](https://github.com/yusakman/mcp-trigger-post#readme)
for the full walkthrough.
