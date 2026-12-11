# @mcp-trigger-post/cli

Command-line runner for the trigger engine — a thin adapter over
[`@mcp-trigger-post/core`](https://www.npmjs.com/package/@mcp-trigger-post/core). All
business logic lives in the engine; this package only parses argv and formats output.

## Run

```bash
npx -y @mcp-trigger-post/cli start --config triggers.yaml
```

## Commands

| Command | Purpose |
| --- | --- |
| `start` | Run the scheduler and keep watching sources. |
| `run [trigger...]` | Run one or all triggers once. |
| `queue` | List actions waiting for approval. |
| `approve <actionId>` | Post a queued action. |
| `reject <actionId> [reason]` | Discard a queued action. |
| `status` | Show registered providers and configured triggers. |

## Options

| Option | Purpose |
| --- | --- |
| `-c, --config <path>` | Config file (default `triggers.yaml`). |
| `--dry-run` | Run without publishing or persisting. |
| `-v, --verbose` | Verbose (debug) logging. |
| `-h, --help` | Show help. |

```bash
npx -y @mcp-trigger-post/cli run mentions --dry-run   # preview matches, no writes
npx -y @mcp-trigger-post/cli start                    # watch and queue (approval by default)
npx -y @mcp-trigger-post/cli queue                    # list pending actions
```

See the [repository README](https://github.com/yusakman/mcp-trigger-post#readme) for the
end-to-end quickstart.
