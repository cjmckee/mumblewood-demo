// The core game (docs/core-game.md): one map, no strain, no research, newcomers without a card, one finale, and the
// content left out never turning up.
import assert from 'node:assert/strict';
import { createWorld, apply, runHours, day, alive, canAbandon, World } from '../src/sim/world';
import { autoDecide, autoBuild } from '../src/sim/autoplayer';
import { START } from '../src/sim/scenario';
import { RESEARCH } from '../src/sim/content';

let failed = 0;
const check = (ok: boolean, label: string) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`); if (!ok) failed++; };
const off = START.core.off;

// one map, whatever the run's seed; the dice still differ
const a = createWorld(11), b = createWorld(9999);
check(START.core.mapSeed != null, 'the game has one map');
check(a.terrain.join() === b.terrain.join() && a.sites.join() === b.sites.join(), 'two seeds give the same terrain and sites');
check(a.colonists.map(c => c.name).join() !== b.colonists.map(c => c.name).join(), 'two seeds give different settlers');
check(a.sites.includes('grove') && a.sites.includes('clay'), 'the map has an apple grove and a clay bank');
const again = createWorld(11);
check(again.colonists.map(c => c.name).join() === a.colonists.map(c => c.name).join() && again.terrain.join() === a.terrain.join(), 'the same seed gives the same run');

// no research: its basic buildings are known from the start, and there's no desk
check(!a.owned.includes('desk'), 'no research desk');
for (const r of RESEARCH.filter(r => !r.branch)) for (const id of r.unlocks) if (!off.buildings.includes(id)) check(a.owned.includes(id), `${id} is known from the start`);

// play a few runs with the bot and watch what turns up
const seen = { events: new Set<string>(), perks: new Set<string>(), charters: new Set<string>(), recruitCards: 0, research: 0, maxStrain: 0, arrivals: 0 };
function play(seed: number): World {
  const w = createWorld(seed); apply(w, { type: 'foreman', on: true });
  const start = alive(w).length;
  while (w.status === 'playing' && day(w) < 40) {
    for (const d of w.decisions) {
      if (d.kind === 'event') seen.events.add(d.eventId);
      if (d.kind === 'perk') d.options.forEach(o => seen.perks.add(o));
      if (d.kind === 'charter') d.options.forEach(o => seen.charters.add(o));
      if (d.kind === 'recruit') seen.recruitCards++;
      if (d.kind === 'research') seen.research++;
    }
    autoDecide(w); runHours(w, 1); autoBuild(w);
    seen.maxStrain = Math.max(seen.maxStrain, w.strain);
    if (alive(w).some(c => c.settling)) for (const c of alive(w).filter(c => c.settling)) apply(w, { type: 'settle', colonist: c.id });
  }
  seen.arrivals += w.colonists.length - start;
  return w;
}
const runs = [1000, 8919, 16838, 24757, 32676, 40595].map(play);
check(seen.maxStrain === 0, 'strain never rises');
check(seen.recruitCards === 0, 'no recruit cards');
check(seen.arrivals > 0, `newcomers still arrive (${seen.arrivals} in ${runs.length} runs)`);
check(seen.research === 0, 'no research cards');
check(![...seen.events].some(id => off.events.includes(id)), `no left-out events (seen: ${[...seen.events].join(', ') || 'none'})`);
check(![...seen.perks].some(id => off.perks.includes(id)), 'no left-out cornerstones');
check(![...seen.charters].some(id => off.charters.includes(id)), 'no left-out charters');
check(!runs.some(w => w.buildings.some(b => off.buildings.includes(b.def))), 'no left-out buildings');

// the finale is the Hall, and there's nothing to swap it for
const finale = runs.find(w => w.charter === 'hall');
if (finale) check(canAbandon(finale) != null, `the Hall can't be abandoned for another finale (${canAbandon(finale)})`);
else console.log('skip no run was on the Hall at day 40');
check(runs.some(w => w.status === 'won' || w.charterTier === 3), 'some run reaches the finale');

console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
