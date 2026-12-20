// Force one charter wherever it's offered, then follow it: the blueprints offered and taken, the buildings finished,
// what was eaten, drunk or made, and the charter's parts day by day. Says whether a charter can be finished by a
// player who follows the card and the draft offers, and where it stalls if not (docs/pacing-difficulty-plan.md §11).
//
//   npx tsx tools/force-charter.ts tasting [maps=120] [procs=4]
//
// The bot (with the game's foreman) plays every other choice. A run is followed until the charter is done, it's given
// up, the colony is lost, or 20 days pass.
import { spawn } from 'node:child_process';
import { createWorld, tick, apply, TICKS_PER_HOUR, day, charterRequirements, World } from '../src/sim/world';
import { autoDecide, autoBuild } from '../src/sim/autoplayer';
import { renownFor } from '../src/sim/content';

interface Trace { seed: number; pickedDay: number; took: number | null; status: string; enjoyed: Record<string, number>; drafted: string[]; offers: number; built: string[]; last: string }

function follow(target: string, seed: number): Trace | null {
  const w: World = createWorld(seed); apply(w, { type: 'foreman', on: true });
  let picked = -1, done: number | null = null, offers = 0;
  const drafted: string[] = [], seen = new Set<number>(), builtDuring: string[] = [];
  const decide = () => {
    for (let guard = 0; guard < 50 && w.decisions.length; guard++) {
      const d = w.decisions[0];
      if (picked < 0 && d.kind === 'charter' && d.options.includes(target)) {
        picked = day(w); apply(w, { type: 'resolve', option: d.options.indexOf(target) });
        for (const b of w.buildings) if (b.built) seen.add(b.uid);
        continue;
      }
      if (d.kind === 'charter-complete' && picked >= 0 && done == null) done = day(w);
      const before = [...w.owned];
      // stop before the next charter offer, so it can be seen
      if (d.kind === 'charter') autoDecide(w); else autoDecide(w, 'greedy', Math.random, 'charter');
      if (picked >= 0 && done == null && d.kind === 'blueprint') { offers++; drafted.push(...w.owned.filter(x => !before.includes(x))); }
      if (w.decisions[0] === d) break;
    }
  };
  let last = '';
  while (w.status === 'playing' && day(w) <= 45 && !(picked >= 0 && (done != null || day(w) > picked + 20))) {
    decide();
    for (let t = 0; t < TICKS_PER_HOUR; t++) { tick(w); decide(); }
    autoBuild(w);
    if (picked < 0) continue;
    for (const b of w.buildings) if (b.built && !seen.has(b.uid)) { seen.add(b.uid); builtDuring.push(b.def); }
    if (w.charter !== target && !w.chartersDone.includes(target)) break; // given up
    if (w.charter === target) last = charterRequirements(w).map(r => r.label).join(' · ');
  }
  if (picked < 0) return null;
  const t = w.tally;
  const enjoyed = Object.fromEntries(Object.entries({ ...(t?.eaten ?? {}), ...(t?.drunk ?? {}) }).filter(([r, n]) => (n ?? 0) > 0 && renownFor(r as never) > 0).map(([r, n]) => [r, Math.floor(n ?? 0)]));
  return { seed, pickedDay: +picked.toFixed(1), took: done != null ? +(done - picked).toFixed(1) : null, status: w.status, enjoyed, drafted, offers, built: builtDuring, last };
}

function report(target: string, runs: Trace[]) {
  const med = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[s.length >> 1] : NaN; };
  const count = (xs: string[]) => Object.entries(xs.reduce((m, x) => ({ ...m, [x]: (m[x] ?? 0) + 1 }), {} as Record<string, number>)).sort((a, b) => b[1] - a[1]);
  const done = runs.filter(r => r.took != null);
  console.log(`${target}: offered and taken on ${runs.length} maps (median day ${med(runs.map(r => r.pickedDay))}); finished ${done.length} (${Math.round((100 * done.length) / Math.max(1, runs.length))}%), median ${med(done.map(r => r.took!))} days`);
  console.log(`  drafted while open (${runs.reduce((n, r) => n + r.offers, 0)} offers): ${count(runs.flatMap(r => r.drafted)).slice(0, 10).map(([k, n]) => `${k} ${n}`).join(', ')}`);
  console.log(`  built while open: ${count(runs.flatMap(r => [...new Set(r.built)])).slice(0, 10).map(([k, n]) => `${k} ${n}`).join(', ')}`);
  console.log(`  renown goods eaten or drunk: ${count(runs.flatMap(r => Object.keys(r.enjoyed))).map(([k, n]) => `${k} in ${n} runs`).join(', ') || 'none'}`);
  console.log(`  where unfinished runs stood: ${count(runs.filter(r => r.took == null).map(r => r.last)).slice(0, 6).map(([k, n]) => `${k} (×${n})`).join(' | ') || '-'}`);
}

if (process.argv[2] === 'run') {
  for (const s of process.argv[4].split(',').map(Number)) { const r = follow(process.argv[3], s); if (r) process.stdout.write(JSON.stringify(r) + '\n'); }
} else main();

async function main() {
  const target = process.argv[2], n = Number(process.argv[3] ?? 120), procs = Number(process.argv[4] ?? 4);
  if (!target) throw new Error('usage: force-charter.ts <charter id> [maps] [procs]');
  const seeds = Array.from({ length: n }, (_, i) => 1000 + i * 7919), chunk = Math.ceil(n / procs);
  const runs: Trace[] = [];
  await Promise.all(Array.from({ length: procs }, (_, k) => new Promise<void>((res, rej) => {
    const mine = seeds.slice(k * chunk, (k + 1) * chunk);
    if (!mine.length) return res();
    const child = spawn(process.execPath, ['--import', 'tsx', 'tools/force-charter.ts', 'run', target, mine.join(',')], { stdio: ['ignore', 'pipe', 'inherit'] });
    let buf = '';
    child.stdout.on('data', d => (buf += d));
    child.on('close', code => { if (code) return rej(new Error(`worker exited ${code}`)); for (const l of buf.split('\n').filter(Boolean)) runs.push(JSON.parse(l)); res(); });
  })));
  report(target, runs);
}
