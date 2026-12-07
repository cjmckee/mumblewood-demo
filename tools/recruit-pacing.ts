// Recruit pacing: when each stage's colony cap (START.popTargets) is reached, against how long that stage's charter runs.
// A stage starts at day 1 (stage 1) or when the previous charter is finished, and ends when its own charter is.
// Usage: npx tsx tools/recruit-pacing.ts [runs=20] [maxDays=80]   knobs: RECRUIT_JSON='{"spring":1,...}' FIRST_RECRUIT=3
import { createWorld, tick, day, alive, TICKS_PER_HOUR, World, popTarget } from '../src/sim/world';
import { autoDecide, autoBuild } from '../src/sim/autoplayer';
import { START } from '../src/sim/scenario';
if (process.env.FIRST_RECRUIT) START.firstRecruitDay = Number(process.env.FIRST_RECRUIT);
if (process.env.RECRUIT_JSON) Object.assign(START.seasons.recruitEvery, JSON.parse(process.env.RECRUIT_JSON));
const runs = Number(process.argv[2] ?? 20), maxDays = Number(process.argv[3] ?? 80);
type Stage = { start: number; cap: number; capDay: number | null; end: number | null; offers: number; joins: number };
const all: Stage[][] = [];
const med = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : NaN; };
let wins = 0; const winDays: number[] = [];
for (let i = 0; i < runs; i++) {
  const seed = 1000 + (i + Number(process.env.SEED_FROM ?? 0)) * 7919, w: World = createWorld(seed);
  let r = seed; const rand = () => ((r = (r * 1103515245 + 12345) >>> 0) / 4294967296);
  const stages: Stage[] = [{ start: 1, cap: popTarget(w), capDay: null, end: null, offers: 0, joins: 0 }];
  let done = 0, pop = alive(w).length, recruitOpen = false;
  const watch = () => {
    const s = stages[stages.length - 1];
    const open = w.decisions.some(d => d.kind === 'recruit'); if (open && !recruitOpen) s.offers++; recruitOpen = open;
    const n = alive(w).length; if (n > pop) s.joins += n - pop; pop = n;
    if (s.capDay == null && n >= popTarget(w)) s.capDay = day(w);
    if (w.chartersDone.length > done) { done = w.chartersDone.length; s.end = day(w); if (done < 3) stages.push({ start: day(w), cap: 0, capDay: null, end: null, offers: 0, joins: 0 }); }
    const cur = stages[stages.length - 1]; if (!cur.cap && w.charterTier > done) cur.cap = popTarget(w);
  };
  while (w.status === 'playing' && day(w) <= maxDays) {
    watch(); autoDecide(w, 'greedy', rand); watch();
    for (let t = 0; t < TICKS_PER_HOUR; t++) { tick(w); if (w.decisions.length) { watch(); autoDecide(w, 'greedy', rand); } watch(); }
    autoBuild(w);
  }
  if (w.status === 'won') { wins++; winDays.push(day(w)); }
  all.push(stages);
  if (process.env.VERBOSE) console.log(seed, w.status, day(w), stages.map(s => `[${s.start}→cap ${s.cap} @${s.capDay ?? '-'}→end ${s.end ?? '-'} offers ${s.offers} joins ${s.joins}]`).join(' '));
}
console.log(`runs ${runs}, wins ${wins}, median win day ${med(winDays)}`);
for (let k = 0; k < 3; k++) {
  const ss = all.map(a => a[k]).filter(Boolean);
  const ended = ss.filter(s => s.end != null && s.capDay != null);
  // how far through the stage the cap was reached: 0 = at its start, 1 = as the charter finished
  const frac = ended.map(s => (s.capDay! - s.start) / Math.max(1, s.end! - s.start));
  console.log(`stage ${k + 1}: cap ${med(ss.map(s => s.cap))}, starts day ${med(ss.map(s => s.start))}, cap reached day ${med(ss.filter(s => s.capDay != null).map(s => s.capDay!))} (${med(ss.filter(s => s.capDay != null).map(s => s.capDay! - s.start))} days in), charter done day ${med(ss.filter(s => s.end != null).map(s => s.end!))} (${med(ss.filter(s => s.end != null).map(s => s.end! - s.start))} days long), cap at ${Math.round(med(frac) * 100)}% of the stage, never capped ${ss.filter(s => s.capDay == null).length}/${ss.length}, offers ${med(ss.map(s => s.offers))}`);
}
