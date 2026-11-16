# Future adapters

v1 only wires Cursor. The app already exposes a shared adapter shape so Claude Code and Codex can plug in without rewriting the UI.

## Interface

```ts
type AgentAdapter = {
    listWorkspaces: () => Promise<WorkspaceRecord[]>;
    listThreads: (workspaceId: string) => Promise<ThreadRecord[]>;
    openWorkspace: (workspacePath: string) => Promise<void>;
};
```

Personality keys should become `provider:workspaceId` (for example `cursor:abc123`, `claude:...`, `codex:...`) when more than one provider is enabled.

## Claude Code

- Sessions live under `~/.claude/projects/<encoded-path>/<session-id>.jsonl`
- Encoded path is the absolute project path with non-alphanumeric characters replaced by `-`
- One directory ≈ one workspace; each `.jsonl` file ≈ one thread
- Last thought: last assistant message text in the transcript
- Open: `claude --resume <session-id>` from the project directory, or open the folder in the preferred editor

## Codex

- Sessions under `~/.codex/sessions/YYYY/MM/DD/rollout-<time>-<id>.jsonl`
- Grouped by date, not project; cwd is inside the session meta
- Build workspaces by grouping sessions that share the same cwd
- Last thought: last assistant message in the rollout
- Open: `codex resume <id>` or open the cwd in the editor

## Settings UI

Add provider toggles and optional path overrides next to the existing Cursor user-directory field:

- Enable Cursor / Claude / Codex
- Override roots (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`) when needed

## Suggested file layout later

```
electron/adapters/
  AgentAdapter.ts   # already present as types.ts shape
  CursorAdapter.ts
  ClaudeAdapter.ts
  CodexAdapter.ts
  AdapterRegistry.ts
```

The renderer should keep talking to IPC only. Main process picks enabled adapters and merges workspace lists (tagged with `provider`).
