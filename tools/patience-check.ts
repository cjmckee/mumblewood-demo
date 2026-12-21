// The Crown's patience (START.patience, docs/pacing-difficulty-plan.md §8): a loss clock that drains each day, comes
// back a little with each third of a charter's work and in full with each charter, costs something for each settler
// lost or charter abandoned, and recalls the colony at 0. Abandoning swaps the charter for another of its rank.
import { createWorld, tick, apply, alive, TICKS_PER_HOUR, World, patiencePerDay, patienceDaysLeft, canAbandon, workProgress, charterDef } from '../src/sim/world';
import { START } from '../src/sim/scenario';
import { autoDecide, autoBuild, BOT } from '../src/sim/autoplayer';

let failed = 0;
const ok = (cond: boolean, what: string) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${what}`); if (!cond) failed++; };
const P = START.patience;
/** run hours, answering cards like the bot but never building: an idle colony */
const idle = (w: World, n: number) => { for (let h = 0; h < n && w.status === 'playing'; h++) for (let t = 0; t < TICKS_PER_HOUR; t++) { tick(w); if (w.decisions.length) autoDecide(w); } };
/** answer cards until a charter is open */
/** answer cards until a charter is open, and make it First planks: a charter of work alone (no head count or beds
 *  already met), so these checks don't hang on which three charters the dice offer */
const pickCharter = (w: World) => {
  for (let h = 0; h < 24 * 4 && !w.charter && w.status === 'playing'; h++) for (let t = 0; t < TICKS_PER_HOUR && !w.charter; t++) {
    tick(w);
    const d = w.decisions[0];
    if (d?.kind === 'charter' && d.tier === 1) { if (!d.options.includes('firstplanks')) d.options[0] = 'firstplanks'; apply(w, { type: 'resolve', option: d.options.indexOf('firstplanks') }); }
    else if (w.decisions.length) autoDecide(w);
  }
  if (w.decisions.length) autoDecide(w);
};

{
  const w = createWorld(1000);
  ok(P.on && w.patience === P.start, `a new colony starts with the Crown's patience at ${P.start}`);
  const before = w.patience!;
  for (let t = 0; t < 24 * TICKS_PER_HOUR; t++) tick(w);
  const spent = before - w.patience!;
  ok(Math.abs(spent - patiencePerDay(w)) < 0.3, `a day costs about ${patiencePerDay(w).toFixed(1)} (${spent.toFixed(2)})`);
  const left = patienceDaysLeft(w)!;
  ok(Math.abs(left - w.patience! / patiencePerDay(w)) < 0.2, `days left reads patience over the daily cost (${left.toFixed(1)} days)`);
}

{
  // a settler who leaves costs patience
  const w = createWorld(1000);
  const c = alive(w)[0];
  const before = w.patience!;
  c.mood = 0; c.moodTarget = 0; c.lowMoodHours = 30;
  for (let h = 0; h < 3 && !c.left; h++) for (let t = 0; t < TICKS_PER_HOUR; t++) { c.mood = 0; c.moodTarget = 0; tick(w); }
  ok(!!c.left, `${c.name} left`);
  ok(before - w.patience! >= P.left - 0.5, `someone leaving costs ${P.left} (${(before - w.patience!).toFixed(1)} in all)`);
}

{
  // each third of a charter's work wins some back; head count and mood aren't work
  const w = createWorld(1000);
  pickCharter(w);
  const id = w.charter!;
  ok(!!id, `a charter is picked (${id})`);
  ok(workProgress(w) < 0.34, `the head count already met doesn't count as work (${workProgress(w).toFixed(2)})`);
  const def = charterDef(id)!;
  const tally = (def.metric.kind === 'all' ? def.metric.parts : [def.metric]).find(p => p.kind === 'tally');
  if (tally && tally.kind === 'tally') {
    w.patience = 50;
    const how = tally.how, r = tally.resources[0];
    (w.tally![how] as Record<string, number>)[r] = Math.ceil(tally.amount * 0.7);
    for (let t = 0; t < TICKS_PER_HOUR; t++) tick(w);
    const thirds = Math.min(2, Math.floor(3 * workProgress(w)));
    ok(w.patienceThirds === thirds && w.patience! > 50 + thirds * P.third - 1, `${thirds} third(s) of the work: +${thirds * P.third} (patience ${w.patience!.toFixed(1)})`);
  } else ok(true, `(${id} has no tally to fill)`);
}

{
  // the clock ends an idle colony: one that answers its cards but never builds
  const w = createWorld(1000);
  BOT.abandonAfter = 0;
  idle(w, 24 * 40);
  ok(w.status === 'lost' && w.lostTo === 'patience', `an idle colony is recalled (${w.status}, ${w.lostTo}, day ${(w.hour / 24).toFixed(1)})`);
  ok(w.hour / 24 < 30, `and by day 30 (day ${(w.hour / 24).toFixed(1)})`);
}

{
  // finishing a charter fills it back up
  const w = createWorld(1000);
  pickCharter(w);
  w.patience = 30;
  const def = charterDef(w.charter!)!;
  for (const p of def.metric.kind === 'all' ? def.metric.parts : [def.metric]) {
    if (p.kind === 'tally') for (const r of p.resources) (w.tally![p.how] as Record<string, number>)[r] = p.amount;
  }
  for (const c of alive(w)) { c.mood = 80; c.moodTarget = 80; }
  w.moodLog = Array(24).fill(80); w.charterHolds = Array(4).fill(99);
  const done = w.chartersDone.length;
  for (let h = 0; h < 30 && w.chartersDone.length === done; h++) for (let t = 0; t < TICKS_PER_HOUR; t++) { for (const c of alive(w)) { c.mood = 80; c.moodTarget = 80; } tick(w); }
  ok(w.chartersDone.length > done, `the charter is finished (${def.id})`);
  ok(P.charter < 100 || w.patience! > 95, `a finished charter fills patience back up (${w.patience!.toFixed(1)})`);
}

{
  // abandoning: refused with nothing open, then it costs patience and brings another charter of the same rank
  const w = createWorld(1000);
  ok(apply(w, { type: 'abandonCharter' }) !== null, 'nothing to abandon before a charter is picked');
  pickCharter(w);
  const was = w.charter!, tier = w.charterTier;
  w.draftMarks = 1;
  const before = w.patience!, cards = w.decisions.length;
  ok(canAbandon(w) === null && apply(w, { type: 'abandonCharter' }) === null, `${was} is abandoned`);
  ok(Math.abs(before - w.patience! - P.abandon) < 0.01, `it costs ${P.abandon} patience`);
  const offer = w.decisions[0];
  ok(!w.charter && offer?.kind === 'charter' && offer.tier === tier && !offer.options.includes(was), `a new charter offer of the same rank, without ${was} (${offer?.kind === 'charter' ? offer.options : '-'})`);
  ok(w.decisions.length === cards + 1, 'one card: the offer');
  apply(w, { type: 'resolve', option: 0 });
  ok(!!w.charter && w.charter !== was, `the swap is picked (${w.charter})`);
  ok(w.draftMarks === 1 && !w.decisions.some(d => d.kind === 'blueprint'), 'a swapped charter keeps the thirds already paid and brings no free draft');
  w.patience = P.abandon;
  ok(canAbandon(w) !== null && apply(w, { type: 'abandonCharter' }) !== null, 'refused when the Crown couldn\u2019t stand the cost');
}

{
  // the foreman never abandons, and a save from before the clock has none
  const w = createWorld(1000);
  apply(w, { type: 'foreman', on: true });
  pickCharter(w);
  const id = w.charter;
  w.patience = 90;
  idle(w, 24 * 12);
  ok(!w.abandoned?.length, `the foreman doesn't give up a charter (${id}${w.abandoned?.length ? `, abandoned ${w.abandoned}` : ''})`);
  const old = createWorld(1000); delete old.patience;
  idle(old, 24 * 40);
  ok(old.lostTo !== 'patience' && old.patience == null, `a save without patience never runs out of it (${old.status})`);
}

{
  // the bot's abandon habit (off by default): a charter with no progress for BOT.abandonAfter days, below the finale
  const w = createWorld(1000);
  pickCharter(w);
  const was = w.charter;
  BOT.abandonAfter = 2;
  for (let h = 0; h < 24 * 4 && !w.abandoned?.length; h++) { idle(w, 1); w.patience = 90; autoBuild(w); }
  ok(!!w.abandoned?.includes(was!), `with BOT.abandonAfter, a stalled ${was} is given up (${w.abandoned})`);
  BOT.abandonAfter = 0;
}

if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log('patience: clock, refills, costs, recall, abandoning and old saves passed');
