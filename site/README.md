# overlord-app.com

The website: plain HTML, CSS and a little JavaScript, no build step. Open
`index.html` through any static server to preview it:

```bash
python3 -m http.server -d site 8000   # http://localhost:8000
```

| Page | File |
| --- | --- |
| Home: the stage, why it exists, features, download | `index.html` |
| Docs | `docs/index.html` |
| Not found | `404.html` |

The art comes from the app: the forest flats are `src/assets/forestBackground/`,
the fire and dancing goblins are the loading screen's (`public/loading/`,
built by `scripts/build-loading-screen.py`). Copy them across again if they
change. The stage's choreography is in `assets/stage.js`.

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
