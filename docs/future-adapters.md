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

## Cursor: folderless threads and cloud agents

Implemented in `electron/adapters/CursorAdapter.ts`, `CursorCloud.ts`, `CursorCloudChat.ts` and `CursorWorkers.ts`.

- Chats from an editor window with no folder open keep their transcripts under `~/.cursor/projects/empty-window/agent-transcripts/`. They go to the Cursor Horde (`docs/character-system.md#horde`), named by the editor's composer name or, failing that, their first message. The CLI can't resume them, so opening one offers "Continue from transcript", which carries on in the horde's own scratch folder, `<app home>/cursor-horde` (and CLI chats there stay in the horde)
- Cloud agents (started from the Cursor app, the web, Slack or a phone) run on Cursor's machines. The Cursor app keeps a summary of each in its global `state.vscdb` (`ItemTable`, key `cloudAgentRepository.agents.<account>`: name, status, repository, last activity), read offline every 20 s at most. Status numbers there: 1 running, 2 finished, 3 error, 4 creating, 5 expired; running and creating count as active, the rest go by age. Archived, stopped and teammates' agents are left out
- A cloud agent on a repository goes to the camp of the open folder whose git `origin` is that repository (`folderRepo`); one started as a new project, or on a repository with no open folder, goes to the Cursor Horde
- Its conversation (the hover card) comes from Cursor's Cloud Agents API, `GET https://api.cursor.com/v0/agents/<id>/conversation`, with the user's own API key from Settings (stored in their `store.json`, never shipped), cached 15 s per agent. Without a key the card says to add one
- There's no CLI that attaches to a cloud agent, so its thread view runs an in-process stand-in in the terminal (`CloudChatProcess`, a `TerminalLaunch` with `virtual`): the conversation, redrawn as it changes (polled every 3 s while the agent's working, 10 s otherwise, with `GET /v1/agents/<id>` for its state), and a line to type on. A message goes to `POST /v1/agents/<id>/runs`, or, if the agent's mid-run (409), the same with `delivery: "steer"`. Replies typed here and in the Cursor app land in one conversation. "Open in editor" opens `https://cursor.com/agents/<id>`
- Showing a Cursor thread in the Cursor app too (the + scroll's "Also show the thread in the Claude or Cursor app", or the overlord's `start_thread` with `showInApp`): the thread is a Cursor agent run on this machine. A "My Machines" worker (`cursor-agent worker start`, one per folder, named `overlord-<folder>-<hash>`, its own `--data-dir` under `<app home>/cursor-workers`, the user's API key as `CURSOR_API_KEY`) connects the folder to Cursor; the agent is created on it with `POST /v1/agents` (`env: { type: "machine", name }`, `repos: [{ url: <the folder's origin> }]`, `workOnCurrentBranch`). Cursor only creates an agent with its first message, so the app picks the id up front (`agentId: "bc-<uuid>"`, which the API accepts) and keeps the thread in `cursorAppThreads` in `store.json` (folder, name, started) until then; those threads join the folder's camp straight away, with their state from the API rather than the Cursor app's slower copy. Workers stop when the app quits (and on their own after an hour idle) and start again before the next message. Cursor's API needs one repository for a machine agent (a repo-less one wants internal fields it doesn't document), so the folder must be a GitHub repository Cursor's GitHub app can reach; otherwise starting the thread, or its first message, says what's missing

## Claude Code

Implemented in `electron/adapters/ClaudeAdapter.ts`.

- Sessions live under `~/.claude/projects/<encoded-path>/<session-id>.jsonl`
- Encoded path is the absolute project path with non-alphanumeric characters replaced by `-`
- Real path comes from each transcript’s `cwd` field (encoding is lossy)
- One directory ≈ one workspace; each top-level `.jsonl` file ≈ one thread
- Last thought: last assistant text in the transcript
- Activity uses the same rules as Cursor (active / thinking / idle / sleeping / dead). Claude-specific tail parsing: `tool_result` user lines and trailing `thinking` blocks count as working; `end_turn` stop reasons, interrupts and local slash-command output end the turn; `isMeta` and `isSidechain` lines are ignored
- Open thread: `claude --resume <session-id>` from the project directory, in the app's own terminal (`terminalLaunch`); `openThread` does the same in macOS Terminal
- Claude desktop's Code tab writes the same transcripts. A thread started on a chosen folder is grouped by that folder as usual; one started without a folder runs in `~/Library/Application Support/Claude/scratch-workspaces/…` and is gathered into the Claude Horde (`docs/character-system.md#horde`)
- Showing a thread in the Claude app too: a Claude thread started from the app (the + scroll's "Also show the thread in the Claude or Cursor app", or the overlord's `start_thread` with `showInApp`) launches with `--remote-control "<folder>[: <prompt start>]"`. The desktop app lists it under "No folder" while it runs (and as disconnected after), and it can be continued there or on claude.ai/code. The name is kept per thread (`remoteThreads` in `store.json`), so resuming it in the app turns Remote Control on again. Agents are started without the `CLAUDECODE` / `CLAUDE_CODE_*` session markers (`cleanEnv`), which would otherwise make a thread started from an app that was itself run inside Claude Code stop saving its transcript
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
