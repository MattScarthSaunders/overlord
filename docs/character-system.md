# Character system

Cube people are the default presenter. Domain data and drawing stay separated so presenters can change without rewriting scenes or adapters.

## Pieces

- `CharacterEntity` — workspace or thread identity, label, thought, activity, personality id
- `CharacterStage` — places entities, runs behaviors, handles hover/click
- `CharacterPresenter` — mounts/unmounts/updates a visual for one entity
- `Behavior` — tick plugins that patch layout pose (idle bob today)

Scenes (`WorkspaceScene`, `ThreadScene`) never import SVG internals. They feed entities + personalities into the stage.

## Activities

| Activity | When |
|---|---|
| `active` | Transcript still updating with assistant output |
| `thinking` | Last turn is the user; waiting on a reply |
| `idle` | Quiet, updated within the last 2 hours |
| `sleeping` | No update for 2 hours–1 day |
| `dead` | No update for more than 1 day |

Active and thinking are the busy poses. Goblin visuals map `active`→a work clip (read, think, saw, anvil, weld, write), switching to a different job every 6–14s; `thinking` uses the idle clip.

## Default cast

- Presenter: `GoblinScoutPresenter` (Goblin Scout reduced sheet)
- Clips: idle, sleeping, dead, rolling, wave (hover while idle), plus work clips read/think/saw/anvil/weld/write — full original sheet kept under `src/assets/goblin-scout/full/`
- Hats: ~40% of goblins (seeded by entity id) wear a purple floppy hat (it falls off onto the ground in front of them while they sleep); the sheet holds a hatted copy of every row at `hatOffsetY`
- Sheet source: `base.png`/`base.json` are the original reduced sheet; `python3 scripts/build-goblin-sheet.py` draws the work clips and hats and writes `sheet.png`/`sheet.json`
- Registry default: `goblinScout`
- Fallback presenters: `cubePeople`, `simpleFace`

## Adding a presenter

```ts
registerPresenter('pixiCast', createPixiCastPresenter);
setActivePresenter('pixiCast');
```

## Campfire

Workspaces are drawn as campfires (`CampfirePresenter`, registered as `campfire`); the hut presenter and sheet are still in the registry if you want to swap back. Clicking a campfire opens the usual thread view.

- Scene drawn in 112×68 art pixels and scaled 2.4×; each workspace gets a 315px cell
- Fire sheet: `src/assets/campfire/sheet.png`, built by `python3 scripts/build-campfire-sheet.py`
- Up to 5 of the workspace's threads sit round it as goblins (`members`, most lively first), each with its usual tunic and hat and animated by its own thread's activity

| Fire clip | When | Goblins |
|---|---|---|
| `roaring` + bright flickering glow | any thread active / thinking | active ones alternate idle and waving |
| `small` + soft glow | any idle | idle |
| `smoking` (embers, smoke) | any sleeping | asleep |
| `charcoal` | only dead threads (or none) | skeletons |

### Thread view fire

Opening a campfire walks up to it: the forest backdrop (`ForestBackdrop.vue`) draws a large fire behind the goblin row, in the same mode as the workspace's campfire. `ThreadScene` sets the mode through `setBackdropFire` (`src/forest/backdropFire.ts`) and clears it on leave.

- Sheet: `src/assets/campfire/sheet-large.png` (128×128 frames), built by `python3 scripts/build-campfire-large-sheet.py`
- Drawn at a whole-number scale picked from the window height (2–4×, `backdropFireScale`), set back from the goblins' feet
- Centred behind the goblin row and set back from their feet, with a parallax factor of 0.85 so it drifts a little as the row scrolls
- The forest dims a little; roaring and small fires throw a flickering warm light across it; smoking and charcoal leave it dark and cold
