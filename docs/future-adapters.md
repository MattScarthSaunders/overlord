# Future adapters

Cursor, Claude Code, Codex and Antigravity are wired. Each is a provider (`agentProviders` in `electron/adapters/types.ts`); the renderer only sees `provider` on workspaces and threads, so another can plug in on the same shape.

## Interface

```ts
type AgentAdapter = {
    listWorkspaces: () => Promise<WorkspaceRecord[]>;
    listThreads: (workspaceId: string) => Promise<ThreadRecord[]>;
    openWorkspace: (workspacePath: string) => Promise<void>;
    openThread: (threadId: string, workspacePath: string) => Promise<void>;
};
```

Personality keys for Claude are `claude:<hash>`, Codex's `codex:<hash>`, Antigravity's `antigravity:<hash>` (an md5 of the folder). Cursor keeps its existing ids. A folder used from several providers is one workspace (`ControllerService.byFolder`: the first provider listed keeps its id), and its camp has every provider's threads.

## Cursor: folderless threads and cloud agents

Implemented in `electron/adapters/CursorAdapter.ts`, `CursorCloud.ts`, `CursorCloudChat.ts` and `CursorWorkers.ts`.

- Chats from an editor window with no folder open keep their transcripts under `~/.cursor/projects/empty-window/agent-transcripts/`. They go to the Cursor Horde (`docs/character-system.md#horde`), named by the editor's composer name or, failing that, their first message. The CLI can't resume them, so opening one offers "Continue from transcript", which carries on in the horde's own scratch folder, `<app home>/cursor-horde` (and CLI chats there stay in the horde)
- Cloud agents (started from the Cursor app, the web, Slack or a phone) run on Cursor's machines. The Cursor app keeps a summary of each in its global `state.vscdb` (`ItemTable`, key `cloudAgentRepository.agents.<account>`: name, status, repository, last activity), read offline every 20 s at most. Status numbers there: 1 running, 2 finished, 3 error, 4 creating, 5 expired; running and creating count as active, the rest go by age. Archived, stopped and teammates' agents are left out
- A cloud agent on a repository goes to the camp of the open folder whose git `origin` is that repository (`folderRepo`); one started as a new project, or on a repository with no open folder, goes to the Cursor Horde
- Its conversation (the hover card) comes from Cursor's Cloud Agents API, `GET https://api.cursor.com/v0/agents/<id>/conversation`, with the user's own API key from Settings (stored in their `store.json`, never shipped), cached 15 s per agent. Without a key the card says to add one
- There's no CLI that attaches to a cloud agent, so its thread view runs an in-process stand-in in the terminal (`CloudChatProcess`, a `TerminalLaunch` with `virtual`): the conversation, redrawn as it changes (polled every 3 s while the agent's working, 10 s otherwise, with `GET /v1/agents/<id>` for its state), and a line to type on. A message goes to `POST /v1/agents/<id>/runs`, or, if the agent's mid-run (409), the same with `delivery: "steer"`. Replies typed here and in the Cursor app land in one conversation. "Open in editor" opens `https://cursor.com/agents/<id>`
- Showing a Cursor thread in the Cursor app too (the + scroll's "Also show a Claude or Cursor thread in its app", or the overlord's `start_thread` with `showInApp`): the thread is a Cursor agent run on this machine. A "My Machines" worker (`cursor-agent worker start`, one per folder, named `overlord-<folder>-<hash>`, its own `--data-dir` under `<app home>/cursor-workers`, the user's API key as `CURSOR_API_KEY`) connects the folder to Cursor; the agent is created on it with `POST /v1/agents` (`env: { type: "machine", name }`, `repos: [{ url: <the folder's origin> }]`, `workOnCurrentBranch`). Cursor only creates an agent with its first message, so the app picks the id up front (`agentId: "bc-<uuid>"`, which the API accepts) and keeps the thread in `cursorAppThreads` in `store.json` (folder, name, started) until then; those threads join the folder's camp straight away, with their state from the API rather than the Cursor app's slower copy. Workers stop when the app quits (and on their own after an hour idle) and start again before the next message. Cursor's API needs one repository for a machine agent (a repo-less one wants internal fields it doesn't document), so the folder must be a GitHub repository Cursor's GitHub app can reach; otherwise starting the thread, or its first message, says what's missing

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
- Showing a thread in the Claude app too: a Claude thread started from the app (the + scroll's "Also show a Claude or Cursor thread in its app", or the overlord's `start_thread` with `showInApp`) launches with `--remote-control "<folder>[: <prompt start>]"`. The desktop app lists it under "No folder" while it runs (and as disconnected after), and it can be continued there or on claude.ai/code. The name is kept per thread (`remoteThreads` in `store.json`), so resuming it in the app turns Remote Control on again. Agents are started without the `CLAUDECODE` / `CLAUDE_CODE_*` session markers (`cleanEnv`), which would otherwise make a thread started from an app that was itself run inside Claude Code stop saving its transcript
- Settings: enable toggle + optional config dir (`CLAUDE_CONFIG_DIR`)

## Codex

Implemented in `electron/adapters/CodexAdapter.ts`. The Codex desktop app (the ChatGPT app, `com.openai.codex`) and the Codex CLI share `~/.codex` (or `$CODEX_HOME`), so a thread run in a terminal here is one of the app's threads too.

- Threads: the `threads` table of the newest `state_<n>.sqlite` (folder `cwd`, title or name, times), archived ones and sub-agents' threads (`thread_spawn_edges`) left out. Each one's transcript is its rollout, `sessions/YYYY/MM/DD/rollout-<time>-<id>.jsonl`, watched for changes
- Workspaces: threads grouped by `cwd`. One in the home folder, or whose folder is gone, joins the Codex Horde
- Activity: the rollout's tail. `task_started` with no `task_complete` / `turn_aborted` after it is mid-turn (thinking after the user's message, active after a tool call or commentary); a running `codex` process whose command line names the session counts as running. Codex's own context messages (`<environment_context>` and the like) aren't the user's
- Feed and last thought: user and assistant `response_item` messages, with tool calls (`function_call`, `custom_tool_call`, `local_shell_call`…) as steps
- Open thread: `codex resume <id>` in the app's terminal; a new one runs `codex [prompt]`. The CLI is the one on PATH, else the copy inside the app (`/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex`)
- A new thread's id: Codex only names a session once its first message is sent, and can't be given one, so the app gives the thread its own id and keeps it (`codexThreads` in `store.json`: folder, start time, Codex's session id once known). The first session that turns up in that folder after the start is the thread's; from then on the app's id resumes it
- "Open in editor" brings the Codex app to the front
- Usage: `codex app-server` (a short-lived one, JSON-RPC over stdio), `account/rateLimits/read`: the primary and secondary windows, named by length (5h session, weekly, monthly). The CLI uses its own login; the app never reads it

## Antigravity

Implemented in `electron/adapters/AntigravityAdapter.ts` and `AntigravityHub.ts`.

- Listing: `~/.gemini/antigravity/conversation_summaries.db` (`conversation_summaries`: title, `workspace_uris`, run status, times), so the camps show conversations while the app's closed. Child conversations (sub-agents) are left out; while the app runs, its own list (`ListConversations`) drops archived ones
- The running app: its language server listens on localhost and writes its port and CSRF token to `~/.gemini/antigravity/daemon/hub_<port>.json` (readable only by the user). Requests are Connect JSON POSTs with `x-antigravity-csrf-token`. `product.v1.ConversationService` (Create / List / Get) is Antigravity's documented API (its built-in "conversations" skill); a conversation's steps (`GetCascadeTrajectorySteps`), sending the user's message (`SendUserCascadeMessage`, `{ cascadeId, items: [{ text }] }`) and the quota (`GetUserStatus`) come from the language server's own service, which the app uses
- Workspaces: a conversation's first `file://` workspace URI, else the folder it was started for here, else the Antigravity Horde
- There's no CLI to run (the `agy` CLI isn't installed with the app), so a thread opens as a chat in its terminal, the same stand-in as a Cursor cloud agent's (`CloudChatProcess` with a `ChatBackend`): the steps (user input, planner responses with their tool calls, errors), polled while open, and a line to type on. Everything said there is in the Antigravity app too. Reading and sending need the app running; otherwise the chat says to open it
- A new thread is `CreateConversation` (titled like a Claude remote thread, tagged `overlord`). Antigravity can't be pointed at a folder from outside, so the folder is kept against the conversation (`antigravityThreads` in `store.json`) for its camp, and the first message tells the agent which folder to work in (the note is left out of the feed)
- "Open in editor" brings the Antigravity app to the front
- Usage: `GetUserStatus`, each model's `quotaInfo` (`remainingFraction`, `resetTime`); models are grouped by family (a model's effort levels share a quota) and the two most used show

## Settings UI

- Show Claude / Codex / Antigravity (each on by default), Claude's config dir, Cursor's user dir and API key
- Usage orbs: whose usage the left and right orb show (`orbs` in settings, any provider or none: an empty orb with no shield, reading or tooltip), and each provider's opt-in to reading its usage

## File layout

```
electron/adapters/
  types.ts               # providers, workspace/thread records, bands
  CursorAdapter.ts       # + CursorCloud.ts, CursorWorkers.ts
  CursorCloudChat.ts     # the in-terminal chat for agents with no CLI
  ClaudeAdapter.ts
  CodexAdapter.ts
  AntigravityAdapter.ts  # + AntigravityHub.ts
```

The renderer keeps talking to IPC only. `ControllerService` asks each enabled adapter and merges workspace lists (tagged with `provider`).
