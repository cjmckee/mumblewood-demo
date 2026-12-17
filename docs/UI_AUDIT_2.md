# UI audit 2: clarity, grouping and feel

December 17, 2026, against `9038265`. Follows [the first audit](UI_AUDIT.md), which was about turning information into actions. That work landed. The UI can now do almost everything, but it says too much, says the same thing in several places, and uses several names for one thing. This audit is about cutting.

Screenshots are in [`ui-audit-2/`](ui-audit-2/).

## What we're borrowing

We researched Against the Storm, RimWorld, Cult of the Lamb, Oxygen Not Included, and a few cozy builders (Stardew, Dorfromantik, Frostpunk, Timberborn). Their shared rules, cut down to the ones that apply here:

1. **Two headline meters, one goal and one threat.** Against the Storm runs the whole game from Reputation (win) and Impatience (lose) at the top of the screen. For us that's the charter bar and strain.
2. **One home per kind of information.** Each thing lives in one region of the screen. RimWorld: alerts on the right, inspect panel bottom-left, tabs along the bottom. Stardew uses one menu frame for everything.
3. **Ongoing problems are alerts. One-off happenings are events. Confirmations are toasts.** RimWorld keeps these three tiers apart. Alerts are 2–4 words of state ("Low food", "Needs rescue"). Clicking one jumps to the cause, and it clears itself when the problem is fixed.
4. **Labels name things, tooltips explain them.** If a label needs a second sentence, rename it or redesign it. Every tooltip follows one shape: name, one line, numbers.
5. **One name per concept, everywhere.** Against the Storm renamed "Effects and Upgrades" to "Effects and Perks" for this reason alone.
6. **Numbers beat prose.** "+3/day · 4d left" instead of "lasts about 4 days at the current rate". RimWorld's mood tooltip is just a list: "Ate without table −3".
7. **Flavor goes in names, events and one italic line. Function copy stays plain.** Never be cute where the player has to decide.
8. **Detail comes in layers, and each layer adds something new.** Map, then list row, then detail panel, then an expandable section, then a tooltip. No layer repeats the one above it.
9. **The most frequent action gets the nicest feedback.** That means placing, assigning and choosing. Dorfromantik: small, eased, soft, never loud.
10. **Don't nag.** Timberborn's alert pile made players anxious. Merge duplicates, and never show the same problem in three places.

## The four big problems

### 1. The same thing appears in two or three places

- **Top concern** appears in the charter panel, at the top of the Colonists list, *and* in the Issues tab ([desktop-tab-colonists.png](ui-audit-2/desktop-tab-colonists.png): "Ate without a table" is on screen twice).
- **Research** has a HUD chip, a desk detail with "Studying…", a full research screen reached via "← Buildings", and a decision modal.
- **Jobs and open slots** appear in the Ledger ("best free hand: Mirabel"), in each building's "Assign someone", in the Work grid, and in Build › In colony ("Open jobs" filter).
- **Mood reasons** appear in the colonist detail three times: the red worst-thought line, the "Grumbling" banner listing the top 3, and the full thought list below the mood bars.
- **Work-grid instructions** appear on the arrival card, the colonist detail and the Work tab, worded three different ways.

### 2. Too many names for one thing

| Concept | Names in use today | Proposal |
| --- | --- | --- |
| A person | colonist (164), worker (67), settler (31), free hand, hands | **settler** (it fits "frontier"). "Worker" only for "works at this building". |
| Settler with no job | laborer, free hand, hands, "nothing to do" | **laborer** |
| Something wrong | issue, concern, note, gripe, warning, ⚠ | **alert** (the tab and the list). Mood reasons are **thoughts**. |
| The mood drag from the run | strain, frontier wear, "The frontier…" thought | **strain**. Drop "frontier wear". |
| What eases strain per person | comforts, "wear eased 20%" | **comforts** |
| Planks/bricks/wicker | fine materials, planks and bricks, materials | **materials** |
| New building choice | blueprint, draft, blueprint draft, unlock | **blueprint**. "Draft" never reaches the player. |
| Permanent bonus | cornerstone, perk, bonus | **cornerstone** |
| Existing buildings | In colony, Buildings, workplaces | **Buildings** |
| The money/goods page | Ledger; and "Your ledger" on the end screen means past runs | **Stores**. Past runs are **Runs**. |
| Pause a building | Pause work here, Paused: nobody works here, Dormant for the season | **Pause** / **Paused** / **Closed for winter** |

### 3. Grouping follows the code, not what the player is doing

The tabs are Colonists · Build · Ledger · Issues · Log · Menu.

- **Build** mixes two jobs: placing new things, and managing what exists. Research is also hidden inside it, behind a "← Buildings" back button.
- **Ledger** mixes gold, cornerstones, goods flows, job staffing and laborer time.
- **Issues** is a tab, but alerts are something you glance at, not a place you go.
- Detail panels open "inside" whatever tab you were on. Opening a settler from Build leaves Build highlighted, and the back button says "← Colonists" ([desktop-detail-colonist.png](ui-audit-2/desktop-detail-colonist.png)).

Proposed grouping, by what the player is trying to do:

| Where | What | Notes |
| --- | --- | --- |
| Top-left | Day · time · season, speed | as now |
| Top bar | Gold, storage, wood, food, meals (+more) | as now, fewer default chips |
| Top-left card | **Charter**: name, bar, requirement chips. **Strain** and **Lost** sit beside the bar as the threat meter | No concern banner, research chip or draft sentence here |
| Right edge (desktop) / above tabs (phone) | **Alerts**: a stack of short pills, at most 4 visible, "+N" for the rest | Replaces the Issues tab and the duplicate banners. Click to go to the fix. |
| Tab: **Settlers** | List / Work grid | Food rules move to Stores |
| Tab: **Build** | Catalog only, grouped, plus Paths | Locked blueprints greyed at the bottom |
| Tab: **Buildings** | Every building you own, problems first, construction on top | Was Build › In colony |
| Tab: **Research** | The research screen | Out of Build. The HUD chip opens it. |
| Tab: **Stores** | Goods (in/out per day, days left), gold, food rules, cornerstones | Ledger minus jobs and laborers. Laborer time moves to the Work grid header. |
| Tab: **Log**, **Menu** | as now | |

That's seven tabs, but they're seven single-purpose places instead of six mixed ones. If seven is too many on a phone, Log can fold into Menu.

### 4. Copy over-explains

Copy is mostly full sentences where a label would do. Examples, with proposed replacements:

| Where | Now | Proposed |
| --- | --- | --- |
| Charter panel | Both of this charter's blueprint drafts are earned · the next comes with the next charter | *(remove; ticks on the bar show it)* |
| Charter panel | Next blueprint draft at ⅔ of the charter | Next blueprint at ⅔ |
| Work hint (×3) | Tap to change: 1 first, 4 last, blank never. The number under each cell is their skill. | *(once, as a small legend: `1 first · 4 last · – never`)* |
| Work grid | Tap a cell: 1 first, 4 last, blank never. ♥ loves it, × hates it. Number under the cell: skill. With nothing on their list, settlers haul. | `1 first · 4 last · – never · ♥ loves · × hates` |
| Ledger | The last 24 hours, scaled to a full day. | *(remove; show "/day")* |
| Ledger | Laborers are busy most of the day. Taking one for a job will slow hauling and building. | Laborers 76% busy |
| Ledger jobs | 0/2 working · best free hand: Mirabel (foraging 3) | 0/2 · Mirabel fits |
| Building | Workshop buffers · 0/24 in · 8/15 out | Input 0/24 · Output 8/15 |
| Building | ⚒ 1 laborers free · keep hands for hauling. | 1 laborer free |
| Building | 1 woodcutter | *(remove; meaning unclear)* |
| Building | Pause work here | Pause |
| Site | 4.7 of 5 builder-hours. Laborers will get to it. | Building · 94% |
| Settler | 50 + 0 − 17 − 1 → heading to 32 | → 32 |
| Settler | Comforts 2/5 · wear eased 20%: ✗ a cosy cottage ✓ fun this week … | Comforts 2/5 *(chips below)* |
| Settler | Grumbling: working slower, and dragging housemates and coworkers down. | Grumbling · works slower |
| Settler | No coat · collects one in winter Coat supply → | No coat |
| Recruit | Colony can support this · +4 mood when met; −2 if unmet (up to −6 later). | *(tooltip only)* |
| Research | Staff the research desk to study. | *(remove; the desk alert covers it)* |
| Research | What next for the scholar? / Choose research | Research |
| Charter offer | Complete three charters to establish your town. Each pays 30 gold, eases strain 30% and brings a cornerstone. | Reward: 30 gold · strain −30% · a cornerstone |
| Charter req | 20 fine materials made · ✓ woodcutter makes them | 20 materials · ✓ woodcutter |
| Strain card | Every settler's mood drops by the strain. It rises a little each day, faster in a bigger colony and later in the run. It eases when a charter is finished (by 30%). | Strain 2 · +0.2/day. Lowers everyone's mood. Charters cut it 30%. |
| Event option | Host it (8 meals, 5 drinks) **plus** the pills 13/8, 0/5 | Host it *(pills only)* |
| Event option | Short: The couple elopes instead (−8 mood for 2 days). | Not enough: they elope (−8 mood, 2d) |
| Construction | Cancel and return materials | Cancel |
| Pavilion | Tap again: everything goes back to storage | Tap again to empty |
| Blueprint | Reroll for 10 gold · +10 gold per reroll. | Reroll · 10 gold |
| Help (recipes) | Workers try enabled recipes in priority order when a complete batch is possible. Use ↑/↓ to reorder; stars show efficiency. Switch a recipe off to reserve its ingredients. | ↑↓ order · ★ efficiency · ☐ off |
| Errand | About 6 hours of work, faster with cooking skill. 12 hours before it goes wrong. | 6h work · 12h left · cooking helps |
| Resume | Day 13 · 5 settlers · mood 56 · strain 2 / Charter 2 of 3: Daily bread, … | *(keep the numbers, drop the second sentence)* |

Content data runs long too: 7 building blurbs and 6 charter or research descriptions are over 120 characters. The worst, the Crown's Hall blurb, carries rules ("only colonists at mood 55 or more will haul…") that belong in the requirement chips. Proposed rule: a blurb is one line of flavor (≤ 80 chars), and mechanics go into chips or numbers.

## Surface by surface

**HUD.** Speed, clock and resources are good. The charter card is the problem. It holds the charter, a draft sentence, a research chip, the top concern, strain, lost pips and the tour checklist, so it's the busiest block on screen. Strip it down to the goal and the threat. "LOST ○○○○○○" reads as a mystery until hovered; use a small "0/6 lost" label.

**Alerts.** Drop the Issues tab and the in-panel concern banners for a persistent pill stack, the way RimWorld does it. Each pill is an icon, 2–4 words and a count: `⚠ No table · 4`, `🍲 Raw food · 3`, `📚 Desk empty`. Tapping one opens the fix (the existing `fixDestination` already does this). Hovering or long-pressing shows who is affected. Retitle the advisor's alerts to state-words: "Ate without a table" → "No table", "Nobody at the research desk" → "Desk empty", "Eating more than we gather" → "Food falling", "Burning more wood than we chop" → "Wood falling", "Don't care for smoked fish" → "Dislike smoked fish", "Laborers with time to spare" → *(drop; it's advice, not a problem)*.

**Settler list.** Good: avatars, mood bar, trend. The stats row (`👤4 🛏6 📦1 ☺52`) has no labels and no tooltips on touch. Put the "Reset work" button in the Work view only. Filters and sort take two dropdowns for 4–8 people; use a single filter row of chips that appear only when something matches (Ill · Hungry · No bed).

**Settler detail.** Order it: header (name, doing, mood) → **one** problem line with its fix → Work row → Wants → Thoughts (the one list, with a total) → Skills, Traits and Relationships folded. Remove the Good things/Gripes/Frontier wear bars and the arithmetic line, because the thought list already says the same thing. The action-button row (View construction → · Staff Research desk → · Mill → · Home → · Work ↓) is five unrelated links; keep the fix and the workplace.

**Building detail.** Lead with status (working / no workers / no input X), then workers, then recipes, then storage or buffers folded. Workplaces and storage both show a "Priority High/Medium/Low" control, but they mean different things: on a workplace it decides which building settlers pick first when choosing where to work, and on storage it decides where goods are hauled first. Label them **Staff first** and **Fill first**.

**Build catalog.** Clean. "Unlocks & missing blueprints" should be visible greyed cards at the end of each group, not a hidden list. Against the Storm shows locked things dimmed.

**Decisions.** The cards are the strongest part of the UI. Trim the ledes (see the table). Recruit cards are good. The arrival card repeats the work grid hint; use the legend.

**Trade.** Good layout. "SELL up to 20 each" and the `📦0 🐫4` subline need labels or tooltips that work on touch. The bottom has both a "Trade" button and a "Done" button; make it "Trade" and "Leave".

**Log.** Fine. Should be the place for one-off events, so toasts and the log carry those, never the alert stack.

## Feel

These are small things that make it pleasant:

- **Placing a building:** a soft drop and settle tween (~150 ms) and a dust puff when it lands; same when construction finishes.
- **Assigning someone:** the avatar slides into the slot, not a full re-render.
- **Panel open and close:** slide 150 ms, ease-out. Today the sheet swaps instantly.
- **Alerts:** fade in. Repeats bump a count instead of stacking. Nothing flashes unless it's urgent (someone may leave, someone may die).
- **Hover, press and disabled states** on every button. Disabled buttons say why in ≤ 4 words ("Needs 12 wood").
- **"Ⅱ Paused ·" prefix** on every modal eyebrow is noise. Paused is already shown by the speed control; use a dimmed map instead.
- **Mood colours:** keep the ▲▼ trend arrows. Add a face glyph so it isn't colour-only.

## Plan

1. **Words** (low risk, one PR): glossary pass across `ui.ts`, `advisor.ts`, `status.ts`, `navigation.ts` and content text; the copy table above; one work legend; shorter blurbs. No layout changes.
2. **Remove duplicates:** concern banners out of the charter card and Settlers list; one thought list on the settler page; research chip only on the HUD.
3. **Regroup:** Alerts stack replaces the Issues tab; split Build into Build and Buildings; Research gets its own tab; Ledger becomes Stores and loses jobs and laborers; detail panels highlight their own tab.
4. **Feel:** panel slide, placement tween, assign animation, consistent button states, quieter modal eyebrow.

Each step keeps the existing browser checks (`npm run test:ui*`) green, updating selectors and copy assertions where the copy changes.

## Decisions for you

- **Person name:** settler, villager or colonist? (This audit assumes settler.)
- **Tabs:** seven tabs (Settlers, Build, Buildings, Research, Stores, Log, Menu), or keep fewer by folding Log into Menu?
- **Alerts:** a persistent stack on the map (RimWorld style), or keep a tab and only remove the duplicates?

## What shipped

1. **Words.** Settler everywhere; Stores, materials, blueprint, Closed this season. Shorter blurbs, charter text, help cards and buttons.
2. **Duplicates.** The settler page has one mood list (worst first, strain as a row) and one alert with its fix. The charter card no longer repeats the top alert or the research chip. Research fixes say what to study ("Study Cookery").
3. **Grouping.** Seven tabs: Settlers, Build, Buildings, Research, Stores, Log, Menu. Alerts sit on the map as short pills with faces; hover shows the evidence and the fix, a tap goes there. Buildings and Settlers filter with chips that only appear when something matches. Food rules live in Stores; the laborer breakdown sits under the work grid.
4. **Feel.** The panel slides in, a view change fades, new alerts pop in, popups fade in, the placed toast rises, a newly assigned settler glows once, buttons press down. No "Ⅱ Paused ·" prefix on popups. All motion is off under reduced motion or the calm setting.

Not done from the mockups: the Stores goods table (Have · Per day · Lasts). The account cards already show the same numbers.
