# Onboarding: audit and design

Status: sections 1–2 built (the overlord's greeting); section 3 still open. Test in fresh mode: `"fresh": true` in `dev.json` (see `docs/dev-config.md`).

## 1. Audit: what a first-time user meets today

### What the app needs on the machine

| Needed for | What | Checked today? |
|---|---|---|
| Claude threads, Claude overlord | `claude` CLI on the login shell's PATH, logged in | No. A missing CLI only shows up as a failed thread start or overlord error ("Is the claude CLI installed?") |
| Cursor threads, Cursor overlord | `cursor-agent` CLI, logged in (`cursor-agent login`) | No, same as above |
| Opening a workspace (the + flow), focusing editor threads | Cursor or VS Code installed | No. `addWorkspace` opens the folder in the editor and fails if neither is there |
| The camp having anything in it | Claude history in `~/.claude/projects`, or Cursor/VS Code windows open | Not explained. With neither, the camp is empty, and so is the default view (open threads) |

Both CLIs can report login without touching the keychain: `claude auth status`
and `cursor-agent status`.

### Settings, and whether a new user should see them

| Setting | Default | Verdict |
|---|---|---|
| Cursor user directory | blank → `~/Library/Application Support/Cursor/User` | Advanced. Almost nobody changes it |
| **Cursor API key** | blank, placeholder "Needed to continue chats" | **Dead.** Stored and shown to the overlord, but nothing reads it. Remove it (or wire it up, if it was meant for the Cursor SDK) |
| Show Claude Code workspaces | on | Should follow detection: on if `claude` is installed |
| Claude config directory | blank → `~/.claude` | Advanced |
| Preferred browser | system default | Fine as is, not onboarding material |
| Usage orbs (Claude, Cursor; Codex and Antigravity in Settings) | off; macOS asks for keychain access when turned on | Worth offering, with the keychain prompt explained first |
| MCP access tokens | none (open on 127.0.0.1:7810) | Advanced |
| Connected devices (the connection server) | off; speech needs an OpenAI key | Advanced; a pointer to Settings → Connections |
| The overlord (provider, model, access) | not configured | Today's only first-run step (below) |

### Today's first launch

1. Loading screen, then the open threads view, which is empty for anyone with
   no live threads.
2. The overlord setup scroll opens straight away (`App.vue`, flag
   `overlord.introduced` in local storage): a provider form, before the user
   has seen anything the overlord would be steering.
3. Nothing says what the camp, goblins, scroll, runes or rope are.

Gaps: no welcome, no check that the tools exist, an empty first screen, and
the one setup step asks for a decision the user can't yet make well.

## 2. Design: the overlord greets the new boss

On first launch the overlord's scroll opens by itself
(`src/components/overlord/OverlordGreeting.vue`, inside `OverlordPanel`). His
lines are scripted and written out as he talks (he mouths along; a click
hurries him). He isn't powered by an agent yet, so nothing here calls one.

1. **Greeting.** He welcomes the new boss, who has come at last to take
   charge of the chaos, and says the goblins are already sniffing round the
   machine. The checks really have started, in the background. One button:
   *Show me what they've found*.
2. **Sniffing.** Loading lines appear one at a time on the scroll (Claude Code,
   its login, the Cursor agent, its login, an editor, existing camps). Each is
   ticked *done* as the next starts.
3. **Checklist and the basics.** One row per item with a status pill (ready,
   logged out, missing, none yet) and its fix:
   - CLI missing → *Install* (opens Terminal with the official installer)
   - logged out → *Log in* (`claude auth login` / `cursor-agent login` in Terminal)
   - no editor → *Get Cursor* / *Get VS Code* (download pages)
   When the window regains focus after a Terminal fix, he checks again.
   *Check again* does it by hand.
   **The minimum** is one agent logged in, plus choosing which one powers
   him (only ready agents are offered). *Raise the overlord* then configures
   him (haiku / auto, full reach) and marks setup done.
4. **Raised.** *To the camp* (the scroll rolls away) or *Advanced setup*.
5. **Advanced, all optional:** usage orbs (the keychain prompt explained
   first), the browser links open in, the overlord's model and reach (the
   existing setup form), and a pointer to Settings for history folders, MCP
   tokens and connected devices. *That'll do* closes it.

*Skip setup* is available until he's raised. If you skip, pulling the rope
later shows his usual setup form.

### How it works

- Detection: `electron/Onboarding.ts`, in the user's login shell (works when
  launched from Finder): `command -v`, `claude auth status` (JSON `loggedIn`),
  `cursor-agent status`, and app bundles in `/Applications` and
  `~/Applications`. It takes about a second.
- Actions are a fixed list (`SetupAction`). The renderer can't make the app run
  anything else.
- State: `onboarding.completedVersion` in `store.json`. A store written before
  this existed counts as done, so existing setups never see the greeting. Bump
  `onboardingVersion` to greet everyone again for new steps.
- IPC: `onboardingPending`, `checkSetup`, `runSetupAction`,
  `finishOnboarding`, `restartOnboarding`.
- Settings → App → *Run setup again*.
- The old `overlord.introduced` local-storage flag is gone.

## 3. Still open

1. **Truly empty users.** Fresh mode still reads your real Claude and Cursor
   history, so the "no camps yet" row and empty camp can't be seen. Option: a
   `--empty` fresh run reading history from empty folders.
2. **Cursor API key** in Settings: unused. Remove, or wire up?
3. **After setup:** empty-state messages for Open threads and the camp, and
   whether to add one-time hints (+, the view toggle, the rope).
