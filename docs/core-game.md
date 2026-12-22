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


## 8. Mood pressure, sharper events, and the decision audit (measured)

All on 360 maps per player type, to day 45, paired by map against the core game before these changes (§7: expert 80%,
engaged 80%, casual 79%, novice 72%).

### 8.1 Mood pressure and events

| Arm | Expert | Engaged | Casual | Novice | Left (expert / others) | Deaths |
| --- | ---: | ---: | ---: | ---: | --- | ---: |
| core before (§7) | 80% | 80% | 79% | 72% | 0.05 / 0.05 | ~0 |
| sharper events only | 76% | 74% | 76% | 67% | 0.09 / 0.05 | ~0.02 |
| events + wear 2/6/10 (**branch default**) | 77% | 75% | 72% | 67% | 0.24 / 0.17 | ~0.03 |
| events + wear 3/8/14 | 71% | 74% | 70% | 61% | 0.46 / 0.25 | ~0.01 |
| events + wear 4/11/18 | 66% | 72% | 68% | 59% | 0.64 / 0.37 | ~0.02 |

- Sharper events cost every player type about the same 3–6 points: harder, not more skilful.
- Wear grows a small gradient at the default (expert − novice 10 points, was 8), but stronger wear hurts the **expert most**
  and puts it below the engaged player. Settlers start leaving (0.2–0.6 a run), but almost nobody dies.
- **Why: the comforts that answer wear are out of reach.** Share of settler-hours each comfort is met (expert, wear 4/11/18,
  12 maps): a cosy cottage 14%, a drink this week 18%, a good meal today 3%, fun 63%, fair weather 100% outside winter.
  Casual players are no better. Every comfort building is a blueprint and most need planks (a cottage 10, a tavern 12 plus
  a drink chain; a good meal needs the pie oven). Two what-ifs barely move it:
  - the expert drafting comforts first (`BOT.comfortDraft`): cottage 18%, drink 19%, good meal 3%; departures unchanged;
  - cottage, tavern, brewery and field **owned from day 1**: cottage 24%, drink 11%, good meal 3%; departures unchanged.

  So wear is a flat tax on mood, not a decision. Both bot knobs (`BOT.moodAt`, `BOT.comfortDraft`) are off by default.

### 8.2 What each lever is worth to the expert (one lever made at random or switched off)

| Lever | Expert win | Change |
| --- | ---: | --- |
| as it plays (base) | 77% | |
| blueprint picks at random | 29% | −47.8 ± 3.3 |
| cornerstone picks at random | 71% | −5.6 ± 2.6 |
| event answers at random | 71% | −5.6 ± 2.4 |
| no trading | 75% | −1.4 ± 2.9 (not significant), and 6 fewer cards a run (24 → 18) |
| no food rules or storage micro | 81% | +4.2 ± 2.5 (not significant: the expert's 40 commands a day add nothing) |
| charter picks at random | 84% | **+7.5 ± 2.7: the expert's charter rule is worse than chance** |

### 8.3 Decision audit (`tools/decision-audit.ts`, 48 maps, 927 cards, every option played to the end twice)

Per card kind: the gap between the best and worst option, and how much each picker gives up against the best (score
points: one charter is 1, a win 3). Ranges are the three 16-map halves.

| Card | Cards | Best − worst | Expert gives up | Random gives up | Dice noise on one option |
| --- | ---: | ---: | ---: | ---: | ---: |
| charter | 95 | 0.6–0.8 | 0.14–0.38 | 0.23–0.35 | 0.34–0.40 |
| blueprint | 390 | 0.5–0.7 | 0.09–0.23 | 0.21–0.29 | 0.28–0.36 |
| cornerstone | 225 | 0.3–0.5 | 0.12–0.14 | 0.13–0.22 | 0.17–0.33 |
| event | 217 | 0.2–0.3 | 0.02–0.12 | 0.09–0.14 | 0.11–0.22 |

- One card rarely decides a run: on only 1–12% of cards does the best option beat the worst by more than the dice noise.
  Skill shows up over many cards (random blueprints cost 48 points of win rate), not in any single one.
- **Charters (pooled lead over the card's average):** Daily bread +0.23, picked by the expert only about 30% of the time;
  First planks +0.08, picked 100%; Woodsmoke +0.06, never picked; **A tasting −0.33**, which the expert avoids but players
  who pick by how close a charter already is take 18–50% of the time. Settled in −0.05, taken by those players up to 67%.
- **Blueprints:** the **apothecary (−0.26) and still house (−0.16) lose every time**, and the still house is still picked
  17–46% of the time. Kiln and herb garden are also below average. Sawmill, tavern, carpenter, bakery and orchard are the
  good picks; the carpenter is picked only about 30% of the time.
- **Cornerstones:** Saint's day is the best (+0.24, always picked). Lumber guild (−0.17) and mason's lodge (−0.08) are
  overpicked (50–77%); baker's row (+0.08) is almost never picked.
- **Events:** the wedding, inspector and blight cards change nothing (best − worst under 0.1, both answers tie). Fever and
  deserter are the only events with real stakes, and the right answer to each flips from map to map.

### 8.4 Two follow-ups

- **A leaner card set** (no caravan, and no wedding, inspector or blight cards): 24 cards a run become 17. Wins: expert
  77 → 82% (+5.3 ± 3.0), engaged 75 → 80% (+4.4 ± 3.0), casual 72 → 73%, novice 67 → 66%. Nothing measurable is lost.
  Cutting the still house and apothecary as well makes the game unwinnable (0 wins in 1,440 runs): the Hall's last stage
  needs a quality drink, and those two are the only makers of one. They are the worst blueprints to take early and
  essential late, and the card says neither.
- **The expert's charter rule:** picking by how close each charter already is (the casual player's rule) beats it by
  +4.7 ± 2.5, and picking at random by +7.5 ± 2.7. The "plan the whole run" part of the rule changes nothing (identical
  results with it off). The expert is not a ceiling on charter picks.

## 9. Proposals (where we are weak, and what to explore next)

1. **Cut the cards that decide nothing.** *(Applied: d27593b.)* The caravan (a quarter of all cards, worth −1.4 ± 2.9 when switched off) and
   the wedding, inspector and blight cards. Measured: 30% fewer cards, no loss in wins (§8.4). Trading can come back later
   as something that isn't a card.
2. **Make comforts reachable, so the frontier's wear becomes a decision.** *(Applied: §10.)* Today wear is a flat tax: comforts are met
   3–24% of the time even with the buildings owned from day 1, and stronger wear hurts the expert most. Give each comfort a
   cheap, early answer (a cottage without planks, a drink without a tavern chain, a good meal from an upgraded stew
   kitchen), then retune wear. Target: expert above engaged above casual above novice, and 0.3–0.6 settlers lost a run.
3. **Fix the charter choice: the card and the bot.** *(Applied: §11.)* Daily bread is the best charter (+0.23) and is picked about 30% of
   the time; A tasting is a trap (−0.33) taken by up to half the players who pick by progress. Redesign or cut A tasting,
   show on the card what predicts finishing, and replace the expert's charter rule with one measured by the audit, so the
   bot is a ceiling again.
4. **Give the finale's quality drink a shorter, signposted route.** Blueprints decide runs (random picks cost 48 points),
   and the costliest blueprint mistake is taking the still house or apothecary early, though one of them is required at
   the end. Either a shorter route to a quality drink (honey mead at the brewery, say), or the card saying "the Hall
   needs this; take it after charter 2".
5. **Fewer, bigger choices.** On only 1–12% of cards does the best option beat the worst by more than the dice. Fewer
   blueprint and cornerstone cards, each with larger stakes, would make each decision felt and shorten the run further.

## 10. Comforts near at hand (proposal 2, measured)

**What changed** (`START.core.comforts`, `START.breaks`, `BOT.comfortBuild`):
- The cottage, orchard and cider press are known from the start (no blueprint needed).
- A cottage costs 14 wood, no planks.
- A settler can have their evening drink by the fire; a tavern still gives more fun.
- A good meal counts as a comfort for 3 days instead of 1.
- The frontier's wear is stronger: 6/14/22 a day by standing (was 2/6/10).
- A settler leaves after a day under mood 20 (was 12). The advisor's "may leave" warning follows the line.
- The bot builds comforts when the wear is on and its basics are up: cottages for half the colony, then an orchard,
  cider press or brewery while fewer than 60% have had a drink this week.

**Arms** (360 maps, day 45, lean card set; wins, and settlers who left a run):

| Arm | Expert | Engaged | Casual | Novice | Left (exp / eng / cas / nov) |
|---|---:|---:|---:|---:|---|
| Lean default (wear 2/6/10, comforts as before) | 80% | 79% | 74% | 67% | 0.26 / 0.11 / 0.08 / 0.09 |
| Wear 4/11/18, comforts as before | 74% | 74% | 73% | 58% | 0.54 / 0.32 / 0.33 / 0.27 |
| Near comforts, wear 2/6/10 | 83% | 85% | 83% | 72% | 0.04 / 0.07 / 0.04 / 0.04 |
| Near comforts, wear 4/11/18 | 86% | 84% | 79% | 72% | 0.13 / 0.09 / 0.09 / 0.09 |
| Near comforts, wear 4/11/18, bot not building comforts | 85% | 82% | 77% | 72% | 0.12 / 0.09 / 0.10 / 0.09 |
| Near comforts, wear 6/14/22 | 83% | 85% | 73% | 70% | 0.17 / 0.14 / 0.13 / 0.13 |
| Near comforts, wear 6/14/22, leave under 20 (120 maps) | 84% | 85% | 71% | 67% | 0.50 / 0.39 / 0.19 / 0.32 |
| Near comforts, wear 6/14/22, leave under 25 (120 maps) | 83% | 80% | 73% | 67% | 1.01 / 0.65 / 0.38 / 0.56 |

**What it shows**
- Stronger wear with comforts out of reach is a flat tax: everyone loses wins, the novice most (−9), and the expert
  loses the most settlers.
- Near comforts turn the wear into something players answer. Wins rise for those who build them, and a gap opens:
  expert and engaged about 84%, casual about 73%, novice about 69% (it was 80 / 79 / 74 / 67).
- With near comforts, departures fall to near zero unless the leaving line rises. At 20, 0.2–0.5 settlers leave a run,
  in the target range; at 25, the expert loses one a run.
- The bot's own comfort building is worth little (+1–2, within noise): knowing the buildings is what matters, and the
  existing staffing already uses them.
- The expert loses more settlers than the casual player at the same wear. Its food rules keep good meals back for
  charters and the finale, so its settlers miss the meal comfort. Switching its food rules off (120 maps, leave under 25)
  cut departures from 1.01 to 0.63 and won 86% against 83%. That's a real trade-off a player faces too (spend the pies on
  the charter or on the settlers), so the bot is left as it is.
- Deaths stay near zero (0.00–0.05): illness and events still don't kill. Losing settlers comes from leaving.

**Shipped:** near comforts, wear 6/14/22, leave under 20, the bot building comforts. Confirmed on 360 maps (ac8bba4):

| | Expert | Engaged | Casual | Novice |
|---|---:|---:|---:|---:|
| Wins | 84% | 83% | 72% | 69% |
| Against the lean default, paired | +3.6 ± 2.8 | +4.4 ± 2.9 | −1.4 ± 3.2 | +1.9 ± 3.5 |
| Settlers who left a run | 0.47 | 0.43 | 0.27 | 0.36 |
| Deaths a run | 0.01 | 0.00 | 0.01 | 0.01 |

The skill gap, paired on the same maps (lean default → now): expert over casual 6.4 ± 3.2 → 11.4 ± 2.9; engaged over
casual 5.3 → 11.1; casual over novice 6.4 → 3.1 (both within noise). Engaging with the comforts is now worth about
11 points, and every player loses a settler every two to four runs.

**Decision audit on the new defaults** (48 maps, 878 cards, each option played to the end twice; lead = win-rate lead over
the card's average option):
- Charters: Daily bread is still the best (+0.16) and the expert takes it 20% of the time. The expert's rule takes
  First planks and A taproom whenever offered (100%); the taproom is now below average (−0.06), since a drink no longer
  needs a tavern. A tasting is less of a trap (−0.10, was −0.33). On tier-2 charter cards, picking by the headline
  beats the expert's rule (88% against 71% of cards picked within noise of the best).
- Blueprints: the apothecary is still the costliest pick (−0.20). The still house moved from −0.16 to +0.08: with
  drinks easier, it's the quality drink the Hall needs.
- Cornerstones and events still decide little (best beats worst by more than the dice on 4–9% of cards).

**Still open**
- Casual and novice are hard to tell apart (3 ± 3). The comforts reward players who look often; what separates a novice
  from a casual player is still mostly the charter and blueprint cards (§8.2), which proposals 3–5 address.
- Nobody dies. Losing settlers is all leaving; illness and the disaster errands could carry a death risk if wanted.
- A run is no shorter: winners finish on day 29–32, about 40 minutes at 1x.

## 11. The charter choice (proposal 3, measured)

**What changed**
- **A fine cellar** (6 quality drinks made, mood 48+) replaces The cellar and Something for everyone in the core pool.
  Near comforts made The cellar nearly free (a drink by the fire, the cider press known), and Something for everyone was
  the trap (−0.33). Now each second charter sets up a stage of the Hall: Daily bread and Something hot its good meals,
  A fine cellar its quality drinks. A card shows all three; which one suits depends on the map (grain, fish, apples).
- **The staffing bug it exposed:** with 5 settlers the staffing hands out 4 jobs, food and wood first, then the charter's
  chain gatherers-first. The orchard and herb garden took the last hands while 49 herbs piled up and the cider press and
  still house stood empty. A gatherer whose goods the chain's workshops take are well stocked now waits its turn
  (`BOT.stockedGatherers`). The expert finished A fine cellar 85% of the time, up from 73% (120 maps).
- **The expert's charter rule.** It picked the charter with the least left to do. The decision audit (charters only,
  96 maps, 192 cards, every option played to the end twice) showed that rule picking worse than headline picks.
  Weighting the blueprints left to win changed no pick (the win plan counts the same for every second charter). The
  expert now adds a track record per charter, its mean lead in the audit (`BOT.charterPrior`, weight 10; regenerate with
  `tools/decision-audit.ts priors <samples>`), the way an experienced player remembers how each charter tends to go.
- **The card** says which stage of the Hall a charter sets up ("Sets up the Hall: a good meal for each settler").

**Charter audit** (lead over the card's average, in charters finished; a win counts 3):

| Charter | Tier | Lead | Best on its card | Expert picked (old rule) |
|---|---:|---:|---:|---:|
| Daily bread | 2 | +0.19 | 89% | 29% |
| Woodsmoke | 1 | +0.18 | 75% | 0% |
| First planks | 1 | +0.13 | 77% | 99% |
| Something hot | 2 | +0.12 | 84% | 20% |
| Settled in | 1 | +0.07 | 70% | 18% |
| A fine cellar | 2 | −0.30 | 56% | 51% |
| Fed and rested | 1 | −0.38 | 47% | 19% |

**The rule, expert only, 360 maps** (paired on the same maps):

| Charter rule | Wins | On the 264 maps the audit didn't see |
|---|---:|---|
| Least left to do (old) | 81% | — |
| Least left to do, blueprints to win ×3 | 81% | identical picks |
| By the headline (progress already made) | 79% | −2.3 ± 3.0 against the old rule |
| At random | 84% | +4.2 ± 3.0 |
| **Track record (shipped)** | **91%** | **+9.5 ± 2.5 over the old rule, +5.3 ± 2.7 over random** |

**All four players, 360 maps, shipped defaults** (paired against §10's defaults on the same maps):

| | Expert | Engaged | Casual | Novice |
|---|---:|---:|---:|---:|
| Wins | 91% | 86% | 68% | 61% |
| Against §10 | +7.8 ± 2.4 | +2.5 ± 2.6 | −3.9 ± 3.4 | −8.3 ± 3.4 |
| Settlers who left a run | 0.53 | 0.36 | 0.17 | 0.19 |

The skill gap widened: expert over casual 23.1 ± 2.8 (was 11.4), engaged over casual 17.5 ± 3.0, casual over novice
7.5 ± 3.3 (was 3.1, within noise). Players who pick charters by the headline or at random now meet a trap on every
second-charter card.

**What it shows**
- The expert is the best charter picker again: it beats random picks out of sample.
- The best rule is close to a fixed order of preference, so the charter choice today is about learning which ones
  to avoid, not reading the run. A fine cellar and Fed and rested are rarely the best option on their cards. They
  need tuning up until each is the best choice in some kind of run (a grove map, a colony short of beds) before the
  choice turns on the run instead of on memory.
- The staffing fix applies to every charter (Something hot's herb garden too).
