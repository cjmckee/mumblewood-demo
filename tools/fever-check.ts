// The flu comes as a choice (docs/pacing-difficulty-plan.md §10.5): when the storyteller picks an outbreak, a "cough at
// the gate" card comes first. Food for the road (10 food) means one settler catches it; a bed means 15 gold and two or
// three. The card is never drawn on its own, and every outbreak in a played run comes through it.
import { createWorld, tick, apply, alive, edibleTotal, eventFits, TICKS_PER_HOUR, World } from '../src/sim/world';
import { EVENTS } from '../src/sim/content';
import { autoDecide, autoBuild } from '../src/sim/autoplayer';

let failed = 0;
const ok = (cond: boolean, what: string) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${what}`); if (!cond) failed++; };
const fever = EVENTS.find(e => e.id === 'fever')!;
const ill = (w: World) => alive(w).filter(c => c.illness?.id === 'flu').length;
/** a colony with the fever card in front of it and nothing else waiting */
const atGate = (seed: number) => { const w = createWorld(seed); w.decisions = [{ kind: 'event', eventId: 'fever' }]; return w; };

ok(!!fever && fever.requires === 'outbreak', 'the fever card exists and needs an outbreak');
ok(!eventFits(createWorld(1000), 'outbreak'), 'the storyteller never draws it from the pool');

for (const seed of [1000, 8919, 16838]) {
  const w = atGate(seed), food = edibleTotal(w);
  ok(apply(w, { type: 'resolve', option: 0 }) === null && ill(w) === 1 && Math.round(food - edibleTotal(w)) === 10, `seed ${seed}: food for the road costs 10 food and one settler catches the flu (${ill(w)} ill)`);
  const v = atGate(seed), gold = v.gold;
  apply(v, { type: 'resolve', option: 1 });
  ok(ill(v) >= 2 && ill(v) <= 3 && v.gold === gold + 15, `seed ${seed}: a bed brings 15 gold and two or three catch it (${ill(v)} ill)`);
}
{
  const w = atGate(1000);
  for (const k of Object.keys(w.res) as (keyof typeof w.res)[]) w.res[k] = 0;
  apply(w, { type: 'resolve', option: 0 });
  ok(ill(w) >= 2, `with no food to spare the travellers stay, and ${ill(w)} catch it`);
}
{
  // played runs: every outbreak comes through the card
  let cards = 0, outbreaks = 0;
  for (const seed of [1000, 8919, 16838, 24757, 32676, 40595]) {
    const w = createWorld(seed);
    let last: (typeof w.log)[number] | undefined;
    for (let h = 0; h < 24 * 30 && w.status === 'playing'; h++) {
      for (let t = 0; t < TICKS_PER_HOUR; t++) {
        tick(w);
        while (w.decisions.length) { if (w.decisions[0].kind === 'event' && w.decisions[0].eventId === 'fever') cards++; autoDecide(w); }
      }
      autoBuild(w);
      // the log keeps its last 200 entries: read on from the last one seen
      for (const e of w.log.slice(last ? w.log.indexOf(last) + 1 : 0)) if (/Frontier flu!/.test(e.text)) outbreaks++;
      last = w.log.at(-1);
    }
  }
  ok(cards > 0 && cards === outbreaks, `in six bot runs of 30 days, ${outbreaks} outbreaks came after ${cards} fever cards`);
}

if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log('\nfever checks passed');
