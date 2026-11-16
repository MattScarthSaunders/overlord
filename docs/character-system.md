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
| `idle` | Recent thread, quiet |
| `sleeping` | No update for a day (today / yesterday quiet window) |
| `dead` | No update for two or more days |

Active and thinking are the busy poses. Goblin visuals map `active`→rolling; `thinking` uses the idle clip.

## Default cast

- Presenter: `GoblinScoutPresenter` (Goblin Scout reduced sheet)
- Clips: idle, sleeping, dead, rolling — full original sheet kept under `src/assets/goblin-scout/full/`
- Registry default: `goblinScout`
- Fallback presenters: `cubePeople`, `simpleFace`

## Adding a presenter

```ts
registerPresenter('pixiCast', createPixiCastPresenter);
setActivePresenter('pixiCast');
```
