# Mumblewood: the core game

A draft to react to, not a decision. It steps back from tuning: it pins down one settlement on one map at one
difficulty, says what the game is, lists every decision the player makes, and proposes what to simplify. Nothing in it
has been built. The numbers come from bot runs (`docs/pacing-difficulty-plan.md`). The player types in those runs are
assumptions, since there are no playtests.

## Update: the core game is built (branch `claude/core-game`)

Everything in §4 is built behind one switch block, `START.core` in `src/sim/scenario.ts`, so each part can be turned back
on to compare. §7 has what it measured. In one line: runs are shorter and calmer, with 24 cards instead of 33, and every
player type wins more. But careful play now barely beats careless play, and settlers are hardly ever lost. The next
step is to put pressure back on purpose, one decision at a time.

## 0. Scope: what is out until the core is fun

- **One settlement.** No region map, no veterans, no unlocks, no rival colonies.
- **One map.** The same hand-picked map every run. The tests found the map barely changes outcomes: results on the
  same map correlate at 0.03–0.07 across player types. Today the map and the dice share one random stream
  (`rngState` in `src/sim/world.ts`), so a fixed map means splitting them into two seeds first.
- **One difficulty and one ruleset.** No "harder setting". Every rule question gets one answer.
- **The bot is a measuring tool.** It's used to judge decisions one at a time, not to hit win-rate targets. Win
  rate is only a sanity check, on 360 runs.

## 1. Baseline: what to keep from the last week of changes

The expert seemed to win 77–87% before the pacing work and 69% after it. That earlier figure came from 30 maps that
turned out to be easy. On the same 360 maps, to day 60:

| Player type | Before the clock (foreman commit) | With the clock (pacing branch) |
| --- | ---: | ---: |
| expert (foreman) | 69% | 73% |
| engaged | 55% | 65% |
| casual | 44% | 53% |
| novice | 31% | 50% |

Every type wins as often or more often with the pacing branch's changes, and sooner: winning runs end around day 32
instead of day 50. Nothing was blocking the bots. (A third run, the clock switched off, was stopped by its time limit
and isn't in this table.)

What the pacing branch added, and the verdict:

| Change | What it does | Proposed verdict |
| --- | --- | --- |
| Foreman | The game staffs jobs and sets recipes for the current charter | Keep: biggest single gain for human-like players (§2 of the plan) |
| Patience clock | A loss meter that drains with time and refills on charters | Keep, as the one loss meter (§4.1) |
| Abandoning a charter | Swap a stuck charter for another, at a patience cost | Question: a rare, hard-to-judge choice |
| Shorter charter goals, recruits every 2 days | Shorter run | Keep: the baseline shows no cost |
| Flu card | A choice before each outbreak | Keep: turned the biggest luck swing into a decision |
| Patience ledger | The end screen says why a run was lost | Keep: no effect on play, only clarity |
| Variety charters fixed | Helpers point at the next building in the chain | Keep, or cut those charters (§4.6) |

## 2. The game on one page

**Pitch.** A comedic fantasy-frontier colony sim. The Crown sends a few settlers into the woods with a charter. You
draft buildings and settlers, keep everyone fed and in good spirits, and complete three charters before the Crown
loses patience.

**One run.** About 30 game days, 3 settlers growing to about 6. Today a win takes 15 real minutes at the fastest speed
and 40+ at normal speed. The target is 20–25 minutes at the speed people actually choose.

**The loop.**

1. **The Crown offers charters.** You pick one: a goal like "serve 12 hot meals" or "build a roof for everyone".
2. **You draft blueprints toward it.** Each blueprint card adds a building to what you can build. The card shows which
   charter it helps.
3. **You place buildings,** and settlers build them.
4. **The foreman staffs them** and sets what each workshop makes for the charter. You can override it.
5. **You keep people going.** Food, warmth, rest, mood. Settlers who are miserable stop working well, leave, or die.
6. **The charter completes:** a reward, patience restored, and the next offer. Two charters, then a finale: the
   Crown's Hall or the Long Table.

**The pressure.** Time (the patience clock), people (mood and strain), and survival (food, winter, illness). A run is
lost when patience runs out or the colony collapses (6 settlers lost). Today 84–96% of losses, by player type, are
to patience; deaths are rare.

**Proposed pillars**, to test every decision against:

1. **Drafting toward a goal is the skill.** Picking the next building with a plan beats picking blindly. Measured: random
   blueprint picks are the costliest way to play.
2. **Settlers are people, and they can be lost.** The colony is small enough that each one matters.
3. **Every loss can be explained,** in one line, from things the player could see.
4. **Few decisions, each with a reason.** A card the player answers the same way every time shouldn't exist.

**Minute to minute (proposed).** One real decision every minute or two: a charter, a blueprint, where to build, a
card with real stakes. Between decisions you watch the plan work and spot trouble early: who's unhappy, what's
running short, how far the charter is.

## 3. The decisions

Every decision the player makes, with what we know about it. "Matters" is from the expert playing with that one kind
of choice made at random (plan §3 and §8, 20–30 maps, so only rough). Cards per run were about 68 before this branch
and about 33 now.

| Decision | How often | What the player sees | Matters? | What's best | Proposal |
| --- | --- | --- | --- | --- | --- |
| **Charter** | 3 a run | Card with the goal, a route (buildings and drafts still needed) and the reward | Yes: random picks 77% → 63% (no clock), 50% → 25% (clock) | Usually what's closest to done, except trap charters | Core. Audit every charter for traps (§4.6) |
| **Finale** (Hall or Long Table) | 1 | The same charter card | Unmeasured on its own | Unknown | Pick one finale (§4.2) |
| **Blueprint** | about 7 | Card per building, marked with the charter it helps and the finale route | Most: random picks 77% → 27% | The next missing link of the charter's route | Core |
| **Where and what to build** | continuous | Build tab, costs, the map | Not measured as a choice | Build order matters; placement probably little | Measure placement; if it doesn't matter, simplify it |
| **Cornerstone** (perk) | about 6 | Card of 3 boons | Some: 77% → 53% | Unknown per option | Fewer, bigger, or merged with research (§4.4) |
| **Research** | about 8 | Research tab of 19 options | Little: 77% → 67% | Unknown | Merge or cut (§4.4) |
| **Recruit** | about 5 | Card of candidate settlers with traits | Little: 77% → 63%, within noise | Close to any | Make arrivals automatic, or one clear trade-off (§4.5) |
| **Event** | was 12, now fewer | Story card with 2–3 answers | No: 77% → 77% | One answer nearly always | Keep only events with real stakes, like the flu card (§4.3) |
| **Flu** | 0–2 | Card: send the sick away with food, or take them in for gold | Yes: deaths halved, expert +8 points | Depends on food stock | Keep, as the model for events |
| **Caravan trade** | about 8 | Trade card | Unmeasured | Unknown | Measure; cut if it doesn't matter |
| **Food rules** | rare | Food tab | Small, within noise | The default is close | Leave to the default |
| **Work grid override** | rare | Settlers tab | The foreman about matches the expert's own staffing | The foreman | Keep as an override only |
| **Abandon a charter** | rare | Charter panel | Unmeasured | Rarely right | Question: cut if nobody needs it |

## 4. What to simplify (ranked)

Each item is one change, measured on its own before the next.

1. **One loss meter.** Strain (a mood drain that grows through the run) and patience (a time clock) both make a run
   harder over time. 84–96% of losses are to patience. Fold strain into patience, or drop it, so the player watches one
   thing.
2. **One finale.** The Hall needs fine materials, a good meal and a quality drink each, and mood 45+ to work on it.
   The Long Table needs a good meal and a quality drink for everyone, and everyone at the feast. They test the same
   chain twice. Most of the expert's unfinished runs end in the Hall; the Long Table is where casual and novice runs
   stall.
3. **A fixed map.** Split the map seed from the dice, then pick one map. Which sites are on it decides which drinks
   exist (grove: cider, soil: ale, meadow: mead), so the map choice is a design decision.
4. **Merge research and cornerstones** into one "improvements" choice, offered at fixed moments. Two systems that
   each give small, hard-to-judge bonuses.
5. **Recruits arrive on their own,** or the card offers one clear trade-off (a strong worker who eats double, say).
6. **Fewer charters.** 14 now (4 first, 8 second, 2 finales). Keep the ones that make drafting interesting and
   aren't traps. With one map and one finale, 8–10 is probably enough.
7. **Fewer buildings.** 46 now. A core set that serves the kept charters, with the rest back as later unlocks.
8. **Cut events to a handful,** each built like the flu card: a warning, a real cost either way.

## 5. How we work from here

1. Agree this page: scope, pillars, the decision list.
2. Settle the baseline (§1) and revert anything that didn't earn its place.
3. One simplification at a time from §4. Each is judged by the decision it affects: does the choice still matter,
   can the player see the best answer, do careful players do better? Win rate is checked on 360 runs.
4. Only then tune pacing and the clock to the target run length.

## 6. Questions for you (the branch uses the defaults in §7 until you say otherwise)

- Are the four pillars right? Is anything missing about what makes it fun?
- Hall or Long Table, if only one finale?
- Strain: fold into patience, or drop?
- Research and cornerstones: merge them, or keep one?
- Which drinks (and so which sites) should the one map have?

## 7. What the core-game branch does, and what it measured

### Built

| Part | How | Default chosen (open questions in §6) |
| --- | --- | --- |
| One map | The map has its own seed; a run's seed rolls only the dice (settlers, events, offers) | Map 325679: an apple grove and a clay bank. That site pair had the best win rates for every type |
| One loss meter | Strain doesn't rise; the strain meter, comforts and strain cornerstones are hidden | Strain off |
| One finale | The Long Table is never offered; the Hall can't be abandoned for nothing | The Crown's Hall: won 71–80% when picked against 50–67%, about 3 days quicker |
| No research | Its six basic buildings are known from day 1; no desk, no research tab | Research off; cornerstones stay |
| Newcomers arrive on their own | No recruit card and no arrival card; a log line names them | One newcomer per recruit slot |
| Fewer charters | Left out: A varied table (finished 53% on this map), A good table (overlaps Daily bread and Something hot), Raise the roof (slowest) | 4 first charters, 4 second, 1 finale |
| Fewer buildings | Left out: the clothing chain (never drafted in 120 runs), supper house, mushroom cellar, stage, bathhouse (drafted in under 10 of 120), bench and statue (never built) | 29 buildings on this map, from 46 |
| Fewer events | Left out: ten whose answer barely matters | Kept: the flu, the tax collector, the toll gang, the inspector, blight, the deserter, the wedding |

Wants that only a left-out building could meet (bather, music lover) are no longer rolled. Without the supper house, every quality meal now
goes through the pie oven: one route, not two. Nothing in the core game asks for a quality meal (the Hall asks for good
meals), so this costs nothing yet. It would matter if a charter came to need one. Suites that test a
switched-off system, or the whole content library across maps, switch it back on for themselves;
`tools/core-check.ts` checks the core game. All 50 simulation suites, the type check and the five browser checks pass.

### Measured (360 runs per type, to day 45)

| Player type | Pacing branch | Core, first pass | Core game |
| --- | ---: | ---: | ---: |
| expert (foreman) | 69% | 84% | 80% |
| engaged | 59% | 80% | 80% |
| casual | 44% | 69% | 79% |
| novice | 43% | 60% | 72% |
| win day (median) | about 32 | about 30 | about 30 |
| cards a run | 33 | 24 | 24 |
| settlers who leave, a run | 0.4–0.6 | 0.05–0.09 | 0.04–0.06 |
| deaths, a run | 0.1–0.2 | 0.01–0.06 | 0.00–0.05 |

"First pass" is the core game before the charters and buildings were cut. Cutting A varied table is most of the jump
for casual and novice players: picking by the headline, they kept landing on it.

**What made it easier** (paired on the same 360 runs, against the core game):

| Switched back | Expert | Casual |
| --- | ---: | ---: |
| Strain on | −1.7 ± 2.6 | −6.7 ± 2.9 |
| A new map each run | +4.7 ± 2.8 | −7.5 ± 3.1 |

Strain and varied maps both hurt careless play more than careful play: they were part of what separated the two.
The chosen map is a friendly one for casual players.

### What this means

- **Shorter and calmer:** a third fewer cards, nobody waiting on research, and the finale is always the same.
- **The skill curve is nearly flat.** Expert, engaged and casual all win about 80%. Pillar 1 (drafting toward a goal
  is the skill) isn't holding: once the traps are gone, most choices are fine.
- **Pillar 2 is gone.** Settlers almost never leave or die, so "settlers are people who can be lost" doesn't happen.
- **Next, on purpose and one at a time:** bring back pressure that rewards careful play. Candidates, each judged by
  the decision it creates:
  - a tighter clock;
  - mood pressure that grows with the colony, the part of strain that separated skill;
  - events with sharper costs;
  - a second map site that offers a real choice between routes.

