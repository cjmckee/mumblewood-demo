// Which maps are hard: each map's resource sites and terrain near the hearth, against how far the personas got on it.
// Takes a persona results file (dist/personas/<stamp>.json, from tools/personas.ts) and reports, per feature, how the
// maps with it fared against those without (mean progress score at day 30), plus how many personas won each map.
// Usage: npx tsx tools/map-difficulty.ts dist/personas/<stamp>.json
import { readFileSync } from 'node:fs';
import { createWorld, MAP_SIZE, CENTER, T_TREE, T_BUSH, T_WATER, T_APPLE, T_FLOWERS, T_SOIL, T_CLAY, T_OAK } from '../src/sim/world';
const file = process.argv[2];
const results = JSON.parse(readFileSync(file, 'utf8')).results as { persona: string; seed: number; status: string; p30: number }[];
const seeds = [...new Set(results.map(r => r.seed))];
const NAMES: Record<number, string> = { [T_TREE]: 'trees', [T_BUSH]: 'bushes', [T_WATER]: 'water', [T_APPLE]: 'apples', [T_FLOWERS]: 'flowers', [T_SOIL]: 'soil', [T_CLAY]: 'clay', [T_OAK]: 'oaks' };
type Row = { seed: number; wins: number; p30: number; f: Record<string, number> };
const rows: Row[] = seeds.map(seed => {
  const w = createWorld(seed); const f: Record<string, number> = {};
  for (let x = 0; x < MAP_SIZE; x++) for (let y = 0; y < MAP_SIZE; y++) {
    const v = w.terrain[y * MAP_SIZE + x]; const d = Math.hypot(x + 0.5 - CENTER, y + 0.5 - CENTER);
    if (NAMES[v] && d <= 11) f[NAMES[v]] = (f[NAMES[v]] ?? 0) + 1;
    if (NAMES[v] && d <= 7) f[NAMES[v] + '<7'] = (f[NAMES[v] + '<7'] ?? 0) + 1;
  }
  const rs = results.filter(r => r.seed === seed);
  return { seed, wins: rs.filter(r => r.status === 'won').length, p30: rs.reduce((a, r) => a + r.p30, 0) / rs.length, f };
});
const keys = [...new Set(rows.flatMap(r => Object.keys(r.f)))].sort();
const corr = (xs: number[], ys: number[]) => { const n = xs.length, mx = xs.reduce((a, b) => a + b) / n, my = ys.reduce((a, b) => a + b) / n; let sxy = 0, sxx = 0, syy = 0; for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; syy += (ys[i] - my) ** 2; } return sxy / Math.sqrt(sxx * syy || 1); };
console.log(`${rows.length} maps; personas per map ${results.length / rows.length}`);
console.log('wins per map histogram', Array.from({ length: results.length / rows.length + 1 }, (_, k) => k).map(k => `${k}:${rows.filter(r => r.wins === k).length}`).join(' '));
console.log('feature\tcorr with mean p30\thas it: mean p30 (n) | lacks it: mean p30 (n)');
for (const k of keys) {
  const xs = rows.map(r => r.f[k] ?? 0), ys = rows.map(r => r.p30);
  const has = rows.filter(r => (r.f[k] ?? 0) > 0), lacks = rows.filter(r => !(r.f[k] ?? 0));
  const m = (rs: Row[]) => rs.length ? (rs.reduce((a, r) => a + r.p30, 0) / rs.length).toFixed(2) : '-';
  console.log(`${k}\t${corr(xs, ys).toFixed(2)}\t${m(has)} (${has.length}) | ${m(lacks)} (${lacks.length})`);
}
