# Future adapters

Cursor and Claude Code are wired. Codex can plug in on the same adapter shape without rewriting the UI.

## Interface

```ts
type AgentAdapter = {
    listWorkspaces: () => Promise<WorkspaceRecord[]>;
    listThreads: (workspaceId: string) => Promise<ThreadRecord[]>;
    openWorkspace: (workspacePath: string) => Promise<void>;
    openThread: (threadId: string, workspacePath: string) => Promise<void>;
};
```

Personality keys for Claude are `claude:<hash>`. Cursor keeps its existing ids. Codex should use `codex:...` the same way.

## Claude Code

Implemented in `electron/adapters/ClaudeAdapter.ts`.

- Sessions live under `~/.claude/projects/<encoded-path>/<session-id>.jsonl`
- Encoded path is the absolute project path with non-alphanumeric characters replaced by `-`
- Real path comes from each transcript’s `cwd` field (encoding is lossy)
- One directory ≈ one workspace; each top-level `.jsonl` file ≈ one thread
- Last thought: last assistant text in the transcript
- Activity uses the same rules as Cursor (active / thinking / idle / sleeping / dead). Claude-specific tail parsing: `tool_result` user lines and trailing `thinking` blocks count as working; `end_turn` stop reasons, interrupts and local slash-command output end the turn; `isMeta` and `isSidechain` lines are ignored
- Open thread: `claude --resume <session-id>` from the project directory, in the app's own terminal (`terminalLaunch`); `openThread` does the same in macOS Terminal
- Settings: enable toggle + optional config dir (`CLAUDE_CONFIG_DIR`)

## Codex

- Sessions under `~/.codex/sessions/YYYY/MM/DD/rollout-<time>-<id>.jsonl`
- Grouped by date, not project; cwd is inside the session meta
- Build workspaces by grouping sessions that share the same cwd
- Last thought: last assistant message in the rollout
- Open: `codex resume <id>` or open the cwd in the editor

## Settings UI

- Enable Claude (done) / Codex (later)
- Override roots (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`) when needed

## Suggested file layout

```
electron/adapters/
  types.ts          # the AgentAdapter shape (done)
  CursorAdapter.ts
  ClaudeAdapter.ts  # done
  CodexAdapter.ts
  AdapterRegistry.ts
```

The renderer should keep talking to IPC only. Main process picks enabled adapters and merges workspace lists (tagged with `provider`).
