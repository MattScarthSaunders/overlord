# Dev config (`dev.json`)

`npm run dev` reads an optional `dev.json` at the repo root. Without it, or
with it empty (blank or `{}`), the app runs as it would for real. A build
(`npm run build`, a packaged app) never reads it. It's in `.gitignore`, so
each of us keeps our own.

```json
{
    "level": 25,
    "fresh": true,
    "loadTime": 5000
}
```

| Setting | What it does |
|---|---|
| `level` | Pretend to be at this level (0-100), whatever the XP says. XP still counts, but the level stays put and no level-ups fire. Rewards claimed meanwhile are kept apart (`devClaimed` in `progress.json`), so the real claims are untouched; take `level` out and they're back. The XP bar's tooltip says the level is from here. |
| `fresh` | Run as a first-time user, with its own data that's wiped every run (what `npm run dev:fresh` used to do). See `docs/app-data.md`. |
| `loadTime` | Keep the loading screen up for at least this many milliseconds from the page starting, then lift it as soon as the app is ready. `0` keeps it up for good. Leave it out for the normal behaviour. |

It's read when the dev server starts: restart `npm run dev` after changing it.
A mistake (bad JSON, an unknown setting, a wrong type) stops the dev server
with a message saying what's wrong. The settings in use are printed as
`[dev.json] {...}` when it starts.

Code: `electron/DevConfig.ts` (reads and checks the file), `vite.config.ts`
(hands it to Electron in `AGENT_CONTROLLER_DEV_CONFIG`, and switches the
profile for `fresh`), `electron/progress/Progress.ts` (the level),
`src/loading/LoadingScreen.ts` (the load time).
