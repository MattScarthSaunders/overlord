# Building the Mac app, and updating it

## Build

```bash
npm run dist              # this Mac's architecture (Apple silicon: arm64)
npm run dist:universal    # one app for Apple silicon and Intel
```

The output goes to `release/` (ignored by git):

| File | What it's for |
|---|---|
| `Overlord-<version>-<arch>.dmg` | The installer: open it and drag the app to Applications. |
| `Overlord-<version>-<arch>.zip` | The same app, zipped, for when a .dmg is awkward. |
| `mac-<arch>/Overlord.app` | The app itself, unpacked. |

`dev.json` is never read by a build (docs/dev-config.md).

Config: the `build` section of `package.json` (electron-builder).

## Installing, and installing an update

1. Quit Overlord if it's running.
2. Open the new `.dmg` and drag **Overlord** onto **Applications**.
   For an update, choose **Replace**.
3. Open it from Applications.

An update replaces only the app. Your data stays where it is, outside the
app (docs/app-data.md), and the new version picks it up:

- `~/.overlord/`: settings, goblin personalities, the overlord,
  XP and claimed rewards, MCP tokens, device keys.
- `~/Library/Application Support/overlord/`: local storage
  (first-run flags) and window position.

Bump `version` in `package.json` before building an update
(`npm version patch --no-git-tag-version`), so you can tell the builds
apart. To be safe before a big update, `npm run backup-data` first.

### From Agent Controller (before the rename)

The app used to be called Agent Controller. The first time Overlord opens,
it moves Agent Controller's data across (`electron/RenameMigration.ts`):

- `~/.agent-controller/` → `~/.overlord/`
- `~/Library/Application Support/agent-controller/` → `…/overlord/`
- the overlord's Claude Code history (`~/.claude/projects/…-agent-controller-overlord`)
  and Cursor chats, which are filed under his folder's path, so he carries
  on the same conversation.

Quit Agent Controller (and any `npm run dev` started before the rename)
first. If it's still running, Overlord says so and quits without moving
anything. Then move **Agent Controller** from Applications to the Bin. If
"Open at login" was on, turn it on again in Overlord's Settings; the old
login item points at the app you binned.

Each folder moves only if the new one isn't there yet, so this happens once.
Old backups in `~/.agent-controller-backups` still restore (to the old
names), and Overlord moves them across again if `~/.overlord` is gone.

### The installed app and `npm run dev` share everything

They read and write the same data and use the same ports (MCP 7810,
connections 7801), so run one at a time. The built app only ever runs one
copy of itself: opening it again shows the window that's already open.

## Keeping data safe across updates (for whoever changes the code)

A new version opens whatever an older one saved, so:

- **Don't move or rename the data folders.** `~/.overlord` is set in
  `electron/Profile.ts`. Electron's own folder is pinned there too, to
  `overlord`. Otherwise Electron would name it after `productName`
  ("Overlord") and an update would start with fresh local storage.
- **Keep `appId`** (`io.overlord.app`) the same, so macOS treats
  each build as the same app (its Local Network permission, for one). It
  changed once, with the rename, so macOS asks for that permission again.
- **Read old files kindly.** Fill in fields an older version didn't write,
  rather than throwing the file away. Look out for `electron/progress/Progress.ts`:
  it starts from zero XP when `progress.json` isn't `version: 1`. If you
  bump that version, convert the old file instead.

## Signing, and opening it on another Mac

The app is signed ad hoc (`mac.identity: "-"`). That's enough for the Mac
that built it, which opens it like any other app. There's no Apple
Developer ID, so it isn't notarized. On another Mac, a copy downloaded from
the internet or sent over AirDrop is blocked the first time ("can't be
opened" / "Apple could not verify"). To open it there, either:

- **System Settings → Privacy & Security → Open Anyway** after the first
  try, or
- `xattr -dr com.apple.quarantine "/Applications/Overlord.app"`.

Updates don't need that again: the app installs them itself
(`electron/update/SelfUpdate.ts`). A file the app downloads isn't
quarantined (only browsers and the like mark downloads), so the new copy
opens as the old one did. It takes the release's
`Overlord-<version>-arm64.zip`, checks the file against the SHA-256 GitHub
publishes for it, unpacks it beside the app with `ditto`, checks it's
Overlord at that version with an intact signature, swaps it in with two
renames and restarts. The replaced copy is deleted at the next start. So
every release must carry that zip (`release.yml` uploads it).

With a Developer ID certificate, set `mac.identity` to it, turn
`hardenedRuntime` back on and add notarization. That would remove the
first-install prompt as well, and would allow electron-updater in place of
SelfUpdate.ts: macOS only lets Squirrel apply updates to properly signed
apps.

## What's different in the built app

`electron/Packaged.ts`, built app only:

- **One copy at a time**, as above.
- **Your shell's PATH.** Opened from Finder, an app gets only the system
  PATH. The app asks your login shell for its PATH at start-up, so it finds
  `claude`, `cursor-agent` and the editor CLIs as your terminal does.

Also in the build config: `node-pty` is unpacked from the app archive
(`asarUnpack`), because its `spawn-helper` has to be a real file on disk.
It ships prebuilt for both architectures, so there's no native rebuild
(`npmRebuild: false`). The editor "focus" extension is bundled and
installed from inside the app.
