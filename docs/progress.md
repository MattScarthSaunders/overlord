# The XP bar

A thin bar along the bottom edge of the window: levels 0 to 100, earned by the
tokens your agents burn. Hover it for the level and each provider's tokens and
share. It's hidden while neither usage tracker (the usage orbs, in Settings) is
on and no XP has been earned. Code: `electron/progress/`, `src/components/bar/XpBar.vue`.

## XP: tokens, priced

Tokens aren't equal. A token re-read from Claude's cache costs a twentieth of a
fresh one, output costs five times input, and Opus costs forty times Haiku.
Raw counts would mostly reward long conversations: over 95% of Claude Code's
tokens are cache reads. So every token is priced at its model's list API price
(`Pricing.ts`), and XP is that cost: **1,000 XP = $1**. This is a measure of
work, whatever plan you're actually on.

| Provider | Where its usage comes from |
|---|---|
| Claude | Claude Code's transcripts (`~/.claude/projects/**.jsonl`, or the Claude config folder in Settings): every assistant message records its tokens and model. Read every 30 s, only what's new, while the Claude usage orb is on. Fast mode counts double. |
| Cursor | Cursor's dashboard usage events (Cursor keeps no token counts on disk), with the Cursor CLI's login, only once the Cursor usage orb is on in Settings. Read every 2 min, looking back an hour for requests Cursor lists late. Cursor's own cost per event when it gives one, else priced by model. |

Counting starts when the app first runs with the XP bar; older transcripts
don't count.

## Levels (`Levels.ts`)

Level 1 is free: the first time a thread finishes a task (a goblin goes from
working to idle, the same moment it waves). XP earned before then still counts.

After that, each level costs more than the last, growing at a different rate per band:

| Levels | Each level | Growth |
|---|---|---|
| 2-10 | 500 → 3,000 XP | 25% a level |
| 11-25 | 3,300 → 15,000 | 11% a level |
| 26-75 | 15,500 → 50,000 | +700 a level |
| 76-100 | 60,000 → 120,000 | 3% a level (about a heavy day's work each) |

A heavy day of Claude Code work is roughly $50-90 of tokens: 50,000-90,000
XP. At 60,000 a day, it takes:
- level 10: a few hours
- level 25: about 2 days
- level 75: about a month
- level 100: about two months

## Unlocks (`Unlocks.ts`)

Levels unlock the goblins' animations and the overlord's finery. At level 0
the goblins only stand about, sit, and kick rocks (hands in pockets) when idle, and
only think when working; the overlord wears his torn brown tunic on a bare
plank. Animations that show a thread's state (waiting, asleep, dead, done,
walking about) are never locked.

| Level | Unlocks |
|---|---|
| 1 | Nothing: the overlord comes down to congratulate you on the first finished task |
| 2 | Whistling a little tune (idle) |
| 3 | Reading (work) |
| 4 | Writing (work) |
| 5 | Bubble gum (idle); claiming it, the overlord is relieved the boys have gum again |
| 6 | Chopping (work) |
| 7 | Anvil (work) |
| 8 | Welding (work) |
| 9 | Sleeping bags for sleeping goblins (`scripts/build-sleeping-bag.py`) |
| 10 | The overlord's cushion |
| 25 | His scarf |
| 50 | His cape |
| 75 | His crown |

Rewards have to be claimed. Once a level brings one, a gift box turns up
under the top-left banner ("Claim rewards"); it opens the overlord's scroll on
the rewards: every one, its level, and whether it's claimed, ready or still to
come. It's always reachable from the gift rune in the bottom bar too (and
the sparkle rune on his scroll switches between it and the chat). Nothing changes in
the camp until it's claimed. Claiming one, he says something about it (the
bubble gum gets his relieved speech); his own rewards say, in his words, why
he deserves them. Claims are kept in `progress.json`.

The level 1 speech is written into his chat as he comes down (not his model
session; he's told about it with your next request). The level-up banner over
the bottom bar says when there's something to claim. The renderer follows the
level and claims in `src/progress/level.ts`.

## State

`progress.json` in the app's folder: the XP, per-provider totals, XP per
day (90 days), and where reading each transcript got to. Delete it to start
again from zero.
