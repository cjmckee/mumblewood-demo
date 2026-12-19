// Compare two persona result files (dist/personas/*.json) map by map, and say whether each difference is bigger than
// chance. The game is chaotic: a small change (when the foreman runs, one charter's amount) reshuffles which maps are
// won, so on 120 maps a win rate moves by ±6 points from noise alone. Pairing runs on the same seed and reporting a
// standard error keeps that noise from being read as an effect.
//
//   npx tsx tools/compare-runs.ts dist/personas/A.json dist/personas/B.json [persona,...]
//
// For each persona on the same seeds in both files: win rate in A and B, the difference with its paired standard error
// (from the maps that flipped: sqrt(flips) / n), the maps won only in A or only in B, and the same for the day-30
// progress score (paired differences). |diff| over 2 standard errors is marked *.
import { readFileSync } from 'node:fs';

type Run = { persona: string; seed: number; status: string; p30: number };
const [fa, fb, only] = process.argv.slice(2);
if (!fa || !fb) throw new Error('usage: compare-runs.ts A.json B.json [persona,...]');
const load = (f: string) => (JSON.parse(readFileSync(f, 'utf8')) as { results: Run[] }).results;
const A = load(fa), B = load(fb);
const ids = only ? only.split(',') : [...new Set(A.map(r => r.persona))].filter(id => B.some(r => r.persona === id));

export function compare(a: Run[], b: Run[]) {
  const bySeed = new Map(b.map(r => [r.seed, r]));
  const pairs = a.filter(r => bySeed.has(r.seed)).map(r => [r, bySeed.get(r.seed)!] as const);
  const n = pairs.length;
  const won = (r: Run) => r.status === 'won';
  const onlyA = pairs.filter(([x, y]) => won(x) && !won(y)).length, onlyB = pairs.filter(([x, y]) => !won(x) && won(y)).length;
  const winA = pairs.filter(([x]) => won(x)).length / n, winB = pairs.filter(([, y]) => won(y)).length / n;
  const d = pairs.map(([x, y]) => y.p30 - x.p30), mean = d.reduce((s, v) => s + v, 0) / n;
  const sd = Math.sqrt(d.reduce((s, v) => s + (v - mean) ** 2, 0) / Math.max(1, n - 1));
  return {
    n, winA, winB, winDiff: winB - winA, winSE: Math.sqrt(onlyA + onlyB) / n, onlyA, onlyB,
    p30A: pairs.reduce((s, [x]) => s + x.p30, 0) / n, p30B: pairs.reduce((s, [, y]) => s + y.p30, 0) / n, p30Diff: mean, p30SE: sd / Math.sqrt(n),
  };
}

const pct = (x: number) => `${(100 * x).toFixed(0)}%`;
const sig = (diff: number, se: number) => (Math.abs(diff) > 2 * se ? '*' : ' ');
console.log('persona         \tmaps\twin A\twin B\tdiff ± se\tonly A\tonly B\tp30 A\tp30 B\tdiff ± se');
for (const id of ids) {
  const c = compare(A.filter(r => r.persona === id), B.filter(r => r.persona === id));
  if (!c.n) continue;
  console.log(`${id.padEnd(16)}\t${c.n}\t${pct(c.winA)}\t${pct(c.winB)}\t${c.winDiff >= 0 ? '+' : ''}${(100 * c.winDiff).toFixed(1)} ± ${(100 * c.winSE).toFixed(1)}${sig(c.winDiff, c.winSE)}\t${c.onlyA}\t${c.onlyB}\t${c.p30A.toFixed(2)}\t${c.p30B.toFixed(2)}\t${c.p30Diff >= 0 ? '+' : ''}${c.p30Diff.toFixed(2)} ± ${c.p30SE.toFixed(2)}${sig(c.p30Diff, c.p30SE)}`);
}
console.log('\n* the difference is more than twice its standard error');
