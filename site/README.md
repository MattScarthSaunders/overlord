# overlord-app.com

The website: plain HTML, CSS and a little JavaScript, no build step. Open
`index.html` through any static server to preview it:

```bash
npm run dev:site   # http://localhost:8000 (python3 -m http.server -d site 8000)
```

| Page | File |
| --- | --- |
| Home: the stage, why it exists, features, download | `index.html` |
| Docs | `docs/index.html` |
| Not found | `404.html` |

The art comes from the app: the forest flats are `src/assets/forestBackground/`,
the fire is the loading screen's (`public/loading/`,
built by `scripts/build-loading-screen.py`). Copy them across again if they
change. The "What you get" scenes use the goblin and campfire
sheets (`src/assets/goblin-scout/sheet.png` → `assets/sprites/goblins.png`,
`src/assets/campfire/sheet.png` → `assets/sprites/campfire.png`). The camps
(`assets/camps.js`) copy the app's `CampfirePresenter`: its seats, ground
line, tunic colours and clip timings.
Features 2-4 are screenshots of the real app (`assets/shots/`), taken with
made-up workspaces and threads so no one's own work shows: the renderer was run
in a browser through Vite with a stand-in for the preload API
(`window.overlordApp`), and the phone page with a stand-in connection server.
Retake them the same way when the UI changes. Clicking one opens it full size
(`assets/lightbox.js`).
`assets/sprites/overlord.png` is the overlord in every reward
(`src/components/overlord/OverlordGoblin.vue` with every `dress` item on and
`still`, at scale 1, exported from its canvas). The stage's choreography is in
`assets/stage.js`: the scene is set when the page opens and reeled in when you
scroll down.

## Deploying

Render hosts it as a static site (service `overlord-site`), serving this
folder at https://www.overlord-app.com.

- **Pull requests** that touch `site/` run the *Site* workflow
  (`.github/workflows/site.yml`): HTML validation and a local link check.
- **Merging to main** deploys. Render waits for the checks on the commit to
  pass, and only deploys when something under `site/` changed.

## Downloads

The download buttons point at GitHub Releases:
`releases/latest/download/Overlord-arm64.dmg`. Pushing a version tag runs the
*Release* workflow (`.github/workflows/release.yml`), which builds the app on
an Apple silicon runner and attaches the installer under that name:

```bash
npm version patch
git push --follow-tags
```
