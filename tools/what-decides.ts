// What decides a run: for one persona, which events by day 15 and which state at days 5, 10 and 15 go with a win.
//
//   npx tsx tools/what-decides.ts expert-foreman 240 [procs]
//
// Each run records the events that fired by day 15 and a snapshot at days 5, 10 and 15 (people, ill, mood, lost,
// buildings, patience, charters, wood, all goods). The report gives, per event, the win rate with and without it (z is
// the difference over its standard error), and per measure the win rate in its low, middle and high third. An event's
// link can be a side effect of who gets it: a storehouse fire needs a storehouse, so it comes to colonies already ahead.
import { spawn } from 'node:child_process';
import { PERSONAS, play } from './personas';
import { alive, type World } from '../src/sim/world';

type Snap = Record<'pop' | 'ill' | 'mood' | 'lost' | 'built' | 'patience' | 'charters' | 'wood' | 'goods', number> & { charter: string | null };
type Trace = { seed: number; status: string; lostTo?: string; events: Record<string, number>; snap: Record<number, Snap> };
const AT = [5, 10, 15];

function trace(persona: string, seed: number): Trace {
  const p = PERSONAS.find(x => x.id === persona);
  if (!p) throw new Error(`no persona ${persona}`);
  const events: Record<string, number> = {}, seen: Record<string, number> = {}, snap: Record<number, Snap> = {};
  const r = play(p, seed, 45, (w: World) => {
    for (const [id, h] of Object.entries(w.story?.last ?? {})) if (seen[id] !== h) { seen[id] = h; if (h <= 15 * 24) events[id] = (events[id] ?? 0) + 1; }
    for (const at of AT) if (!snap[at] && w.hour / 24 >= at) {
      const a = alive(w);
      snap[at] = {
        pop: a.length, ill: a.filter(c => c.illness).length, mood: Math.round(a.reduce((s, c) => s + c.mood, 0) / Math.max(1, a.length)),
        lost: w.stats.deaths + w.stats.departures, built: w.buildings.filter(b => b.built).length, patience: Math.round(w.patience ?? 0),
        charters: w.chartersDone.length, charter: w.charter, wood: Math.floor(w.res.wood), goods: Math.floor(Object.values(w.res).reduce((s, v) => s + v, 0)),
      };
    }
  });
  return { seed, status: r.status, lostTo: r.lostTo, events, snap };
}

function report(persona: string, runs: Trace[]) {
  const won = (r: Trace) => r.status === 'won';
  const rate = (rs: Trace[]) => rs.filter(won).length / Math.max(1, rs.length);
  const pct = (x: number) => `${(100 * x).toFixed(0)}%`.padStart(5);
  console.log(`${persona}: ${runs.length} runs, ${pct(rate(runs)).trim()} won`);
  console.log('\nevent by day 15     runs   with without  diff     z');
  const ids = [...new Set(runs.flatMap(r => Object.keys(r.events)))];
  const rows = ids.map(id => {
    const a = runs.filter(r => r.events[id]), b = runs.filter(r => !r.events[id]), x = rate(a), y = rate(b);
    return { id, n: a.length, x, y, z: (x - y) / Math.sqrt(x * (1 - x) / a.length + y * (1 - y) / Math.max(1, b.length) || 1) };
  }).filter(r => r.n >= 10).sort((p, q) => p.x - p.y - (q.x - q.y));
  for (const r of rows) console.log(`${r.id.padEnd(18)} ${String(r.n).padStart(5)}  ${pct(r.x)}  ${pct(r.y)}  ${((100 * (r.x - r.y)).toFixed(0)).padStart(4)}  ${r.z.toFixed(1).padStart(5)}`);
  for (const at of AT) {
    console.log(`\nday ${at}: win rate in the low, middle and high third of each measure (and each third's range)`);
    for (const k of ['pop', 'ill', 'mood', 'lost', 'built', 'patience', 'charters', 'wood', 'goods'] as const) {
      const xs = runs.filter(r => r.snap[at]).map(r => ({ v: r.snap[at][k], won: won(r) })).sort((a, b) => a.v - b.v);
      const thirds = [0, 1, 2].map(i => xs.slice(Math.floor((i * xs.length) / 3), Math.floor(((i + 1) * xs.length) / 3)));
      console.log(`  ${k.padEnd(9)} ${thirds.map(t => pct(t.filter(x => x.won).length / Math.max(1, t.length))).join(' ')}   ${thirds.map(t => `${t[0]?.v}–${t.at(-1)?.v}`).join(' | ')}`);
    }
    const by: Record<string, Trace[]> = {};
    for (const r of runs) if (r.snap[at]) (by[`${r.snap[at].charters} done, on ${r.snap[at].charter}`] ??= []).push(r);
    console.log('  open charter: ' + Object.entries(by).filter(([, v]) => v.length >= 8).sort((a, b) => b[1].length - a[1].length).map(([k, v]) => `${k}: ${v.length} runs, ${pct(rate(v)).trim()}`).join('; '));
  }
  const lostTo: Record<string, number> = {};
  for (const r of runs) if (r.status === 'lost') lostTo[r.lostTo ?? '?'] = (lostTo[r.lostTo ?? '?'] ?? 0) + 1;
  console.log('\nlosses by cause:', lostTo);
}

if (process.argv[2] === 'run') {
  for (const s of process.argv[4].split(',').map(Number)) process.stdout.write(JSON.stringify(trace(process.argv[3], s)) + '\n');
} else main();

async function main() {
  const persona = process.argv[2] ?? 'expert-foreman', n = Number(process.argv[3] ?? 120), procs = Number(process.argv[4] ?? 4);
  const seeds = Array.from({ length: n }, (_, i) => 1000 + i * 7919), chunk = Math.ceil(n / procs);
  const runs: Trace[] = [];
  await Promise.all(Array.from({ length: procs }, (_, k) => new Promise<void>((res, rej) => {
    const mine = seeds.slice(k * chunk, (k + 1) * chunk);
    if (!mine.length) return res();
    const child = spawn(process.execPath, ['--import', 'tsx', 'tools/what-decides.ts', 'run', persona, mine.join(',')], { stdio: ['ignore', 'pipe', 'inherit'] });
    let buf = '';
    child.stdout.on('data', d => (buf += d));
    child.on('close', code => { if (code) return rej(new Error(`worker exited ${code}`)); for (const l of buf.split('\n').filter(Boolean)) runs.push(JSON.parse(l)); res(); });
  })));
  report(persona, runs);
}
