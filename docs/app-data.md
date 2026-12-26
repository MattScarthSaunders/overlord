# App data, and running fresh

## Where the app keeps things

| What | Normal (`npm run dev`, and the installed app) | Fresh (`"fresh": true` in `dev.json`) |
|---|---|---|
| Settings (audio included), goblin personalities, closed and muted threads, threads shown in the Claude or Cursor app, Codex and Antigravity threads started here, MCP tokens (`store.json`) | `~/.overlord/` | `~/.overlord-fresh/` |
| The overlord: setup, instructions, chat | `~/.overlord/overlord/` | `~/.overlord-fresh/overlord/` |
| XP, level and claimed rewards (`progress.json`, docs/progress.md) | `~/.overlord/` | `~/.overlord-fresh/` |
| The Slack watcher: settings and cases (`slack/`, docs/slack-watch.md) | `~/.overlord/slack/` | `~/.overlord-fresh/slack/` |
| The hall of fame's last tally (`hall-of-fame.json`, rebuilt when stale) | `~/.overlord/` | `~/.overlord-fresh/` |
| The connection server's HTTPS certificate, for the phone page (`connections-tls/`) | `~/.overlord/` | `~/.overlord-fresh/` |
| Hand-off transcripts (continuing Cursor editor threads) | `~/.overlord/handoffs/` | `~/.overlord-fresh/handoffs/` |
| Electron's data: local storage (first-run flags such as the overlord intro, the thread scroll lowered), window position, caches | `~/Library/Application Support/overlord/` | `~/.overlord-fresh/electron/` |
| The earlier local server's folder, read once to carry its devices and speech key over (docs/connections.md) | `~/.hand/` | `~/.overlord-fresh/old-server/` |
| The app's MCP server | port 7810 | port 7820 |
| The connection server (docs/connections.md) | port 7801 (phones: 7802), announced on the network | ports 7821 and 7822, not announced |
| Electron build output (dev) | `dist-electron/` | `dist-electron-fresh/` |

The installed app (docs/packaging.md) uses the normal column, so it shares
everything with `npm run dev`. An update replaces the app, never these.

Read in both modes, never copied: Claude Code's history (`~/.claude`, or the
folder set in Settings) and Cursor's. A first-time user has their own, so a
fresh run still shows your real workspaces and threads.

Shared by both, and the same each time (so nothing piles up): the small
"focus" extension copied into `~/.cursor/extensions` and `~/.vscode/extensions`,
and `~/.overlord/focus-request.json`, which that extension reads.

## Separate mode

`"separate": true` in `dev.json` works like fresh mode, but its data, in
`~/.overlord-dev`, is kept between runs. It uses ports 7830 (MCP), 7831 and
7832, and builds to `dist-electron-dev/`.

## Fresh mode

`npm run dev` with `"fresh": true` in `dev.json` (see `docs/dev-config.md`)
runs the app as a first-time user would have it:

- `~/.overlord-fresh` is deleted and recreated at the start of every
  fresh run, so there is only ever one fresh copy, however often you run it.
- It can run alongside a normal dev run (other MCP and Vite ports, its own
  build output), and doesn't touch the normal data. `dev.json` is read when
  `npm run dev` starts, so start one, change `fresh`, and start the other.
- The window title says "(fresh)".
- The connection server is off in a new setup. Turned on, it uses ports 7821 and 7822
  and isn't announced on the network, so your devices stay with the normal
  app.
- Starting threads in fresh mode starts real agents in real folders, like the
  normal app.

Set up in `electron/Profile.ts` (imported first by `electron/Main.ts`) and
`vite.config.ts`.

## Backups

`npm run backup-data` (`scripts/backup-app-data.sh`) archives the normal
mode's data to `~/.overlord-backups/<date-time>.tar.gz` (readable by
you only: it has API keys and device keys). Browser caches are left out. To restore, with the app closed:

```sh
tar -xzpf ~/.overlord-backups/<archive>.tar.gz -C ~
```
