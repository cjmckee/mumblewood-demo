// The end-of-run account (runAccount, plan §10.6): every change to the Crown's patience is noted by cause, so the
// ledger adds up to the meter, and every charter closed is logged with its days and how it ended.
import { createWorld, tick, apply, runAccount, TICKS_PER_HOUR, World } from '../src/sim/world';
import { START } from '../src/sim/scenario';
import { autoDecide, autoBuild } from '../src/sim/autoplayer';

let failed = 0;
const ok = (cond: boolean, what: string) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${what}`); if (!cond) failed++; };
const play = (w: World, hours: number, build = true) => {
  for (let h = 0; h < hours && w.status === 'playing'; h++) {
    for (let t = 0; t < TICKS_PER_HOUR; t++) { tick(w); while (w.decisions.length) autoDecide(w); }
    if (build) autoBuild(w);
  }
};
const sum = (w: World) => Object.values(w.patienceLedger ?? {}).reduce((s, v) => s + (v ?? 0), 0);

for (const seed of [1000, 8919, 16838, 24757]) {
  const w = createWorld(seed);
  apply(w, { type: 'foreman', on: true });
  play(w, 24 * 12);
  ok(Math.abs(START.patience.start + sum(w) - w.patience!) < 1e-6 && Object.keys(w.patienceLedger ?? {}).length >= 2, `seed ${seed}, day 12: the ledger adds up to the meter (${START.patience.start} ${sum(w) >= 0 ? '+' : '−'} ${Math.abs(sum(w)).toFixed(1)} = ${w.patience!.toFixed(1)}, from ${Object.entries(w.patienceLedger ?? {}).map(([k, v]) => `${k} ${v!.toFixed(1)}`).join(', ')})`);
  play(w, 24 * 33);
  const a = runAccount(w);
  ok(Math.abs(START.patience.start + sum(w) - w.patience!) < 1e-6, `seed ${seed} (${w.status}, day ${Math.floor(w.hour / 24)}): the ledger adds up to the meter (${START.patience.start} ${sum(w) >= 0 ? '+' : '−'} ${Math.abs(sum(w)).toFixed(1)} = ${w.patience!.toFixed(1)})`);
  const done = a.charters.filter(c => c.outcome === 'done').map(c => c.id);
  ok(done.join() === w.chartersDone.join() && a.charters.every(c => c.days >= 0), `seed ${seed}: each finished charter is logged in order with its days (${a.charters.map(c => `${c.id} ${c.days}d ${c.outcome}`).join(', ')})`);
  ok((a.flows.find(f => f.cause === 'waiting')?.value ?? 0) < 0, `seed ${seed}: the days passing are the drain`);
}
{
  // an abandoned charter is logged as given up, and its cost noted
  const w = createWorld(1000);
  for (let h = 0; h < 24 * 4 && !w.charter; h++) play(w, 1, false);
  const id = w.charter!;
  play(w, 24, false);
  const before = w.patienceLedger?.abandon ?? 0;
  ok(apply(w, { type: 'abandonCharter' }) === null, `the colony gives up ${id}`);
  const log = w.charterLog ?? [];
  ok(log.at(-1)?.id === id && log.at(-1)?.outcome === 'abandoned' && Math.round(before - (w.patienceLedger?.abandon ?? 0)) === START.patience.abandon,
    `it's logged as given up after ${log.at(-1)?.days} days, and the ledger notes −${START.patience.abandon}`);
}

if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log('\naccount checks passed');
