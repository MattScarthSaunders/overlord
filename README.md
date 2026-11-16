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

## Docs

- [Future adapters (Claude / Codex)](docs/future-adapters.md)
- [Character system expansion](docs/character-system.md)
