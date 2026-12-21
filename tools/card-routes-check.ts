// The blueprint card's route notes and the bot's measured event answers.
// - draftLeadsTo: every blueprint the charter's cheapest route waits on (draftLinks, which the offer guarantees and the
//   bot takes) shows a "The charter needs it" line naming the goal it opens.
// - finalePlan: the card's "Toward the finale" plan is the bot's win plan less the homes and tavern it adds, and names a
//   finale meal and drink.
// - events: the bot slips the inspector gold when it has it, lets a blight run, leaves the purse, stays in from frogs.
// Usage: npx tsx tools/card-routes-check.ts
import { createWorld, apply, tick, TICKS_PER_HOUR, World, FEAST_MEALS, FEAST_DRINKS } from '../src/sim/world';
import { draftLinks, draftLeadsTo, finalePlan } from '../src/sim/charterplan';
import { autoDecide, autoBuild, winPlan, TRACE } from '../src/sim/autoplayer';
import { BUILDINGS, EVENTS } from '../src/sim/content';
import { START } from '../src/sim/scenario';
// this check needs drafts that wait on a missing link, which come up across many maps and the whole content library
Object.assign(START.core, { mapSeed: null, off: { ...START.core.off, buildings: [], charters: [] } });

let failed = 0;
const check = (ok: boolean, what: string) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };

// play the expert into charter 2 on a few maps, checking the notes against the bot's own plan as it goes
let linkSeen = 0, linkShown = 0, plans = 0, planOk = 0, subset = 0;
for (const seed of [7919, 15838, 23757, 31676]) {
  const w: World = createWorld(seed); apply(w, { type: 'foreman', on: true });
  for (let h = 0; h < 24 * 16 && w.status === 'playing'; h++) {
    autoDecide(w); for (let t = 0; t < TICKS_PER_HOUR; t++) { tick(w); autoDecide(w); } autoBuild(w);
    if (h % 12 || !w.charter) continue;
    for (const id of draftLinks(w)) { linkSeen++; if (draftLeadsTo(w, id).length) linkShown++; }
    const plan = finalePlan(w), bot = winPlan(w);
    plans++;
    if (plan.meal && plan.drink && FEAST_MEALS.includes(plan.meal) && FEAST_DRINKS.includes(plan.drink) && plan.need.every(id => !w.owned.includes(id))) planOk++;
    if (plan.need.every(id => bot.need.includes(id)) && bot.need.every(id => plan.need.includes(id) || id === 'cottage' || id === 'tavern')) subset++;
  }
  // nothing owned or unbuildable is ever said to be needed
  const notes = BUILDINGS.filter(b => b.draftable).flatMap(b => draftLeadsTo(w, b.id).map(t => ({ id: b.id, t })));
  check(notes.every(n => !w.owned.includes(n.id)), `seed ${seed}: no owned blueprint is said to be needed (${notes.length} notes at the end)`);
}
check(linkSeen > 0 && linkShown === linkSeen, `every missing link the draft guarantees shows what it opens (${linkShown}/${linkSeen})`);
check(plans > 0 && planOk === plans, `the finale plan names a feast meal and drink and only unowned blueprints (${planOk}/${plans})`);
check(subset === plans, `the card's finale plan is the bot's win plan, less the homes and tavern (${subset}/${plans})`);

// events: the measured answers (tools/option-value.ts), read from the bot's decision note
const chosen = (id: string, setup: (w: World) => void) => {
  const w = createWorld(42); setup(w);
  TRACE.on = true; TRACE.notes = [];
  w.decisions = [{ kind: 'event', eventId: id }];
  autoDecide(w, 'greedy', () => 0.5);
  TRACE.on = false;
  const n = TRACE.notes.find(x => x.title.startsWith('Event'));
  return EVENTS.find(e => e.id === id)!.options.findIndex(o => o.label === n?.chosen);
};
check(chosen('inspector', w => { w.gold = 40; }) === 1, 'the inspector gets gold when there is gold to give');
check(chosen('purse', () => {}) === 1, 'the purse goes back to the waystone');
check(chosen('blight', () => {}) === 1, 'the blight is left to run');
check(chosen('frogs', () => {}) === 1, 'everyone stays in from the frogs');
check(chosen('taxman', w => { w.gold = 40; }) === 0, 'the levy is still paid when there is gold');

console.log(failed ? `${failed} failed` : 'card routes: all checks passed');
process.exit(failed ? 1 : 0);
