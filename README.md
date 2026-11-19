# Agent Controller

A whimsical desktop skin over Cursor workspaces: cute characters, personalities, and a quick jump into the real editor.

## Run

```bash
npm install
npm start
```

Opens an Electron window. Workspaces are read from Cursor’s local storage (macOS default: `~/Library/Application Support/Cursor/User`).

## What you get

- One character per Cursor workspace
- Long-hover (2s) shows personality
- Click opens threads for that workspace
- Thought snippets from the last assistant message
- **Go to workspace** opens the folder in Cursor
- Settings cog for Cursor user-dir override

Personalities live in `~/.agent-controller/store.json` and never affect agent ability.

## MCP

While the app is running it serves a Streamable HTTP MCP endpoint on localhost:

```
http://127.0.0.1:7810/mcp
```

Clients can `POST` JSON-RPC `tools/list` and `tools/call` (same shape Hexi uses for upstream MCPs). Tools cover workspace/thread reads plus actions like open workspace/thread, regenerate personality, and close/reopen threads.

Issue **one access token per user** in Settings → MCP access tokens. Tokens live in `~/.agent-controller/store.json`. Once any token exists, every caller must send `Authorization: Bearer <token>` — any issued token is accepted.

| Env | Default | Meaning |
| --- | --- | --- |
| `AGENT_CONTROLLER_MCP_PORT` | `7810` | Listen port (`127.0.0.1` only) |
| `AGENT_CONTROLLER_MCP_TOKEN` | unset | Optional bootstrap token accepted in addition to issued ones |

## Docs

- [Future adapters (Claude / Codex)](docs/future-adapters.md)
- [Character system expansion](docs/character-system.md)
