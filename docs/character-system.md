# Character system

Goblins (threads) and campfires (workspaces) are the default presenters. Domain data and drawing stay separated so presenters can change without rewriting scenes or adapters.

## Pieces

- `CharacterEntity` — workspace or thread identity, label, thought, activity, personality id
- `CharacterStage` — places entities, lays out their poses, handles hover/click
- `CharacterPresenter` — mounts/unmounts/updates a visual for one entity
- `CampLife` — in the thread views, idle goblins wander off to the backdrop fire and huddle round it, and come back when there's work

Scenes (`WorkspaceScene`, `ThreadScene`, `OpenThreadsScene`) never import drawing internals. They feed entities + personalities into the stage.

## Activities

| Activity | When |
|---|---|
| `active` | Transcript still updating with assistant output |
| `thinking` | Last turn is the user; waiting on a reply |
| `idle` | Quiet, updated within the last 2 hours |
| `sleeping` | No update for 2 hours–1 day |
| `dead` | No update for more than 1 day |

Active and thinking are the busy poses. Goblin visuals map `active`→a work clip (read, think, chop, anvil, weld, write), switching to a different job every 6–14s; `thinking` uses the bouncy `fidget` clip. `idle` goblins drift between pastimes (stand about, hands in pockets flicking a pebble, whistling, blowing bubblegum, toasting marshmallows (only by a fire), sitting), switching every 10–24s. Many of these are level rewards, only played once claimed (`docs/progress.md`).

## Default cast

- Presenter: `GoblinScoutPresenter` (Goblin Scout reduced sheet)
- Clips: idle pastimes idle/pockets/whistle/gum (blow a bubble, pop, splat)/marshmallow/sit, fidget (the original bouncy idle), sleeping, dead, rolling, wave (just finished work, until opened), walk and run (CampLife), dance (the loading screen), plus work clips read/think/chop/anvil/weld/write. Walk and run come from the full original sheet in `src/assets/goblin-scout/full/`
- Sheet source: `base.png`/`base.json` are the original reduced sheet; `uv run --with pillow python scripts/build-goblin-sheet.py` draws the work and pastime clips and writes `sheet.png`/`sheet.json`
- Drawn clips live in `scripts/goblin_sheet/clips.py`, posed on a rig (`rig.py`): `f.body(legs=...)` picks a stance (stand, wide, lunge, crouch, sit), `f.arm(side, hand, elbow=None)` draws an arm as shoulder → elbow → hand, at most 6.5px long — the build fails on a longer one, so move the prop in or step the goblin over with `body(dx=...)` (presets: `'hang'`, `'pocket'`), and props go on a layer — `back`, `back_arm`, `body`, `held`, `front_arm`, `front`, `fx` — so the far arm tucks behind the body and an anvil can stand in front of it. `f.light(...)` lights up nearby pixels (sparks, weld arc)
- Each layer is remastered to 2x on its own (Scale2x, shading, selective outline, pupils, mouth, belt; `remaster.py`) and then stacked. `sheet.json` stays in 1x units, so sprites are sized and positioned exactly as before and the extra pixels show as finer detail. Clips longer than a row wrap onto the next. The grey tunic is four shades (`meta.tunicRamp`), all re-tinted at runtime; sleep Zzz are baked white by the build
- Preview: `uv run --with pillow python scripts/preview-goblin.py <out dir> [clip ...] [--tunic navy]` writes a GIF per clip at real timings, a numbered frame strip per clip, and `all.png` (every clip, one per row)
- Registry default: `goblinScout`
- Fallback presenters: `cubePeople`, `simpleFace`

## Adding a presenter

```ts
registerPresenter('pixiCast', createPixiCastPresenter);
setActivePresenter('pixiCast');
```

## Campfire

Workspaces are drawn as campfires (`CampfirePresenter`, registered as `campfire`); the hut presenter and sheet are still in the registry if you want to swap back. Clicking a campfire opens the usual thread view.

- Scene drawn in 112×68 art pixels and scaled 2.4×; each camp's cell is as wide as it needs (`CharacterStage.cellWidthFor`): its fire or banner and the goblins it has (`campReach` / `bandReach`), or its name and counts if they're wider (measured once drawn), at least 110px, plus a 30px gap. Quiet camps bunch up; a busy one spreads out without reaching its neighbour
- Fire sheet: `src/assets/campfire/sheet.png`, built by `python3 scripts/build-campfire-sheet.py`
- Both fire sheets are sampled at 2x (`RES` in the scripts) with 1x frame coordinates in their JSON, like the goblin sheet
- The camp's order is settled each time the view is opened (not reshuffled while it's showing): hordes first, then camps by how busy they are (active, thinking, idle, sleeping), then dead and empty ones; camps alike stay in name order
- Up to 5 of the workspace's threads sit round it as goblins (`members`, most lively first), each with its usual tunic and animated by its own thread's activity

| Fire clip | When | Goblins |
|---|---|---|
| `roaring` + bright flickering glow | any thread active / thinking | active ones work (same jobs as the thread view, switching every 6–14s); thinking ones fidget |
| `small` + soft glow | any idle | idle pastimes; a thread that just finished work waves until you open it |
| `smoking` (embers, smoke) | any sleeping | asleep |
| `charcoal` | only dead threads (or none) | skeletons |

## Horde

Threads with no folder of their own gather in a horde instead of round a campfire: one per provider, named after it ("Claude Horde"). In the code it's a band (`kind: 'band'` on the workspace, id `<provider>:band`). Today that's Claude desktop threads started in the Code tab without choosing a folder: the desktop app runs those in a throwaway folder under `~/Library/Application Support/Claude/scratch-workspaces/`, so `ClaudeAdapter` gathers every thread there into the Claude Horde. A desktop thread started on a chosen folder records that folder, and joins its campfire like any other. The Cursor Horde gathers Cursor chats from editor windows with no folder open, and Cursor cloud agents on no repository that's open here (e.g. ones started from Slack). The Codex Horde has Codex threads run in the home folder (or a folder that's gone), and the Antigravity Horde conversations with no folder; see `docs/future-adapters.md`.

- Drawn by `BannerPresenter` (registered as `banner`): a little banner on a pole stuck in the ground, the provider's mark on its cloth (`src/components/crest/bannerArt.ts`; the marks are the usage orbs' shields', `crestArt.ts`), with up to 10 of the horde's threads huddled round it, facing the pole. Same scene size and scale as a campfire
- The banner is drawn at 2x like the goblin and fire sheets, every pixel snapped to its own palette, and its cloth stirs a little in the wind: each row nudged sideways by a slow ripple, still at the crossbar and about an art pixel either way at the tails, in half-pixel steps
- No fire, so no glow and no marshmallows, but it dims the same way as its threads go to sleep or die, and busy goblins are a little livelier
- Goblins round a campfire and in a horde share their animation (`campGoblins.ts`)
- Clicking it opens the usual thread view (no limit on goblins there), with the banner standing where the fire would be (`setBackdropBanner`): idle goblins still walk up and gather round it, but never toast marshmallows (`CampLife.setHasFire(false)` keeps them off `is-by-fire`). The fire's mode still sets the evening's mood, without its light. There's no folder to open, so the bar has no "Go to workspace" rune, and a horde isn't offered as a place to start a thread

### Thread view fire

Opening a campfire walks up to it: the forest backdrop (`ForestBackdrop.vue`) draws a large fire behind the goblin row, in the same mode as the workspace's campfire. `ThreadScene` and `OpenThreadsScene` set the mode through `setBackdropFire` (`src/forest/backdropFire.ts`) and clear it on leave. A workspace's dead threads are headstones among the trees behind the fire, half sunk in fog; the more dead, the further the graveyard spreads, and any stone opens the list of the fallen (`GraveyardLayer`). At level 100 the overlord's statue stands behind the fire on the open threads page (`OverlordStatue.vue`, `setBackdropStatue`).

- Sheet: `src/assets/campfire/sheet-large.png` (128×128 frames), built by `python3 scripts/build-campfire-large-sheet.py`
- Drawn at a whole-number scale picked from the window height (2–4×, `backdropFireScale`), set back from the goblins' feet
- Centred behind the goblin row and set back from their feet, with a parallax factor of 0.85 so it drifts a little as the row scrolls
- The forest dims a little; roaring and small fires throw a flickering warm light across it; smoking and charcoal leave it dark and cold

## Loading screen

Goblins dancing round a roaring fire on black, from the moment the window opens until the workspace view has loaded.

- Plain HTML + CSS, no JavaScript, so it doesn't wait for the app's code: the markup is in `index.html`; the sprites and animations in `public/loading/` are generated by `uv run --with pillow python scripts/build-loading-screen.py` (rerun it after rebuilding the goblin or large campfire sheets). It cuts the goblin `dance` clip (pre-tinted, one row per tunic) and the large fire's `roaring` clip, and writes CSS that moves each goblin round an ellipse — facing the way it's going, smaller and dimmer round the back, in front of the fire across the front
- Electron creates the window before starting its servers and only shows it once the page has painted, so it opens straight onto the dance (`electron/Main.ts`)
- The first scene (`OpenThreadsScene`, which the app opens on; `WorkspaceScene` emits it too) emits `ready` after its first load (or failure); `App.vue` calls `dismissLoadingScreen()` (`src/loading/LoadingScreen.ts`), which fades it out
