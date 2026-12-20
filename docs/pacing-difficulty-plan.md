# Pacing, difficulty, complexity and the bot: audit and plan

December 2026. Measured on `main` at 3b65e16 with the new persona harness (`tools/personas.ts`). 30 seeds per persona
unless noted, runs stopped at day 60. With 30 runs, a win rate of 77% is good to about ±8 points.

## Update 4: decisions one at a time, and two trap charters fixed (December 20)

- **The approach from here:** judge each decision, not just win rate. For every card: what the player can see, what
  each type would pick from that, what's actually best, and whether it's a real decision, a dominated one, a trap
  (the card points the wrong way) or one that doesn't matter (§11).
- **The variety charters were traps.** Players did draft for them, but the helper blueprints pointed at the top of
  a chain (still house, supper house) and drinks counted only when drunk at the tavern. Forced on every map where
  offered: A varied table 27% → 73% finished, Something for everyone 0% → 67%. Woodsmoke was never a trap (97%).
- **On 360 maps:** casual 35% → 44% and novice 35% → 43% wins (both significant); engaged and expert barely move.
  That's the trap signature: the types that pick by the headline fell in.
- **The player model has a gap:** the "card reader" types use the planner, not the card's route tiles, so a fix to
  what the card shows (the tavern on The cellar) measures as nothing. The decision audit should give each type
  exactly what the card shows.

## Update 3: the game is noisier than the tables said (December 19, morning)

- **Small changes reshuffle outcomes.** Moving when the foreman runs flips about half of all maps between won and
  lost, and a map's outcome for one player type says nothing about another's (correlation 0.03–0.07). The map
  barely matters; each run's dice do. On 120 maps a difference between two versions is good to about ±6 points, so
  several earlier conclusions didn't hold up on 360 maps (§10.1). Compare versions with `tools/compare-runs.ts`.
- **Rechecked on 360 maps:** the blueprint card helps (+4 points of win rate, but charter 2 comes no sooner); the
  measured event answers barely matter (+2 ± 2); the foreman is as good as the bot's own staffing (59% vs 60%).
- **Standings on 360 maps:** expert 59%, engaged 52%, casual 33%, novice 32% (§10.2).
- **What decides a run** (`tools/what-decides.ts`): nothing at day 5 or 10 predicts it well. By day 15, low mood,
  few buildings and a low patience meter do. A slow first charter and the flu are the two clear early signals; most
  losses are to the Crown's patience (§10.3).
- **For the design:** skill shows across runs, not within one, which suits many short settlements. But a player
  can't tell a bad decision from bad dice yet (§10.4).
- **The flu is now a decision** (§10.5): a card before each outbreak. Wins rise for every type, most for careful
  play (expert 59% → 68%, novice 32% → 35%), deaths fall by half or more, and the flu no longer swings the expert's
  runs.
- **A lost run now says why** (§10.6): the end screen and the patience panel show where the Crown's patience went
  and how long each charter took.

## Update 2: players as levers, and a correction (December 19, overnight)

- **Correction: 30 seeds were the easy maps.** The harness's first 30 seeds happen to be easier than average: the
  expert wins 24 of them but only 8 of the next 30. On 120 seeds, every type does worse than the 30-seed tables in §8
  say. The real standings (day 45) are expert 53%, engaged 51%, casual 26%, novice 30% (§9.4). From now on, compare
  on 100+ seeds.
- **Map difficulty swamps play skill.** *(Wrong: see §10. The map barely predicts a run's outcome.)* On 16% of maps nobody wins, and there's no map that all four types win. Maps
  whose resource site is grain soil come out worse (§9.4).
- **The expert is no longer a ceiling.** It wins about as often as the engaged type. Its extra attention and planning
  buy little once the foreman staffs.
- **Player types are now a skill per lever** (§9). With no playtests, these are stated assumptions: how often each
  type looks, how much of what the game shows it uses, and how carelessly it makes each kind of choice.
- **The blueprint card shows routes:** what the charter needs from each option, and which options lead toward the
  finale. On 360 maps it adds about 4 points of win rate for the human-like types (§10; the earlier "charter 2
  comes sooner" was noise).
- **The bot misplayed events.** At every event, `tools/option-value.ts` plays each answer forward ten days and
  compares the outcomes. On four events the measured best answer is the one the bot never took, and the bot now
  takes it (§9.3). On 360 maps that gain is small and within chance (+1.7 ± 1.8 points, §10). Several events have one answer that's best 80–90% of the time: those aren't real decisions.
  Recruit picks don't matter at all yet.
- **A staffing bug fixed:** a mill could take both crafters while the bakery waited for planks.

## Update: phases 2–4 built (December 19)

The clock, abandoning, a shorter run and fewer cards are in the game. §8 has the details and the numbers. In brief:

- **Every run now ends.** The Crown's patience recalls a colony that stops making progress. At day 60, 0% of runs
  are still going for every persona (before: 23% of expert runs, 57–100% of human-like ones). Idle colonies are
  recalled around day 17.
- **Runs are shorter.** Wins land around day 32–38 instead of 47–54: about 15–17 real minutes at the fastest speed,
  45–50 at 1x. Charter 1 comes around day 7, charter 2 around day 19–23.
- **Fewer cards.** About 31 a run instead of 68: errands go to the best person automatically, the caravan is a notice,
  and two thirds of the minor flavour events no longer show a card.
- **Decisions matter more.** With a clock, a bad charter pick costs the run: random charter picks cut the expert from
  50% to 25%, random blueprints to 15%.
- **Win rates are below the §5.5 bands.** Expert with the foreman 77%, engaged 30%, casual 13%, novice 23% (day 45).
  What's left is how fast colonies make progress, not the clock: §8 explains why and what comes next.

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
to day 45–46.

Correction: the good-fare rows are wrong. That knob changed the finale's stage costs but not the feast's own list of
meals (`FEAST_MEALS`), so the Long Table asked for goods its feast then refused. The finale that shipped in phase 4
changes both (§8).

Side note: the opening card says "It's late summer. Winter comes in about two weeks", but the scenario starts on
spring day 1 (the README says summer 1). With 10-day seasons, a run shorter than 30 days from a spring start never sees
winter at all.

## 5. The plan

### 5.1 Run shape

The target is a settlement of **20–25 real minutes for a win** at the speed people actually choose. We'll know which
speed that is from play logs (§5.5). A loss should come at around 12–18 minutes, never later than the win would have.

Measured, a game day costs about 1.4 real minutes at 1x, 0.75 at 2x and 0.52 at 3x, cards included. (An earlier draft
said 20 game days at 2x; that was an arithmetic slip.) So 20–25 minutes at 2x is about **27–32 game days**.
Milestones for the engaged persona would be charter 1 by day 6, charter 2 by day 16 and the finale by day 28, with
the expert about 15% faster.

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
| 0. Done | Persona harness, decision-value arms, pacing knobs, play log recorder and exact replay | Replay matches bot runs exactly; metrics identify the persona that wrote a log |
| 1. Calibrate (needs people) | 5–10 playtests with play logs; fit the persona settings; learn the real speed and seconds per day | Each tester mapped to a persona; target run length restated in game days |
| 2. Clock and stalls (done) | Crown's patience; abandon a charter; the one near-impossible charter made satisfiable | **Met:** 0% stalled at day 60 for every persona. Idle is recalled at day 17, not 10 (§8) |
| 3. Complexity (mostly done) | Foreman by default; errands automatic; caravan a notice; fewer minor event cards. Still to do: drafts show routes, default limits | **Cards met** (31 a run). Engaged vs expert-4h not yet measured |
| 4. Compress (done, bands not met) | Lighter finale, smaller goals, recruits every 2 days, lower mood asks | Engaged wins at day 34–37 (target 27–32). **Bands of §5.5 not met** (§8) |
| 5. Meta | Region map, roster and veterans, unlock-gated pool, cycle, difficulty ladder; rivals optional | First-settlement pool ≤ 15 draftables; a cycle is 5–8 settlements |

## 7. Reproduce

```sh
npx tsx tools/personas.ts 30 60                     # every persona, 30 seeds, to day 60 (about 12 minutes on 4 cores)
npx tsx tools/personas.ts 30 60 expert,casual-foreman
KNOBS='{"start":{"patience":{"drain":5}}}' npx tsx tools/personas.ts 20 45 engaged-foreman   # any scenario setting
KNOBS='{"start":{"patience":{"on":false}}}' npx tsx tools/personas.ts 20 45 engaged-foreman   # natural pace, no clock
KNOBS='{"finale":"quality","abandon":8}' npx tsx tools/personas.ts 20 45 expert-foreman  # the old finale; bots abandon after 8 idle days
npx tsx tools/playlog.ts botlog expert 1000 dist/bot.json   # a log written by a persona
npx tsx tools/playlog.ts replay dist/bot.json               # replays it with no bot: must end the same
npx tsx tools/playlog.ts metrics dist/bot.json              # cadence, staffing, micro, choices vs the bot, nearest persona
```

In the browser, `__game.downloadPlaylogs()` saves the logs kept in that browser: the last 8 finished runs and the
current one. Raw persona results are written to `dist/personas/`.

## 8. Phases 2–4: what was built and what it measured

### What changed in the game

- **The Crown's patience** (`START.patience`). It starts at 100 and drains 6 a day, ×1.2 on charter 1 and ×0.8 on the
  finale. Each third of a charter's *work* gives back 20; head count and mood don't count as work. Finishing a charter
  fills it back up. A death costs 10, someone leaving 6, abandoning a charter 15. At 0 the Crown recalls the colony.
  It shows in the status heading ("Crown's patience 72 (11d)"), with a card that explains it. The end screen says
  "recalled".
- **Abandoning a charter.** From the patience card, two taps. The Crown sends another charter of the same rank, never
  the abandoned one. The swapped charter keeps the draft thirds already paid and brings no free draft, so it can't be
  used to farm blueprints.
- **A shorter run.**
  - Charter goals are roughly halved.
  - Tier-2 charters ask for 5 settlers and the finale for 6.
  - Recruits arrive every 2 days.
  - Mood asks 45 on tier 1 and 48 on tier 2; the Hall works from mood 45.
  - The two variety charters ask for 2 kinds, not 3.
  - First planks asks for 15, so the foreman's starting woodcutter can't finish it alone.
  - Both finales take a good meal and a quality drink per settler: one deep chain, not two. The Hall needs 20
    materials and has three stages; the Long Table needs 20 materials.
  - The intro now matches the spring start.
- **Fewer cards.**
  - Errands go to the best person at once (`START.errands: 'auto'`), with a log line. Their chip stays up for
    reassigning.
  - The caravan is a notice: its chip sends someone, or it can be ignored.
  - Only 35% of minor event slots can be a flavour choice card (`START.story.minorChoices`).
  - Major events can come from day 8 rather than 12.

### Why stalls weren't "unbuildable charters"

Traced stalls (`stuck` in the persona results) showed no run waiting on a building it couldn't get. Stalls were slow,
not impossible:

- the finale's quality-meal chain;
- mood hovering just under a charter's ask;
- tier-2 chains that took 10+ days to start producing.

The exception was "Something for everyone", whose three kinds of drink meant three separate chains; it now asks for
two. So the fix is the clock, plus lighter asks, rather than filtering the offers.

### Results (30 seeds, day 45; the foreman on unless noted)

These 30 seeds turned out to be easier than average maps; §9.4 has the same types on 120 seeds.

| Persona | Win | Lost | Recalled | Still going | Charter 1 | Charter 2 | Win day | Loss day | Min at 1x / fastest | Cards |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | ---: |
| expert, no foreman | 50% | 30% | 27% | 20% | 7.7 | 21.5 | 30.3 | 20.0 | 40 / 14 | 30 |
| expert | 77% | 23% | 23% | 0% | 7.3 | 18.9 | 31.8 | 21.3 | 43 / 15 | 32 |
| hands-off | 47% | 43% | 40% | 10% | 6.5 | 22.2 | 31.6 | 27.7 | 43 / 15 | 30 |
| engaged | 30% | 53% | 50% | 17% | 7.4 | 22.8 | 33.8 | 26.3 | 46 / 15 | 32 |
| casual | 13% | 70% | 70% | 17% | 7.4 | 22.1 | 37.8 | 26.8 | 51 / 17 | 32 |
| novice | 23% | 57% | 57% | 20% | 8.5 | 22.0 | 38.8 | 25.3 | 52 / 17 | 33 |
| idle | 0% | 100% | 100% | 0% | 3.3 | – | – | 17.3 | – | 8 |

By day 60 the engaged, casual and novice runs still going have all ended. Their wins are 43%, 23% and 40%, with 0%
still going. Novice ahead of casual is within the noise of 30 seeds (about ±9 points).

Before this pass (day 60, no clock): expert 87%, engaged 53%, casual 47%, novice 23%, won around day 52–54, with
43–73% of non-expert runs stalled.

Decision value under the clock (expert without the foreman, 20 seeds; its baseline is 50%):

| Random choices for | Win |
| --- | ---: |
| charters | 25% |
| blueprints | 15% |
| cornerstones | 40% |
| events | 45% |
| recruits | 60% |
| research | 65% |

Charter and blueprint picks matter more than before, because a slow pick now costs the run. Event answers still don't
matter, which supports cutting them further.

### Why the bands aren't met, and what would move them

- **The clock can only cut runs short.** With the clock off (30 seeds, day 45), the expert wins 80%, engaged players
  33% and casual players 23%. The clock costs them 3, 3 and 10 points, so no setting gets engaged players to 60–70%. Sweeps of drain 4.5–8, ramps and refill sizes moved engaged between 5% and 20% at day
  45. Only progress speed moves it further.
- **Progress comes in bursts.** A tier-2 charter spends about 10 days building its chain with no measurable progress,
  then finishes fast. A clock that's patient with that has to wait about 15 days before ending a stuck run. That's why
  idle colonies last until day 17, not 10.
- **The bot's build brain is tuned for the old run.**
  - A traced expert run sat hungry (3 food on day 25) and built its kitchen late.
  - Bot abandoning (`BOT.abandonAfter`) hurt every persona, so bots never abandon by default. Its first version also
    dropped charters just as their missing building finished.
  - Faster work (`skills.base`), faster blocked drafts and lower mood asks each changed little.
  - The persona's build and food planning, not the economy's speed, sets the pace.
- **What would move them:**
  1. **Drafts that show routes** (§5.3 item 2), so non-expert players build what the charter needs. The engaged
     persona has no route knowledge (`plan: false`). A person looking at the charter's route tiles probably does
     better than that persona, which only calibration (phase 1) can tell.
  2. **Re-tune the bot's food and build order for a 30-day run**, so the expert sets a true ceiling again (target
     90%+).
  3. **Then re-tune the clock** against calibrated personas.

### Left as decisions for you

- **Strain and patience are two meters.** The plan suggested folding strain into patience. That changes mood across
  the whole game, so it's left for a decision.
- **Season of founding.** A later start puts winter mid-run, where it crashed mood in traced finales. It's left at
  spring as the base. A later start is a natural higher difficulty.
- **The finale's fare.** Good meals and quality drinks are the base. `KNOBS='{"finale":"quality"}'` measures the old
  quality-meal finale as a harder level.

## 9. Players as a skill per lever

There are no playtests to calibrate against, so the player types are stated assumptions, built the way you suggested:
a person's skill is how well they play each of the game's levers, and win rate follows from that. Each type
(`tools/personas.ts`, the `-lv` personas) sets one skill per lever:

| Lever | Expert | Engaged | Casual | Novice |
| --- | --- | --- | --- | --- |
| Attention: game hours between looks (builds placed per look) | 1 (1) | 4 (3) | 8 (3) | 12 (2) |
| Charter pick | plans the whole run | reads the offer's route tiles | how close each already is | how close each already is |
| Blueprint pick | every route the bot knows | what the card shows | what the card shows | what the card shows |
| Careless picks: charter, blueprint | 0% | 10% | 20% | 35% |
| Careless picks: research, cornerstone | 0% | 15% | 30% | 50% |
| Careless picks: recruits, events, caravan | 0% | 25% | 40% | 60% |
| Food rules and storage | managed hourly | left at defaults | left at defaults | left at defaults |
| Staffing and recipes | the foreman | the foreman | the foreman | the foreman |

The reasoning behind the numbers:

- **Attention** is the biggest difference between people and the bot. A keen player checks in about every 15 seconds
  at 1x (4 game hours); a distracted one every half minute or more.
- **Using what the game shows.** A person can only use information on screen. So each type's knowledge is defined as
  what the UI shows: the charter offer's route tiles, and the blueprint card's marks (§9.2). Improving the UI
  legitimately raises what these types can do. That's the point of the measuring stick.
- **Carelessness is lowest where the game explains the choice well** (charters and blueprints have route tiles and
  marks) and highest where it's hard to judge (an event's knock-on effects, a recruit's traits, caravan prices).

### 9.1 What each lever is worth

The engaged type with one lever at a time played at its best or its worst (30 seeds, day 45; these are the easy
first 30 maps of §9.4, so read the gaps between rows, not the absolute rates). The progress score is
charters finished plus the open charter's share done, averaged at day 30 (a win counts 3). It moves more smoothly
than win rate, which at 30 seeds is only good to about ±9 points.

| Lever (engaged type, one changed) | Win | Progress, day 30 |
| --- | ---: | ---: |
| As defined | 50% | 2.03 |
| Blueprints at random | 13% | 1.43 |
| Blueprints with every route the bot knows, no slips | 37% | 1.80 |
| Charters at random | 40% | 1.77 |
| Charters planned for the whole run, no slips | 50% | 2.20 |
| Looks every hour | 50% | 2.18 |
| Looks every 12 hours | 43% | 2.08 |
| Food rules and storage managed | 53% | 2.19 |
| Caravan at random | 37% | 2.02 |
| Cornerstones at random | 37% | 2.19 |
| **Research at random** | **60%** | **2.31** |
| **Events at random** | **70%** | **2.38** |
| Recruits at random | 50% | 2.31 |
| No foreman and never staffing | 0% | 0.77 |

- **Staffing is the lever that decides everything,** and the foreman plays it for everyone now.
- **Blueprints are the biggest lever left to the player:** random picks cost 37 points. Charters are next. These are
  the decisions the game should put front and centre, and it does: they're the cards with route tiles and marks.
- **Attention matters less than expected** once the foreman staffs: every 12 hours costs only about 7 points.
- **The bot played research and events worse than random,** so for those levers it wasn't a measuring stick at all.
  §9.3 measures the right answers for events. Research is still open.
- Using every route the bot knows did worse for blueprints than using what the card shows. Without the expert's build
  order to go with them, the finale routes pull drafts away from the charter at hand.

### 9.2 The blueprint card now shows routes

Each blueprint option now says what it leads to:

- **"◆ The charter needs it: 10 bread eaten"** when the charter's cheapest route waits on drafting it.
- **"★ Toward the finale: fish pie and cordial"** when it's on the fewest drafts to the finale's good meal and quality
  drink (counting the rank-2 charter's needs). The bot drafts toward the same plan (`finalePlan` in
  `src/sim/charterplan.ts`, shared by the card and the bot).
- "◆ Helps the charter" stays for the charter's other buildings.

With the card, the human-like types use the finale plan; with the old card they can't (60 seeds, day 45):

| Type | Win (new card / old) | Charter 2 day (new / old) | Still going at day 45 (new / old) | Progress, day 15 (new / old) |
| --- | --- | --- | --- | --- |
| engaged | 47% / 45% | 19.6 / 20.3 | 10% / 17% | 1.22 / 1.15 |
| casual | 32% / 32% | 19.8 / 23.8 | 8% / 8% | 1.13 / 1.08 |
| novice | 27% / 22% | 18.8 / 21.8 | 5% / 12% | 1.09 / 1.05 |

**Corrected in §10:** on 360 maps the new card adds 4.1 ± 1.3 points of win rate across the three types (engaged
46% → 52%, casual 30% → 33%, novice 28% → 32%), and charter 2 comes no sooner (median day 19–21 either way). The
day differences above were noise from 60 maps.

### 9.3 What each answer is worth, measured

`tools/option-value.ts` measures a card kind directly. At every card of that kind, it copies the world, takes each
answer, plays ten days on with the expert bot, and compares progress (40 runs).

- **Events.** The bot always took the first answer when it could pay. Most events agree, but four measure the other
  way: slip the inspector gold rather than 15 meals (+0.17), let the blight run rather than burn the crop (+0.11),
  leave the purse (+0.10), and stay indoors from the frogs (+0.04). In a short run food is scarce and gold is cheap.
  Several events have an answer that's best more than 80% of the time (pay the levy 91%, take the deserter in 82%,
  pay the toll 84%). These aren't really decisions: candidates to cut or rebalance.
- **Research: measured, but not adopted.** Over ten days, warehousing, the mess hall and gardening measure negative
  against the other options (−0.06, −0.02, −0.05). Joinery (+0.06), smoking, malting and crop rotation (about +0.03
  each) measure positive. But the bot put on that measured order did worse (83% → 67% expert wins, 12 seeds): skipping
  the mess hall's tables and the storehouse costs more than ten days can show. **The tool undervalues infrastructure,
  so trust it for cards whose effects are short (events), not for research.** Research at random also beat the bot's
  order in the lever table; why is still open. (The expert's commands per day also fell from 25 to 4 on that order:
  most of the expert's commands are storage-filter changes for the storehouse, so commands per day partly measures
  storage micro, not player effort.)
- **Recruits.** No pick measures better than another, and sending everyone away is about as good (+0.02, within
  noise). The recruit choice doesn't matter yet: traits and wants don't move outcomes in a short run. That makes it a
  card to cut or make sharper.

### 9.4 Standings on 120 seeds, and where runs die

| Type | Win | Lost | Still going | Charter 1 | Charter 2 | Win day | Progress, day 30 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| expert | 53% | 39% | 8% | 7.0 | 19.2 | 31.4 | 2.20 |
| engaged | 51% | 37% | 13% | 6.6 | 19.6 | 32.3 | 2.18 |
| casual | 26% | 64% | 10% | 6.8 | 20.9 | 37.3 | 1.65 |
| novice | 30% | 63% | 8% | 7.0 | 21.7 | 35.4 | 1.61 |

- **Seeds** *(see §10: the first 30 were an unusually good draw for the expert, not easy maps; the engaged type won
  50% of them, the same as anywhere)*. The expert wins 24 of the first 30 seeds, 8 of the next 30, and 8–11 of 20 on three other blocks
  checked. The seed number's size doesn't matter (the same seed gives the same run alone or in a batch); the first 30
  maps are just easy ones. Persona win rates need 100+ seeds. Novice ahead of casual is within the noise.
- **Maps** *(corrected in §10: maps don't predict outcomes; 19 maps won by nobody is about what chance gives)*. Of 120 maps, 19 are won by none of the four types, and none by all four (`tools/map-difficulty.ts`).
  Maps whose resource sites include grain soil score 1.80 against 1.99 for the rest, and meadows help a little.
  Raising spring field and orchard yields from 40% to 80% didn't change that, so the cause is still open. For the
  multi-settlement layer this is useful: map difficulty is real and measurable, so the region map can show it, in
  the way Against the Storm shows a site's difficulty.
- **Where runs die** (before the charter rebalance of §9.5). Most losses come during charter 2, the rank-2 charters. Finish rates once picked (expert and
  engaged, 120 seeds):

  | Rank-2 charter | Picked | Finished | Median days |
  | --- | ---: | ---: | ---: |
  | Daily bread | 60 | 83% | 9.5 |
  | Something hot | 55 | 78% | 10.8 |
  | A good table | 51 | 78% | 11.1 |
  | The cellar | 44 | 70% | 16.3 |
  | Hale and hearty | 8 | 63% | 8.9 |
  | Raise the roof | 7 | 57% | 18.5 |
  | A varied table | 7 | 14% | 13.6 |
  | Something for everyone | 2 | 0% | – |

  The two variety charters are still traps, though the bot rarely picks them. The finale is the other wall: the
  Crown's Hall is won in 70% of attempts (117 of 167).
- **The expert isn't a ceiling.** It wins 53% against the engaged type's 51%. The bands in §5.5 assumed a bot that
  plays near-perfectly. Until the bot is better, the bands describe the game's shape relative to the expert, not
  absolute rates: engaged at about the expert's level, casual and novice about half of it.

### 9.5 Charter offers, measured and rebalanced

`tools/option-value.ts charter` plays each offered charter fourteen days on with the expert (80 runs). Each charter's
lead over the others offered with it, before and after lightening five of them:

| Charter | Rank | Change | Lead before | Lead after |
| --- | ---: | --- | ---: | ---: |
| Something hot | 2 | – | +0.36 | +0.34 |
| A good table | 2 | – | +0.36 | +0.31 |
| Hale and hearty | 2 | – | +0.35 | +0.31 |
| Rested | 1 | – | +0.13 | +0.12 |
| Daily bread | 2 | – | +0.15 | +0.10 |
| Settled | 1 | – | +0.06 | +0.07 |
| The cellar | 2 | 12 → 8 drinks drunk | −0.04 | **+0.04** |
| The Crown's Hall | 3 | – | +0.10 | +0.04 |
| Raise the roof | 2 | 10 → 6 drinks drunk | −0.16 | **−0.04** |
| The Long Table | 3 | – | −0.10 | −0.04 |
| First planks | 1 | – | −0.04 | −0.07 |
| Woodsmoke | 1 | 8 → 6 smoked fish | −0.13 | −0.11 |
| A varied table | 2 | 20 → 12 renown | −0.21 | −0.27 |
| Something for everyone | 2 | 15 → 10 renown | −0.49 | −0.52 |

- **The two drink charters were too long and are now in line.**
- *(Corrected in §11.1: Woodsmoke finishes 97% of the time, and the variety charters' trouble was where the helpers
  and routes pointed, now fixed.)* **Lowering the amount didn't help the variety charters or Woodsmoke.** What holds them back is structural: two kinds
  mean two separate chains, and Woodsmoke needs a dock and a smokehouse both drafted. They're a pick a person can't
  know is bad. Either take them out of the offer, or offer them only once the colony can already make one kind (or
  owns a dock): a decision for you.
- On 120 seeds, the lighter charters move engaged from 51% to 55%, casual from 26% to 29% and novice from 30% to 32%
  (progress at day 30 up for all three). The expert, which rarely picks them, stays at 49–53%.

### 9.6 What's next

Superseded by §10.7.

## 10. Update 3: noise, standings on 360 maps, and what decides a run

### 10.1 How noisy the game is

- **Small changes reshuffle outcomes.** Removing the foreman's extra runs (after a building opens or someone joins)
  flips 46–49% of the 360 maps between won and lost for each type, and the same map's results in the two versions
  are uncorrelated (wins 0.00–0.07, day-30 progress −0.04–0.00). Changing only the bot's event answers flips 11%.
  Anything that touches the run early or often sends it down a new path.
- **The map doesn't predict the outcome.** Across player types on the same map, wins correlate at 0.03–0.07. The 19
  of 120 maps nobody won (§9.4) is about what chance gives (14 expected), and the first 30 seeds were a lucky draw
  for the expert, not easy maps: the engaged type won 50% of them, as everywhere. The soil-map gap of §9.4 is likely
  noise too. For the meta layer, a site's difficulty would have to come from its rules (modifiers), not its terrain.
- **What that means for measuring.** Each map behaves like a fresh draw, so pairing maps barely helps. A win rate on
  120 maps is good to about ±4.5 points, a difference between two versions to about ±6. Rules from now on: compare on
  360 maps; use `tools/compare-runs.ts`, which pairs maps and gives each difference its standard error; trust a
  difference beyond two standard errors; and recheck anything surprising, because many tries make flukes.

Earlier claims, rechecked (360 maps, day 45, paired by map):

| Claim | Earlier | On 360 maps |
| --- | --- | --- |
| The blueprint card helps (§9.2) | Charter 2 comes 1–4 days sooner (60 maps) | +4.1 ± 1.3 win points across the three human-like types; charter 2 no sooner |
| Measured event answers help (§9.3) | Four answers measured better | +1.7 ± 1.8 for the expert: within chance |
| Lighter charters help (§9.5) | +2 to +4 per type (120 maps) | Each within chance, all three the same way: +3.1 ± 1.8 pooled |
| The foreman staffs worse than the bot | 49% vs 60% (120 maps) | 59% with the foreman on 360 maps: no gap |
| Dropping the foreman's extra runs | +16 ± 7 for the expert (120 maps) | −3.9 ± 3.7 expert, −1.1 engaged, +4.7 casual: no effect, not adopted |

### 10.2 Standings on 360 maps

| Type | Win | Lost | Still going | Charter 1 | Charter 2 | Win day | Progress, day 30 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| expert (foreman staffs) | 59% | 32% | 8% | 6.8 | 19.0 | 30.7 | 2.32 |
| engaged | 52% | 40% | 8% | 6.6 | 19.3 | 32.3 | 2.15 |
| casual | 33% | 58% | 10% | 6.4 | 21.0 | 34.4 | 1.74 |
| novice | 32% | 60% | 9% | 6.5 | 20.8 | 34.5 | 1.72 |

The plain expert, staffing for itself every three hours, wins 60% (120 maps). Reading the charter card instead of
planning makes no difference to it (61%). The bands of §5.5 hold as gaps: engaged a few points under the expert,
casual and novice about half its rate. The absolute rates are lower than the bands wanted, and the clock isn't the
reason (§10.4).

### 10.3 What decides a run

`tools/what-decides.ts` records each run's events by day 15 and its state on days 5, 10 and 15, then sets them
against the outcome (240 runs each, expert and engaged):

- **Nothing early decides it.** On day 5 and day 10, every measure (people, illness, mood, losses, buildings,
  patience, wood, goods) splits into thirds that win between 45% and 65%. A run isn't lost in its first week.
- **By day 15 the runs have separated:** the lowest third for mood wins 37–38% against 63–67% for the rest;
  buildings 41–42% against 68–69%; patience 39–43% against 69%.
- **A slow first charter is the clearest early sign.** Still on First planks at day 10 wins 37–38%, against 55%
  overall. As charter 2, Daily bread and Something hot win 65–74%; the cellar 46–61%.
- **The flu is the one event that swings a run.** Caught by day 15, it takes the expert from 61% to 39% (z −3.0), and
  engaged from 57% to 44%. Other events' links mostly reflect who gets them: a storehouse fire needs a storehouse,
  so it comes to colonies already ahead (+20 points, not because fires help).
- **Losses are the clock's.** 70 of the expert's 86 losses and 85 of the engaged type's 89 are to the Crown's
  patience; the rest are collapse.

### 10.4 What it means for the design

- **Good for short runs and a meta layer.** No map is a dud and no single early moment dooms a run, so a loss is a
  run that drifted (a slow first charter, sagging mood, a stalled build) and the patience meter shows it coming.
  Skill shows across runs (59% against 33%), which suits many short settlements whose results the meta averages.
- **The risk to "meaningful decisions".** In one run, a player can't tell a bad decision from bad dice. The fix is
  to show causes, not to remove the dice: what drains patience and why, what is pulling mood down, and at the end a
  short account of what cost the run (“the flu lost four days of work”).
- **The flu needs to be a decision.** It's the one event that decides runs, and today it's pure dice. A warning a
  few days ahead, with something to do about it (stock herbs, ready the clinic, keep people apart), turns the run's
  biggest swing into the player's choice.
- **The clock isn't retuned.** Most losses are already the clock's, and it costs only a few points against no clock
  (§8). The expert's ceiling is set by the economy and the dice. The clock is the last thing to tune, once the levers
  above have moved the ceiling.

### 10.5 The flu is now a decision

When the storyteller picks an outbreak, a card comes first: **A cough at the gate**. Travellers with the flu ask for
a bed. *Food for the road* (10 food) sends them on, and one settler catches it. *Give them a bed* brings 15 gold, and
two or three catch it, as every outbreak did before. The card is never drawn on its own (`tools/fever-check.ts`). The
bot sends them on when it can spare the food and keep two days' worth per settler.

On 360 maps, paired by map, against the same types before the card (day 45):

| Type | Win before | Win with the card | Difference | Progress, day 30 | Deaths per run |
| --- | ---: | ---: | --- | --- | --- |
| expert | 59% | 68% | +8.3 ± 2.3 * | 2.32 → 2.45 * | 0.39 → 0.11 |
| engaged | 52% | 58% | +5.6 ± 2.2 * | 2.15 → 2.25 * | 0.39 → 0.19 |
| casual | 33% | 35% | +2.5 ± 1.9 | 1.74 → 1.78 * | 0.30 → 0.14 |
| novice | 32% | 35% | +3.6 ± 1.8 | 1.72 → 1.77 * | 0.22 → 0.17 |

\* more than twice the standard error.

- **The swing became a choice.** Catching the flu by day 15 used to take the expert from 61% to 39% wins; now it's
  63% against 64% (z −0.1). For careless types the swing stays, because they sometimes give the bed.
- **Careful play pays more.** The expert gains most and the novice least: the expert–novice gap grows from 27 to 33
  points. That's the kind of change the plan wants, with outcomes that follow from decisions.
- **The game got easier overall,** which moves the standings toward the §5.5 bands. The clock can take some of that
  back when it's retuned.

### 10.6 The run's account

The sim now notes every change to the Crown's patience by cause (days passing, deaths, departures, charters given
up, charter progress, charters finished) and logs each charter's days and how it ended (`runAccount` in
`src/sim/world.ts`; the ledger adds up exactly to the meter, `tools/account-check.ts`). Runs are unchanged.

- **The patience panel** shows "So far this run" under the rules: where patience went, and each charter's days, the
  open one included.
- **A lost run's end screen** opens with a line on why ("The cellar was 4 days in and not done. First planks had
  taken 7 days."; losing settlers is named when it cost 10 or more), then the same account.

That's the first half of showing causes. Mood's causes are already on each settler's sheet; a colony-wide line on
what is pulling mood down is still to do.

### 10.7 What's next (replaces §9.6)

1. **Show the rest of the causes:** a colony-wide line on what's pulling mood down, since low mood by day 15 is the
   clearest sign of a lost run.
2. **Give other run-swinging moments the same treatment:** `what-decides` after the card shows no other event with
   a clear swing for the expert, so look next at the state that separates runs by day 15 (mood, a stalled build).
3. **Speed up a slow first charter:** First planks still open at day 10 is the clearest early loss signal.
4. **Cut dead decisions:** recruit picks and the events with a dominant answer (the variety charters are fixed, §11).
5. **Retune the clock last,** on 360 maps with `compare-runs`.

## 11. Decisions one at a time (December 20)

Win rate is one blunt number for a whole run. From here each decision is judged on its own: what the player can
see when they make it, what each player type would pick from that, what's actually best (`tools/option-value.ts`
plays each option forward), and what kind of decision that makes it:

- **real:** the best option depends on the situation, and the card shows enough to find it;
- **dominated:** one option is nearly always best;
- **trap:** what the card shows points the wrong way;
- **doesn't matter:** the options come out about the same.

### 11.1 The variety charters were traps, not drafting failures

`tools/force-charter.ts` takes a charter wherever it's offered and follows it: the blueprints offered and taken, the
buildings finished, what was eaten, drunk or made, and where it stalled (120 maps, the bot playing everything else):

| Charter | Before | After | What was wrong |
| --- | --- | --- | --- |
| Woodsmoke | 97% finished, 6 days | – | Nothing: the dock and smokehouse get drafted every time. Not a trap; §9.5 called it one wrongly. |
| A varied table | 27% (12 of 44) | 73%, 13 days | 26 runs served one kind of meal and stopped at half. The helper blueprints included the supper house, which is made from the hotpot that was the first kind and needs fruit or bread besides. |
| Something for everyone | 0% (0 of 49) | 67%, 16 days | Not one drink was drunk. The helpers led to the still house and apothecary (hippocras and cordial, made from other drinks); drinks counted only when drunk at the tavern, at 0.3 a settler an evening, so two kinds took about 33 servings after a tavern and two chains; and the card's route didn't show the tavern. |

The changes:
- **Helpers point at the next link,** not the top of a chain: a bakery, mill, cookhouse or smokehouse for meals; a
  brewery, cider press, apiary, orchard or field for drinks.
- **Kinds that aren't made from each other come first** in the routes the card shows and the drafts offer (`madeFrom`
  in content.ts). Most maps have only one base drink (cider in a grove, ale on soil, mead by a meadow), so a pair
  like cider and hippocras is still offered when nothing independent is left.
- **Something for everyone counts drinks made here:** two kinds, 4 of each. It keeps the rule that charters count
  what's eaten, drunk or made, never what's stored, and drops the tavern bottleneck. Drinks drunk stays The cellar's
  job.
- **The tavern is on the route** wherever drinks have to be drunk, The cellar's card included.

### 11.2 On 360 maps

| Type | Win before | Win after | Difference | Progress, day 30 |
| --- | ---: | ---: | --- | --- |
| expert | 68% | 69% | +0.8 ± 0.5 | 2.45 → 2.47 |
| engaged | 58% | 59% | +1.4 ± 0.6 * | 2.25 → 2.29 * |
| casual | 35% | 44% | +9.2 ± 1.7 * | 1.78 → 1.97 * |
| novice | 35% | 43% | +7.8 ± 1.6 * | 1.77 → 1.94 * |

Only runs that picked one of the two charters changed. Casual and novice types pick charters by how close each looks,
so they took the traps; the expert rarely did. Casual runs now finish A varied table 32 times (7 before) and
Something for everyone 23 times (0 before).

**A gap in the player model.** Putting the tavern on The cellar's card changed nothing measured: the "card reader"
types decide from the planner, which already knew about the tavern, not from the route tiles a person reads. So a
change to what a card shows can't be measured yet. The decision audit (§11.3) should give each type exactly what the
card shows.

### 11.3 Next: the decision audit

One tool for every card kind (charter, blueprint, event, recruit, research, perk, cornerstone, trade): at each card,
record what it shows, play each option forward, and record what each type picks from the card alone. Per kind, it
reports how much the choice matters (best against worst), how often one option is best regardless (dominated), how
often the card's information points away from the best option (traps), and each type's regret (what its pick cost
against the best). Then each card kind gets the same treatment as these charters.

## Caveats

- The personas aren't calibrated yet; their settings are guesses until play logs come in. Their *ordering* and the size
  of the staffing effect are robust; their exact win rates aren't predictions of human win rates.
- "Soft" staffing is a crude stand-in: the bot's plan written as a priority grid. The foreman is the bot's own
  staffing and recipe code running in the game; a purpose-built one could do better or worse.
- Pacing what-ifs ran on 20 seeds and changed several things at once; treat them as direction, not as tuned values.
- The clock was tuned against uncalibrated personas whose build brain was tuned for the old run (§8). Treat its
  numbers as a first setting, to retune after calibration.
- `metrics` overestimates the check-in interval and off-pick rate of players who often have nothing to do when they
  look in. It's good enough for picking the nearest persona, not for exact settings.
