# Overlord

A whimsical desktop camp over your coding agents. Every Claude Code and Cursor
workspace is a campfire, every thread a goblin sat round it, and the overlord
swings overhead keeping them all in line. It never changes what the agents can
do: it's a fun way to see and steer them.

Formerly Agent Controller. Overlord moves its data across the first time it
opens ([docs/packaging.md](docs/packaging.md#from-agent-controller-before-the-rename)).

## Run

```bash
npm install
npm start          # or npm run dev
```

To build an installable Mac app (`.dmg`) and update it without losing
anything: `npm run dist`, see [docs/packaging.md](docs/packaging.md).

macOS. The app reads Claude Code's history (`~/.claude`) and Cursor's local
storage (`~/Library/Application Support/Cursor/User`). On first launch the
overlord checks for the `claude` and `cursor-agent` CLIs and an editor, and
walks you through setting himself up (`docs/onboarding.md`).

## What you get

- **The camp.** One campfire per workspace, with a goblin for each of its
  threads. The fire roars while any thread is working, burns low when idle,
  smokes over sleeping goblins, and goes to charcoal and skeletons when only
  dead threads remain. Goblins have personalities (long-hover to see one) and
  show their thread's last thought.
- **Open threads** (the view the app opens on) and each workspace's threads,
  round a big fire in the forest. Open a thread to carry on with it in the
  app's own terminal, or start a new one with **+**.
- **The overlord.** Pull his rope to talk to him. He runs on Claude or Cursor
  (your choice), and can find threads, open workspaces and steer the app for
  you. Ask him to change a setting (the audio, the usage orbs, anything in
  Settings) or to help you set something up.
- **XP, levels and rewards.** Finished work earns XP; levels bring new goblin
  animations, finery for the overlord, a golden cursor gauntlet, a hall of
  fame and, at 100, a statue. Claimed rewards can be switched off and on
  again (`docs/progress.md`).
- **Usage orbs** for Claude and Cursor limits, opt-in in Settings.
- **A ka-ching when a thread is done** and waiting on you: the built-in one or
  a sound file of your own, in Settings → Audio. Mute a single thread with
  the speaker rune on its scroll.
- **Campfire music** as the app opens: once through, or looped.
- **Sound effects and ambience:** button clicks, a goblin's "hmm?", "ahh" or "ooh!" when you
  click one, trumpets on a level up, the sounds of goblins at work (on
  screen only), and in the background the forest, crackling fires and, by a
  graveyard at its biggest, owls. Each can be turned off or down, with a
  master volume and mutes, in Settings → Audio.
- **Connected devices.** Talk to the overlord from your phone (scan the QR
  code in Settings → Connections), a desk device (an ESP32-S3 voice board) or
  a script, over your network: hold to talk, and hear him answer
  (`docs/connections.md`, `docs/esp32-s3-box.md`).
- **MCP server** so other agents can read and steer the camp (below).

Personalities and settings live in `~/.overlord/store.json`. Where
everything else is kept: `docs/app-data.md`.

## MCP

While the app is running it serves a Streamable HTTP MCP endpoint on localhost:

```
http://127.0.0.1:7810/mcp
```

Clients can `POST` JSON-RPC `tools/list` and `tools/call`. Tools cover
workspace and thread reads plus actions like open workspace/thread,
regenerate personality, and close/reopen threads.

Issue **one access token per user** in Settings → MCP access tokens. Tokens
live in `~/.overlord/store.json`. Once any token exists, every caller
must send `Authorization: Bearer <token>`; any issued token is accepted.

| Env | Default | Meaning |
| --- | --- | --- |
| `OVERLORD_MCP_PORT` | `7810` | Listen port (`127.0.0.1` only) |
| `OVERLORD_MCP_TOKEN` | unset | Optional bootstrap token accepted in addition to issued ones |

## Docs

- [Building the Mac app, and updating it](docs/packaging.md)
- [App data, fresh mode and backups](docs/app-data.md)
- [Dev config (`dev.json`)](docs/dev-config.md)
- [Onboarding](docs/onboarding.md)
- [XP, levels and rewards](docs/progress.md)
- [Characters: goblins, campfires, the forest](docs/character-system.md)
- [Connections: talking to the overlord from other devices](docs/connections.md)
- [Setting up an ESP32-S3 box](docs/esp32-s3-box.md)
- [Watching Slack](docs/slack-watch.md)
- [Adapters (Claude, Cursor, Codex later)](docs/future-adapters.md)

## License

MIT, see [LICENSE](LICENSE).
