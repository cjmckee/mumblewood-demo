# The foreman

The foreman is the game doing the labour management that the bot audit found decides almost every run (see
[the pacing and difficulty plan](pacing-difficulty-plan.md), §2). It is on by default in new runs, and it's a setting
the player can turn off.

## What it does

Every 3 game hours, and also in the hour after any of these, the foreman:

- staffs the colony for the current charter, as the expert bot does (`autoStaff`): each settler gets one trade, with
  doctors and builders kept, and workshops get a staffing priority;
- sets what workshops make (`manageRecipes`): recipes, their order and production limits, aimed at the charter and the
  finale's chosen routes.

It never picks or abandons a charter, builds or researches: those stay the player's decisions. Abandoning a stuck
charter (from the Crown's patience card) is the player's call.

Things that make it look again in the next hour:

- a building finishing;
- a charter being picked;
- a new settler settling in;
- the player turning it on, pressing "Reset work" or handing something back.

It runs inside `tick`, so it's part of the deterministic sim. A seed plus the player's commands still replays exactly.
A bare `newWorld` has the foreman off. The browser turns it on for every new run and restart; a save from before the
foreman resumes with it off, and the player can turn it on from the work grid. The foreman's own commands aren't counted in `COMMANDS`, aren't passed to the play-log tap and aren't logged, so play
logs and commands-per-day stay a measure of the player.

The plan is the bot's code, run with the bot's shipped settings (`foremanPlan` in `src/sim/autoplayer.ts`). The sim
only knows a hook, `FOREMAN.plan`, so `world.ts` doesn't import the bot. If the foreman is on and the plan isn't loaded,
`tick` throws rather than silently doing nothing.

## The player stays in charge

Anything the player sets by hand is theirs until they hand it back:

| Player action | Marks | Foreman then leaves alone |
| --- | --- | --- |
| Assign a settler, change their trade or any work-grid number | `Colonist.handSet` | that settler's work |
| Change a workshop's staffing priority | `Building.handPrio` | that priority |
| Change a recipe, its order or a limit | `Building.handRecipes` | that building's recipes |

The guard sits in `apply`. While the foreman runs, a command touching something hand-set is refused with "Set by hand.",
so the plan can't get round it.

`handBack` (one settler, one building, or everything) clears the marks and makes the foreman look again within the
hour. "Reset work" also clears every settler's mark.

In the UI:

- **Work grid:** a line saying what the foreman does, then "✋ Set by you: … · Hand all back · Turn the foreman off".
  Hand-set settlers show ✋ before their name.
- **Settler detail:** under the grid, either "the foreman sets this; tap a number to set it yourself" or "✋ set by
  you · Hand back to the foreman".
- **Building detail:** the same note under "Staff first" and under "Recipes".
- **Tour:** the work step explains the foreman.

The bot itself (`autoBuild`) doesn't re-staff when the foreman is on, so the expert persona plays with it as a player
would.

## Measured effect

All runs are 30 seeds to day 60. The personas are guesses until play logs calibrate them (see the plan's caveats).

Before and after, using the shipped scope (staffing and recipes):

| Persona | Without the foreman: win | With it: win | Lost | Stalled | Charter 1 day | Charter 2 day | Win day | Commands a day |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| expert | 77% | 87% | 0% | 13% | 11.0 | 30.4 | 52.4 | 106 → 57 |
| hands-off (knows content, never staffs) | 0% | 80% | 10% | 10% | 8.4 | 30.3 | 51.7 | 4 |
| engaged | 0% | 53% | 3% | 43% | 9.9 | 35.5 | 51.8 | 6 → 3 |
| casual | 3% | 47% | 7% | 47% | 11.5 | 39.4 | 54.4 | 5 → 3 |
| novice | 0% | 23% | 3% | 73% | 13.9 | 39.8 | 57.8 | 2 → 3 |
| idle | 0% | 0% | 3% | 97% | – | – | – | 2 |

The foreman closes most of the gap between people who know the game and the bot. Commands a day for non-expert play
fall to about 3, against the expert bot's 106 without the foreman. Charter and win days are medians among the runs
that got there.

What's left is knowledge and choices: the spread from hands-off (80%) through engaged (53%) to novice (23%) comes from
the plan knowledge and the share of random picks.

### Which jobs it should take (ablation)

| Foreman scope | hands-off win | casual win |
| --- | ---: | ---: |
| staffing only | 0% | 3% |
| staffing + food rules | 3% | 0% |
| staffing + recipes (**shipped**) | 80% | 47% |
| staffing + recipes + food rules | 83% | 53% |
| staffing + recipes + food rules + storage | 73% | 37% |

Staffing alone does nothing. Settlers go to the charter's workshops, but the workshops keep making the wrong things.
Recipes are what turns labour into charter progress.

Food rules and storage stay off by default:

- Food rules add 3–6 points, within the noise of 30 seeds (about ±9 points).
- Storage costs about 7–10 points. The bot's depot layout seems to suit its own hourly building, not a player's.
- Neither has a hand-set guard yet. Turned on, they'd overwrite what the player set on the stores screen.
- Deciding what the colony may eat is one of the few choices a player can see the stakes of. It's worth keeping as a
  decision.

Each stays a switch in `FOREMAN_SCOPE`. To measure one:

```sh
KNOBS='{"scope":{"food":true}}' npx tsx tools/personas.ts 30 60 hands-off-foreman,casual-foreman
```

## Tests

`tools/foreman-check.ts` (part of `npm test`) checks:

- the foreman is off in a bare world, and off means nobody is staffed;
- on, it staffs, and its commands aren't counted;
- a hand-set settler, hand-set recipes and a hand-set priority are marked, and are unchanged 72 hours later;
- `handBack` clears the marks and the foreman takes the settler back;
- switched off, nobody's work changes;
- picking a charter makes it look within the hour;
- it refuses to run without a plan.

`tools/playlog-replay-check.ts` replays a foreman persona's log exactly.

## Open questions

- **Is "one trade each" right for players?** It's the bot's style. A softer foreman (priorities rather than single
  trades) would leave the grid looking more like a player's. The soft-grid personas lost every run, though, so it
  would need its own measurement.
- **Should it announce itself?** It acts silently today. A small log line when it moves several people might help
  players learn what the charter needs.
- **Hand-set and the play log.** A log records the command, not the mark, but replaying the commands sets the same
  marks, so this works today. Keep an eye on it if marks ever get set by anything else.
