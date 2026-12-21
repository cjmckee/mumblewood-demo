# Mumblewood: the core game

A draft to react to, not a decision. It steps back from tuning: it pins down one settlement on one map at one
difficulty, says what the game is, lists every decision the player makes, and proposes what to simplify. Nothing in it
has been built. The numbers come from bot runs (`docs/pacing-difficulty-plan.md`). The player types in those runs are
assumptions, since there are no playtests.

## 0. Scope: what is out until the core is fun

- **One settlement.** No region map, no veterans, no unlocks, no rival colonies.
- **One map.** The same hand-picked map every run. The tests found the map barely changes outcomes: results on the
  same map correlate at 0.03–0.07 across player types. Today the map and the dice share one random stream
  (`rngState` in `src/sim/world.ts`), so a fixed map means splitting them into two seeds first.
- **One difficulty and one ruleset.** No "harder setting". Every rule question gets one answer.
- **The bot is a measuring tool.** It's used to judge decisions one at a time, not to hit win-rate targets. Win
  rate is only a sanity check, on 360 runs.

## 1. Baseline: what to keep from the last week of changes

*Pending: comparison runs are in progress.* The question: the expert won 77–87% before this branch and 69% now. How
much of that drop is the rules (the patience clock, measuring to day 45 instead of 60, charter changes), and how much
is the earlier figure coming from 30 easy maps? Three runs answer it, each on the same 360 maps:

1. The game as it was when the foreman was added (before the clock), to day 60.
2. The current game, to day 60.
3. The current game with the clock off, to day 60.

What the branch added, and the proposed verdict once the numbers are in:

| Change | What it does | Proposed verdict |
| --- | --- | --- |
| Foreman | The game staffs jobs and sets recipes for the current charter | Keep: biggest single gain for human-like players (§2 of the plan) |
| Patience clock | A loss meter that drains with time and refills on charters | Keep one loss meter; this or strain (§4.1) |
| Abandoning a charter | Swap a stuck charter for another, at a patience cost | Question: a rare, hard-to-judge choice |
| Shorter charter goals, recruits every 2 days | Shorter run | Keep if the baseline shows they don't cost the expert |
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

## 6. Questions for you

- Are the four pillars right? Is anything missing about what makes it fun?
- Hall or Long Table, if only one finale?
- Strain: fold into patience, or drop?
- Research and cornerstones: merge them, or keep one?
- Which drinks (and so which sites) should the one map have?
