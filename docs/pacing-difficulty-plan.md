# Pacing, difficulty, complexity and the bot: audit and plan

December 2026. Measured on `main` at 3b65e16 with the new persona harness (`tools/personas.ts`). 30 seeds per persona
unless noted, runs stopped at day 60. With 30 runs, a win rate of 77% is good to about ±8 points.

## The short version

- **The bot isn't a model of a player, it's a ceiling.** It looks at the colony every game hour, rewrites everyone's
  job every 3 hours (about 106 commands a game day) and plans routes from internal numbers no screen shows. It wins
  77% of runs and never loses.
- **The game is only winnable with that micromanagement.** The same bot brain re-staffing once a day wins 0% of runs.
  Never staffing loses 43% of runs. Every human-like persona wins 0–3% in 60 days. What makes the game hard is mostly a
  labour-management tax, not the decisions.
- **Letting the game do the staffing is the biggest single lever.** The game now has a foreman (on by default) that
  staffs for the charter and sets what workshops make. With it, casual play goes from 3% to 47% wins, engaged from 0%
  to 53% and novice from 0% to 23%, at about 3 commands a game day. See [the foreman](foreman.md).
- **Some decisions matter a lot; others don't matter at all.** Random blueprint drafts cut the expert from 77% to 27%;
  random cornerstones to 53%. Random event answers change nothing. About 45% of the ~68 cards a run shows are errands
  and events.
- **Runs can't fail, they stall.** The only loss is 6 settlers gone. Stalled runs sit at 0% charter progress for weeks
  (23% of expert runs, 57–100% of human-like ones). With no clock, losing isn't an outcome. You just run out of patience.
- **The finale is nearly half the run.** An expert win is about 47 game days, which is 66 minutes at 1x or 25 at the
  fastest speed. Faster recruits and smaller charter goals bring charters 1–2 in a lot. Only a lighter finale moves the
  win (expert: day 47 → 32).

## 1. What the bot is today

`src/sim/autoplayer.ts` is about 1,950 lines with about 80 switches. Each game hour it places a building, sets
recipes, food rules and storage filters, and lays paths. Every 3 hours it re-plans labour with `staffPlan` and locks
each settler to one trade. It picks charters by `charterEffort` (buildings, drafts and hours still needed) and drafts by
`winPlan` and `finaleRoutes`, which cost each finale route in worker-hours. It decides instantly and never forgets
anything.

Nothing about this is wrong for a balance harness, but it answers "can a perfect manager win?" and not "where do
players get stuck?". Every balance pass so far has tuned the game against this ceiling.

## 2. The audit: personas

A persona is the same bot brain, limited the way a person is:

- **Cadence:** how often it looks in to build.
- **Staffing:** how often it re-plans jobs. "Soft" sets a work grid the way a person would: the planned trade first,
  building next, everything else still allowed.
- **Micro:** whether it touches recipes, food rules and storage.
- **Plan:** whether it has the bot's route and effort knowledge.
- **Off-pick:** the share of decision cards it answers at random instead of picking the best option.

Cards are always answered, because the game stops for them.

| Persona | How it plays | Win | Lost | Stalled | Charter 1 | Charter 2 | Win day | Commands/day |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| expert | the shipped bot | 77% | 0% | 23% | 11.2 | 27.3 | 47.3 | 106 |
| expert-4h | same, looks every 4 h | 73% | 3% | 23% | 10.1 | 30.8 | 51.5 | 42 |
| staff-daily | knows content, staffs once a day | 0% | 0% | 100% | 13.2 | 44.8 | – | 5 |
| soft-daily | soft work grid once a day | 0% | 3% | 97% | 15.7 | 43.8 | – | 20 |
| staff-on-change | staffs when a building opens or the charter changes | 0% | 13% | 87% | 12.1 | 40.3 | – | 5 |
| soft-on-change | soft grid on change | 0% | 0% | 100% | 12.4 | 38.8 | – | 12 |
| hands-off | knows content, never staffs | 0% | 43% | 57% | 16.6 | – | – | 3 |
| engaged | every 4 h, staffs daily, no plan, 20% off-pick | 0% | 3% | 97% | 10.9 | 43.8 | – | 6 |
| casual | every 8 h, staffs every 2 days, no plan, 35% off-pick | 3% | 3% | 93% | 11.6 | 53.8 | 59.8 | 5 |
| novice | every 12 h, never staffs, no plan, 50% off-pick | 0% | 30% | 70% | 23.9 | – | – | 2 |
| idle | answers cards, never builds | 0% | 0% | 100% | 57.3 | – | – | 2 |
| expert + foreman | the shipped bot, but the game's foreman staffs | 87% | 0% | 13% | 11.0 | 30.4 | 52.4 | 57 |
| hands-off + foreman | knows content, leaves work to the foreman | 80% | 10% | 10% | 8.4 | 30.3 | 51.7 | 4 |
| engaged + foreman | engaged; the foreman staffs and sets recipes | 53% | 3% | 43% | 9.9 | 35.5 | 51.8 | 3 |
| casual + foreman | casual; the foreman staffs and sets recipes | 47% | 7% | 47% | 11.5 | 39.4 | 54.4 | 3 |
| novice + foreman | novice; the foreman staffs and sets recipes | 23% | 3% | 73% | 13.9 | 39.8 | 57.8 | 3 |
| idle + foreman | idle, foreman on | 0% | 3% | 97% | – | – | – | 2 |

Charter days are medians among the runs that got there.

What it shows:

1. **Cadence barely matters; staffing decides everything.** Looking every 4 hours costs the expert 4 points. Staffing
   once a day costs it all of them. The default work grid doesn't aim labour at the charter. In a traced hands-off run
   the kitchen stood empty while raw food piled up to 189 and the "20 cooked meals" charter sat still. In another,
   woodcutters piled up 435 wood while the "Hale and hearty" charter stayed at 0% from day 16 to day 60.
2. **Everyone finishes charter 1 at about the same time (days 11–16).** The early game is robust and readable. Charter 2
   takes about 40 days for human-like play against 27 for the expert, and nobody but the expert finishes the finale.
3. **Building without managing kills people.** Hands-off and novice lose 30–43% of runs (1–2 deaths a run). Idle,
   which never builds and so never grows, never loses. Growth is where the danger is, which is a good instinct to
   build on.
4. **The foreman closes most of the gap.** It needs to set recipes as well as staff: staffing alone wins nothing
   (see [the foreman](foreman.md)). What's left is drafting knowledge and choice quality (next section). With the
   foreman, charter 2 (days 30–40) becomes the place where runs stall.

## 3. Which decisions matter

The expert with one kind of card answered at random:

| Randomised | Win | Lost | Win day |
| --- | ---: | ---: | ---: |
| nothing (expert) | 77% | 0% | 47.3 |
| blueprint drafts | 27% | 0% | 54.3 |
| cornerstones | 53% | 7% | 52.8 |
| charters | 63% | 0% | 50.3 |
| recruits | 63% | 7% | 49.4 |
| research | 67% | 7% | 47.7 |
| events | 77% | 7% | 48.4 |

Drafting is the game's core skill, and the knowledge behind it (which building leads to which finale route) is exactly
what a new player lacks. Events are noise: about 12 cards a run that pause the game without changing the result.

Cards per expert run, about 68 (1.4 a game day): errands 18, events 12, research 8, caravan 8, blueprints 7,
cornerstones 6, recruits 5, charters 3. At 10 seconds a card that's about 11 minutes of a run, and the two
lowest-value kinds are almost half of it.

## 4. Where the time goes

Expert winners take a median of 8.7 days to charter 1, then 15.0 days to charter 2, then 19.3 days to the finale.
Real time is about 66 seconds a game day at 1x, 33 at 2x and 16 at the fastest speed, plus cards.

Three structural floors:

- **Recruits.** Day 3, then one every 4 days, capped at 4, 6 and 8 by tier. The finale's 8 settlers can't exist before
  about day 19.
- **Charter goals are counts.** 20 meals eaten, 24 drinks drunk and so on, at the rate a small colony eats and drinks.
- **The finale builds two deep chains at once.** It needs 30 materials, a quality meal per settler and a quality drink
  per settler, worked only by settlers at mood 55+.

Pacing what-ifs (20 seeds; win % moves about ±11 points by chance at this size):

| Change | Expert c1 / c2 / win | Expert win % | Engaged + foreman c1 / c2 / win, win % | Casual + foreman c1 / c2 / win, win % |
| --- | --- | ---: | --- | --- |
| none | 11.2 / 27.3 / 47.3 | 77% | 9.4 / 35.5 / 51.7, 50% | 12.3 / 40.4 / 54.4, 35% |
| recruits every 2 days | 8.7 / 25.2 / 47.5 | 75% | 9.5 / 30.5 / 50.8, 65% | 13.5 / 41.8 / 53.8, 45% |
| … and charter goals ×0.6 | 6.7 / 19.8 / 45.8 | 85% | 9.4 / 29.3 / 46.8, 45% | 9.5 / 28.8 / 49.8, 70% |
| … and a finale that takes good fare | 6.7 / 19.8 / 31.7 | 70% | 9.4 / 29.4 / 45.4, 25% | 9.5 / 28.8 / 45.6, 35% |

The expert's win falls to day 32 (45 minutes at 1x) only once the finale is lighter. With the foreman, smaller charter
goals bring charter 2 forward by 6–12 days. Even with the lighter finale on top, the win moves only from day 52–54
to day 45–46. The good-fare finale doesn't
shorten foreman runs and seems to cost wins. One possible cause: the foreman and the non-expert build choices follow
the shipped finale's routes, not the lighter one's. Charter 2 to the win still takes about 16 days whatever the knobs,
so phase 4 needs a finale built for the foreman, not just a lighter tier.

Side note: the opening card says "It's late summer. Winter comes in about two weeks", but the scenario starts on
spring day 1 (the README says summer 1). With 10-day seasons, a run shorter than 30 days from a spring start never sees
winter at all.

## 5. The plan

### 5.1 Run shape

The target is a settlement of **20–25 real minutes for a win** at the speed people actually choose. We'll know which
speed that is from play logs (§5.5). A loss should come at around 12–18 minutes, never later than the win would have.

At 2x that's about 20 game days. Milestones for the engaged persona would be charter 1 by day 5, charter 2 by day 12
and the finale by day 20, with the expert about 25% faster.

To get there:

1. **Lighten the finale.** Have it ask for one deep chain, not two (a quality meal *or* a quality drink per settler),
   or good-tier fare at the base difficulty with quality fare at higher ones.
2. **Shrink charter goals to fit the clock** (×0.5–0.6) and speed up recruits (every 2 days, or one with each charter
   picked).
3. **Make winter part of the run.** Start in late summer or autumn so winter lands mid-run as the crisis, or make the
   founding season a choice on the world map (§5.4). Either way the intro text and scenario should agree.
4. **Keep three charters.** They're the readable spine of a run. Shorten each one rather than removing one.

### 5.2 Difficulty: a clock, and teeth

- **A loss clock.** Losing is what makes winning mean something, and a clock is what turns a stalled run into a loss.
  Add "the Crown's patience": one visible meter that drains each day, faster as the run goes on. Finishing a charter
  refills it, and deaths and some events drain it. At zero the Crown recalls the expedition. This is the Against the
  Storm reputation-against-impatience race, and it ends every stalled run.
  - Consider folding strain into it rather than adding a meter. The strain ablation found that strain costs some work
    but rarely decides a run, and one meter is easier to read than two.
- **Make stalls impossible by construction.** Only offer a charter whose route can be built from what the colony owns
  or can still draft ("Hale and hearty" stalled at 0% for 44 days). Let a player abandon a charter for a patience cost.
- **Give bad things teeth, and use fewer of them.** Fewer events with real stakes: illness, accidents and winter that
  can kill, and fires that can lose a building. Cut the events whose answer doesn't matter. Losing a settler should
  hurt a run without ending it. The clock, not the head count, ends runs.
- **Treat difficulty as data.** Patience drain, finale fare, season of founding and hazard rate make up a difficulty
  level, like Against the Storm's prestige levels.

### 5.3 Complexity: what the game should do for the player

1. **The foreman (done).** Charter-aware staffing and recipes as the game's default, with the work grid kept as an
   override for players who want it. Anything a player sets by hand stays theirs until they hand it back. It's the
   biggest win-rate lever measured, and it removes most of the actions the game demands. See
   [the foreman](foreman.md).
2. **Drafts that show routes.** The blueprint card says what an option leads to, for example "Supper house → harvest
   supper → a quality meal for the Hall (needs hotpot and fruit)". That keeps drafting as the decision without making
   players learn 44 recipes by heart.
3. **Fewer, better cards.** Errands go to the best person automatically, as a notice rather than a stop. Events drop to
   the ones with stakes. The caravan becomes a notice that can be ignored.
4. **A content budget per settlement.** A whole run today can draw on 46 buildings, 44 recipes and 37 goods. Instead,
   each settlement's draft pool should be a subset: the site's sites and biome, plus meta unlocks. Fishing country
   doesn't offer orchards. The charters offered must be buildable from the pool.
5. **Sensible defaults.** Wood and other raw goods should have default production limits; without them a hands-off
   colony chops 435 wood while the charter starves.
6. **System ablation as routine.** For each system (clothing, wants, strain, seasons, the clinic queue), run the
   personas with it off. If neither win rates nor decisions change, cut it or park it. The strain ablation already
   follows this pattern; make it a standard report.

### 5.4 Multiple settlements: the meta layer

Modelled on Against the Storm's cycle, sized for short runs:

- **Cycle.** A region map with 5–8 sites. The player founds one settlement at a time; each one wins or loses in about
  20 minutes. A cycle ends when the Crown's favour target is met, or after N settlements.
- **Embark choices.** These are the meta decisions:
  - which site (it sets the goods, the draft pool, the founding season and the hazards, which together act as a
    difficulty modifier);
  - which settlers to take from the roster;
  - one or two starting blueprints from those unlocked.
- **Losing still pays.** Favour is earned per charter finished, so a loss at charter 2 still progresses the cycle. A
  win adds a bonus and an unlock.
- **Settlers carry stakes.** Survivors join a roster as veterans, keeping their skills and traits. Someone who dies is
  gone for the cycle. That gives deaths weight without making them end runs.
- **Complexity as progression.** The first settlement uses a tiny pool (stew, smoked fish, ale, planks). Each unlock
  adds one or two chains, cornerstones or a charter type. Complexity becomes a curve rather than a wall.
- **Difficulty ladder.** Winning a cycle unlocks the next level of the Crown's demands (§5.2).
- **Rival colonies (player vs COM), optional.** Other Crown agents founding settlements in the same region, played by
  bot personas in the background. A headless settlement takes 2–8 seconds, so rivals cost almost nothing to simulate,
  and the same personas that measure difficulty become opponents with a skill level we can set.

### 5.5 Bots as measuring sticks

- **A ladder, not a single bot.** Expert, engaged, casual, novice and idle (`tools/personas.ts`). The engaged persona
  is the reference for planning; the expert is a ceiling and a regression check.
- **Calibrate against people.** Every browser run now keeps a play log: the seed and every command, with game hour,
  real time, speed changes and pauses (`src/playlog.ts`). `tools/playlog.ts metrics` replays a log exactly and measures
  the same axes as the personas: reaction time after a building opens, staffing cadence, micro, how often choices match
  the expert (corrected for chance), and real seconds per game day. It then names the nearest persona. Five to ten
  playtests give the persona settings for real players; after that, persona win rates are predictions we can check.
- **Target bands at the base difficulty**, to revise after calibration:

  | Persona | Win | Loss timing | Stalled |
  | --- | ---: | --- | ---: |
  | expert | 90–95% | – | 0% |
  | engaged | 60–70% | median past charter 2 | 0% |
  | casual | 35–50% | median near charter 2 | 0% |
  | novice | 15–25% | median past charter 1 | 0% |
  | idle | 0% | by about day 10 | 0% |

- **A standing report**, for CI or nightly runs. For each persona: win, loss and stall rates, charter days, real
  minutes, cards per run, deaths per run. Plus the decision-value table (every card kind should move outcomes) and the
  system-ablation table.
- **Keep the bot honest.** Its hand-written lists (`BLUEPRINT_PRIORITY`, helper lists, `FOCUS`) silently go stale as
  content changes. Derive them from content data where possible, and keep a floor check on the expert so a content
  change that breaks the bot shows up as a bot failure, not as a balance finding.

## 6. Roadmap

Each phase has an exit gate measured with the personas.

| Phase | Work | Exit gate |
| --- | --- | --- |
| 0. Done (this pass) | Persona harness, decision-value arms, pacing knobs, play log recorder and exact replay | Replay matches bot runs exactly; metrics identify the persona that wrote a log |
| 1. Calibrate | 5–10 playtests with play logs; fit the persona settings; learn the real speed and seconds per day | Each tester mapped to a persona; target run length restated in game days |
| 2. Clock and stalls | Crown's patience as a scenario knob; satisfiable charters only; abandon a charter | Stalled = 0% for every persona; idle loses by about day 10 |
| 3. Complexity | Foreman by default (done); drafts show routes; errands automatic; fewer, sharper events; default limits | Engaged within 15 points of expert-4h; cards per run ≤ 40 |
| 4. Compress | Lighter finale, smaller goals, recruit cadence, founding season | Engaged wins in about 20 game days; bands of §5.5 met |
| 5. Meta | Region map, roster and veterans, unlock-gated pool, cycle, difficulty ladder; rivals optional | First-settlement pool ≤ 15 draftables; a cycle is 5–8 settlements |

## 7. Reproduce

```sh
npx tsx tools/personas.ts 30 60                     # every persona, 30 seeds, to day 60 (about 12 minutes on 4 cores)
npx tsx tools/personas.ts 30 60 expert,casual-foreman
KNOBS='{"recruitEvery":2,"tally":0.6,"finale":"good"}' npx tsx tools/personas.ts 20 60 expert,casual-foreman
npx tsx tools/playlog.ts botlog expert 1000 dist/bot.json   # a log written by a persona
npx tsx tools/playlog.ts replay dist/bot.json               # replays it with no bot: must end the same
npx tsx tools/playlog.ts metrics dist/bot.json              # cadence, staffing, micro, choices vs the bot, nearest persona
```

In the browser, `__game.downloadPlaylogs()` saves the logs kept in that browser: the last 8 finished runs and the
current one. Raw persona results are written to `dist/personas/`.

## Caveats

- The personas aren't calibrated yet; their settings are guesses until play logs come in. Their *ordering* and the size
  of the staffing effect are robust; their exact win rates aren't predictions of human win rates.
- "Soft" staffing is a crude stand-in: the bot's plan written as a priority grid. The foreman is the bot's own
  staffing and recipe code running in the game; a purpose-built one could do better or worse.
- Pacing what-ifs ran on 20 seeds and changed several things at once; treat them as direction, not as tuned values.
- `metrics` overestimates the check-in interval and off-pick rate of players who often have nothing to do when they
  look in. It's good enough for picking the nearest persona, not for exact settings.
