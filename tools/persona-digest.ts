// A persona run in a few lines, small enough to paste: per persona the summary and one letter per map, in seed order
// (W won, L lost, T still going), so two runs on the same maps can be compared pairwise from the text alone.
//
//   npx tsx tools/persona-digest.ts dist/personas/<stamp>.json            # print the digest
//   npx tsx tools/persona-digest.ts compare a.digest b.digest             # paired win difference per persona
import { readFileSync } from 'node:fs';

interface Row { persona: string; seed: number; status: string; day: number; deaths: number; departures: number; cards?: number; charterDays: number[] }

if (process.argv[2] === 'compare') {
  const read = (f: string) => Object.fromEntries(readFileSync(f, 'utf8').split('\n').filter(l => l.startsWith('runs ')).map(l => { const [, id, s] = l.split(' '); return [id, s]; }));
  const a = read(process.argv[3]), b = read(process.argv[4]);
  console.log('persona         \tmaps\twin A\twin B\tdiff ± se');
  for (const id of Object.keys(a)) {
    if (!b[id]) continue;
    const n = Math.min(a[id].length, b[id].length);
    const d = Array.from({ length: n }, (_, i) => Number(b[id][i] === 'W') - Number(a[id][i] === 'W'));
    const mean = d.reduce((x, y) => x + y, 0) / n, sd = Math.sqrt(d.reduce((x, y) => x + (y - mean) ** 2, 0) / (n - 1));
    const wa = [...a[id].slice(0, n)].filter(c => c === 'W').length / n, wb = [...b[id].slice(0, n)].filter(c => c === 'W').length / n;
    const se = sd / Math.sqrt(n);
    console.log(`${id.padEnd(16)}\t${n}\t${Math.round(wa * 100)}%\t${Math.round(wb * 100)}%\t${(mean * 100 >= 0 ? '+' : '') + (mean * 100).toFixed(1)} ± ${(se * 100).toFixed(1)}${Math.abs(mean) > 2 * se ? '*' : ''}`);
  }
} else {
  const rows: Row[] = JSON.parse(readFileSync(process.argv[2], 'utf8')).results;
  const ids = [...new Set(rows.map(r => r.persona))];
  for (const id of ids) {
    const R = rows.filter(r => r.persona === id).sort((x, y) => x.seed - y.seed);
    const n = R.length, avg = (f: (r: Row) => number) => (R.reduce((s, r) => s + f(r), 0) / n).toFixed(2);
    const wins = R.filter(r => r.status === 'won');
    const winDay = wins.map(r => r.day).sort((x, y) => x - y)[wins.length >> 1];
    console.log(`sum ${id} win ${Math.round(100 * wins.length / n)}% lost ${Math.round(100 * R.filter(r => r.status === 'lost').length / n)}% winDay ${winDay?.toFixed(1)} deaths ${avg(r => r.deaths)} left ${avg(r => r.departures)} cards ${avg(r => r.cards ?? 0)} n ${n}`);
    console.log(`runs ${id} ${R.map(r => (r.status === 'won' ? 'W' : r.status === 'lost' ? 'L' : 'T')).join('')}`);
  }
}
