# Agent Controller

A whimsical desktop skin over Cursor workspaces: cute characters, personalities, and a quick jump into the real editor.

## Run

```bash
npm install
npm start
```

Opens an Electron window. Workspaces are read from Cursor’s local storage (macOS default: `~/Library/Application Support/Cursor/User`).

## What you get

- One campfire per Cursor / Claude Code workspace, with a goblin for each thread sitting round it. The fire roars while any thread is working, burns low when idle, smokes over sleeping goblins, and goes to charcoal and skeletons when only dead threads remain
- Long-hover (2s) shows personality
- Click opens threads for that workspace
- Thought snippets from the last assistant message
- **Go to workspace** opens the folder in Cursor
- Settings cog for Cursor user-dir override and Claude Code toggle
- Optional Igor local server / puck tab (tucked under Settings → Local server)

Personalities live in `~/.agent-controller/store.json` and never affect agent ability.

## Local server / puck

Settings → **Local server** ports Igor’s desk gateway (ports `7801–7803`, config in `~/.hand`). Start/stop from that tab, or enable **Start local server when app launches**.

Puck WebSocket: `ws://igor.local:7801/device` (or your Mac’s LAN IP on `:7801`). Voice turns can call Agent Controller actions in-process (`agent_controller.*` tools) without going through the MCP HTTP endpoint.

## MCP

While the app is running it serves a Streamable HTTP MCP endpoint on localhost:

```
http://127.0.0.1:7810/mcp
```

Clients can `POST` JSON-RPC `tools/list` and `tools/call` (same shape Igor uses for upstream MCPs). Tools cover workspace/thread reads plus actions like open workspace/thread, regenerate personality, and close/reopen threads.

Issue **one access token per user** in Settings → MCP access tokens. Tokens live in `~/.agent-controller/store.json`. Once any token exists, every caller must send `Authorization: Bearer <token>` — any issued token is accepted.

| Env | Default | Meaning |
| --- | --- | --- |
| `AGENT_CONTROLLER_MCP_PORT` | `7810` | Listen port (`127.0.0.1` only) |
| `AGENT_CONTROLLER_MCP_TOKEN` | unset | Optional bootstrap token accepted in addition to issued ones |

## Docs

- [Adapters (Claude / Codex)](docs/future-adapters.md)
- [Character system expansion](docs/character-system.md)
