# App data, and running fresh

## Where the app keeps things

| What | Normal (`npm run dev`) | Fresh (`"fresh": true` in `dev.json`) |
|---|---|---|
| Settings, goblin personalities, closed threads, MCP tokens (`store.json`) | `~/.agent-controller/` | `~/.agent-controller-fresh/` |
| The overlord: setup, instructions, chat | `~/.agent-controller/overlord/` | `~/.agent-controller-fresh/overlord/` |
| Hand-off transcripts (continuing Cursor editor threads) | `~/.agent-controller/handoffs/` | `~/.agent-controller-fresh/handoffs/` |
| Electron's data: local storage (first-run flags such as the overlord intro, the thread scroll lowered), window position, caches | `~/Library/Application Support/agent-controller/` | `~/.agent-controller-fresh/electron/` |
| Local server: API keys (`.env`), vault, sessions | `~/.hand/` | `~/.agent-controller-fresh/hand/` |
| The app's MCP server | port 7810 | port 7820 |
| Electron build output (dev) | `dist-electron/` | `dist-electron-fresh/` |

Read in both modes, never copied: Claude Code's history (`~/.claude`, or the
folder set in Settings) and Cursor's. A first-time user has their own, so a
fresh run still shows your real workspaces and threads.

Shared by both, and the same each time (so nothing piles up): the small
"focus" extension copied into `~/.cursor/extensions` and `~/.vscode/extensions`,
and `~/.agent-controller/focus-request.json`, which that extension reads.

## Fresh mode

`npm run dev` with `"fresh": true` in `dev.json` (see `docs/dev-config.md`)
runs the app as a first-time user would have it:

- `~/.agent-controller-fresh` is deleted and recreated at the start of every
  fresh run, so there is only ever one fresh copy, however often you run it.
- It can run alongside a normal dev run (other MCP and Vite ports, its own
  build output), and doesn't touch the normal data. `dev.json` is read when
  `npm run dev` starts, so start one, change `fresh`, and start the other.
- The window title says "(fresh)".
- The local server doesn't start at launch in a new setup; if you turn it on in
  both at once, they'd want the same ports (7801-7803).
- Starting threads in fresh mode starts real agents in real folders, like the
  normal app.

Set up in `electron/Profile.ts` (imported first by `electron/Main.ts`) and
`vite.config.ts`.

## Backups

`npm run backup-data` (`scripts/backup-app-data.sh`) archives the normal
mode's data to `~/.agent-controller-backups/<date-time>.tar.gz` (readable by
you only: it has API keys and the vault). Browser caches and the local
server's installed binaries are left out. To restore, with the app closed:

```sh
tar -xzpf ~/.agent-controller-backups/<archive>.tar.gz -C ~
```
