// Decision audit: for every card the player answers (charters, blueprints, cornerstones, events), what each option is
// worth, whether the choice matters at all, and how close each kind of player's pick comes to the best one.
//
// The expert bot plays the main line. At each card it copies the world, takes each option, and plays the copy on with
// the expert bot and the foreman for `horizon` days (0: to the end of the run), `reseeds` times with different dice
// (the same dice for every option, so the options are compared like for like). The score is charters finished plus the
// open charter's share done; a win is 3, a loss costs a whole charter.
//
// It also asks what each player type would pick from the card: the expert (plans the whole run), the card reader (reads
// the charter route tiles and blueprint marks: engaged players) and the headline reader (picks charters by how close
// they already are: casual and novice players). Events and cornerstones are picked by the same rule for all of them.
//
// Per card kind it reports:
//   matters   share of cards where the best and worst option differ by more than twice the dice noise
//   spread    mean gap between the best and worst option (score points: one charter is 1)
//   regret    how much each picker gives up against the best option; 'random' is a careless pick
//   best      share of cards where each picker took the best option
// and per option id (charter, building, cornerstone, event answer) its mean lead over the card's average.
//
// Usage: npx tsx tools/decision-audit.ts [runs=48] [horizon=10] [reseeds=2] [procs=4] [kinds=charter,blueprint,perk,event] [first=0]
//        (seeds 1000 + i·7919 for i from `first`, the persona harness's seeds)
//        npx tsx tools/decision-audit.ts run <seed,seed,...> <horizon> <reseeds> <kinds>   (one worker: JSON lines)
//        npx tsx tools/decision-audit.ts priors <samples.jsonl...>   (the bot's charter track record, BOT.charterPrior)
//        npx tsx tools/decision-audit.ts report <samples.jsonl> [more.jsonl ...]            (report saved samples together)
// Samples are written to dist/audit/<stamp>.jsonl.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { createWorld, tick, apply, TICKS_PER_HOUR, World, Decision, charterProgress, day } from '../src/sim/world';
import { autoDecide, autoBuild, BOT, TRACE } from '../src/sim/autoplayer';
import { EVENTS } from '../src/sim/content';

const MAX_DAYS = 45;
interface Sample {
  seed: number; day: number; kind: string; key: string; options: string[];
  /** option × reseed */
  scores: number[][];
  /** what each player type picks: option index, or -1 (a reroll, or no pick found) */
  picks: Record<string, number>;
}

const EXPERT = { blur: {}, randomize: [], abandonAfter: 0, charterPlan: true, winPlan: true, finaleRoutes: true, effortPick: true };
const PICKERS: Record<string, Partial<typeof BOT>> = {
  expert: EXPERT,
  card: { ...EXPERT, effortPick: true, charterPlan: false, winPlan: true, finaleRoutes: false },
  headline: { ...EXPERT, effortPick: false, charterPlan: false, winPlan: true, finaleRoutes: false },
};

const score = (w: World) => (w.status === 'won' ? 3 : w.chartersDone.length + (charterProgress(w)?.ratio ?? 0) - (w.status === 'lost' ? 1 : 0));
const clone = (w: World): World => JSON.parse(JSON.stringify(w));
const hour = (w: World) => { autoDecide(w); for (let t = 0; t < TICKS_PER_HOUR; t++) { tick(w); autoDecide(w); } autoBuild(w); };

function labelsOf(d: Decision): string[] {
  if (d.kind === 'event') return EVENTS.find(e => e.id === d.eventId)!.options.map(o => o.label);
  if (d.kind === 'charter' || d.kind === 'blueprint' || d.kind === 'perk') return [...d.options];
  return [];
}
const keyOf = (d: Decision) => (d.kind === 'event' ? `event ${d.eventId}` : d.kind === 'charter' ? `charter tier ${d.tier}` : d.kind === 'perk' ? `perk (${d.why ?? 'any'})` : d.kind);

/** the option a player type picks from this card, read from the bot's own explanation of its pick */
function pickOf(w: World, cfg: Partial<typeof BOT>, labels: string[]): number {
  const c = clone(w); c.decisions = [c.decisions[0]];
  Object.assign(BOT, cfg); TRACE.on = true; TRACE.notes = [];
  try { autoDecide(c); } finally { TRACE.on = false; Object.assign(BOT, EXPERT); }
  const n = TRACE.notes.find(x => x.kind === 'decision'); TRACE.notes = [];
  if (!n || n.title === 'Blueprint reroll') return -1;
  return labels.indexOf(n.chosen ?? '');
}

function runSeed(seed: number, horizon: number, reseeds: number, kinds: string[]): Sample[] {
  Object.assign(BOT, EXPERT);
  const w = createWorld(seed); apply(w, { type: 'foreman', on: true });
  const out: Sample[] = [];
  const decide = () => {
    while (w.decisions.length) {
      const d = w.decisions[0];
      const labels = labelsOf(d);
      let expertPick = -1;
      if (kinds.includes(d.kind) && labels.length >= 2) {
        const end = horizon ? w.hour + horizon * 24 : MAX_DAYS * 24 + 6;
        const scores = labels.map((_, i) => Array.from({ length: reseeds }, (_, k) => {
          const c = clone(w);
          apply(c, { type: 'resolve', option: i });
          if (k) c.rngState = (c.rngState ^ Math.imul(k, 0x9e3779b9)) >>> 0;
          while (c.status === 'playing' && c.hour < end) hour(c);
          return +score(c).toFixed(3);
        }));
        const picks = Object.fromEntries(Object.entries(PICKERS).map(([id, cfg]) => [id, pickOf(w, cfg, labels)]));
        out.push({ seed, day: +day(w).toFixed(2), kind: d.kind, key: keyOf(d), options: labels, scores, picks });
        expertPick = picks.expert;
      }
      // the main line goes on with the expert's own choice for this one card; cards it brings on are audited in turn
      if (expertPick >= 0) { apply(w, { type: 'resolve', option: expertPick }); if (w.decisions[0] !== d) continue; }
      const rest = w.decisions.slice(1);
      w.decisions = [d];
      autoDecide(w);
      w.decisions = [...w.decisions, ...rest];
    }
  };
  while (w.status === 'playing' && day(w) <= MAX_DAYS) {
    decide();
    for (let t = 0; t < TICKS_PER_HOUR; t++) { tick(w); if (w.decisions.length) decide(); }
    autoBuild(w);
  }
  return out;
}

// ---------- report ----------
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const f = (x: number, d = 2) => (Number.isFinite(x) ? (x >= 0 ? ' ' : '') + x.toFixed(d) : '  —');
const pct = (x: number) => (Number.isFinite(x) ? `${Math.round(100 * x)}%` : '—');

function report(samples: Sample[]) {
  const kinds = [...new Set(samples.map(s => s.kind))];
  const pickers = Object.keys(PICKERS);
  /** per card: option means, the dice noise of one option's mean, best index */
  const card = (s: Sample) => {
    const m = s.scores.map(r => mean(r.filter(Number.isFinite)));
    const ok = m.map((x, i) => [x, i] as const).filter(([x]) => Number.isFinite(x));
    // pooled within-option sd of one playout, divided by √reseeds: the noise on one option's mean
    const devs = s.scores.flatMap((r, i) => r.filter(Number.isFinite).map(x => x - m[i]));
    const k = s.scores[0].length;
    const sd = k > 1 ? Math.sqrt(devs.reduce((a, b) => a + b * b, 0) / Math.max(1, devs.length - ok.length)) : NaN;
    const best = Math.max(...ok.map(([x]) => x)), worst = Math.min(...ok.map(([x]) => x));
    return { m, ok, best, worst, noise: sd / Math.sqrt(k), avg: mean(ok.map(([x]) => x)) };
  };
  const line = (label: string, ss: Sample[]) => {
    const cs = ss.map(card);
    const spread = mean(cs.map(c => c.best - c.worst));
    const matters = mean(cs.map(c => (Number.isFinite(c.noise) ? Number(c.best - c.worst > 2 * Math.SQRT2 * c.noise) : NaN)).filter(Number.isFinite));
    const noise = mean(cs.map(c => c.noise).filter(Number.isFinite));
    const reg = (p: string) => mean(ss.map((s, i) => (s.picks[p] >= 0 && Number.isFinite(cs[i].m[s.picks[p]]) ? cs[i].best - cs[i].m[s.picks[p]] : NaN)).filter(Number.isFinite));
    const bestShare = (p: string) => mean(ss.map((s, i) => (s.picks[p] >= 0 && Number.isFinite(cs[i].m[s.picks[p]]) ? Number(cs[i].m[s.picks[p]] >= cs[i].best - 1e-9) : NaN)).filter(Number.isFinite));
    const rnd = mean(cs.map(c => c.best - c.avg));
    console.log(`${label.padEnd(30)} ${String(ss.length).padStart(4)}  ${pct(matters).padStart(5)}  ${f(spread)}  ${f(noise)}   ${pickers.map(p => `${f(reg(p))} ${pct(bestShare(p)).padStart(4)}`).join('   ')}   ${f(rnd)}`);
  };
  console.log(`${samples.length} cards from ${new Set(samples.map(s => s.seed)).size} runs; each option played ${samples[0]?.scores[0].length ?? 0}× on`);
  console.log(`${'card'.padEnd(30)} ${'n'.padStart(4)}  ${'matters'.padStart(5)} spread noise   ${pickers.map(p => `${p.padStart(6)} best`).join('   ')}   random`);
  for (const k of kinds) {
    const ss = samples.filter(s => s.kind === k);
    line(k.toUpperCase(), ss);
    const keys = [...new Set(ss.map(s => s.key))].sort((a, b) => ss.filter(s => s.key === b).length - ss.filter(s => s.key === a).length);
    if (keys.length > 1) for (const key of keys) line('  ' + key, ss.filter(s => s.key === key));
  }
  // per option: its mean lead over the card's average wherever it was offered, and how often it was the best
  for (const k of kinds) {
    const ss = samples.filter(s => s.kind === k);
    const lead = new Map<string, { lead: number[]; best: number[]; picked: Record<string, number> }>();
    for (const s of ss) {
      const c = card(s);
      s.options.forEach((o, i) => {
        if (!Number.isFinite(c.m[i])) return;
        const id = k === 'event' ? `${s.key.slice(6)}: ${o}` : o;
        const e = lead.get(id) ?? { lead: [], best: [], picked: {} };
        e.lead.push(c.m[i] - c.avg); e.best.push(Number(c.m[i] >= c.best - 1e-9));
        for (const p of pickers) e.picked[p] = (e.picked[p] ?? 0) + Number(s.picks[p] === i);
        lead.set(id, e);
      });
    }
    console.log(`\n${k}: option${' '.repeat(40)}  n   lead  best   ${pickers.map(p => `${p} picks`).join('  ')}`);
    for (const [id, e] of [...lead].sort((a, b) => mean(b[1].lead) - mean(a[1].lead))) {
      console.log(`  ${id.slice(0, 46).padEnd(46)} ${String(e.lead.length).padStart(4)} ${f(mean(e.lead))} ${pct(mean(e.best)).padStart(5)}   ${pickers.map(p => pct(e.picked[p] / e.lead.length).padStart(p.length + 6)).join('  ')}`);
    }
  }
}

async function main() {
  const runs = Number(process.argv[2] ?? 48), horizon = Number(process.argv[3] ?? 10), reseeds = Number(process.argv[4] ?? 2), procs = Number(process.argv[5] ?? 4);
  const kinds = process.argv[6] ?? 'charter,blueprint,perk,event', first = Number(process.argv[7] ?? 0);
  const seeds = Array.from({ length: runs }, (_, i) => 1000 + (first + i) * 7919);
  // small chunks, so a slow seed doesn't hold a whole worker's share back
  const chunks: number[][] = []; for (let i = 0; i < seeds.length; i += 2) chunks.push(seeds.slice(i, i + 2));
  const samples: Sample[] = [];
  let next = 0, done = 0;
  const worker = async () => {
    while (next < chunks.length) {
      const c = chunks[next++];
      await new Promise<void>((res, rej) => {
        const child = spawn(process.execPath, ['--import', 'tsx', 'tools/decision-audit.ts', 'run', c.join(','), String(horizon), String(reseeds), kinds], { stdio: ['ignore', 'pipe', 'inherit'] });
        let buf = ''; child.stdout.on('data', d => (buf += d));
        child.on('close', code => { if (code) return rej(new Error(`worker exited ${code}`)); for (const l of buf.split('\n').filter(Boolean)) samples.push(JSON.parse(l)); done += c.length; process.stderr.write(`\r${done}/${runs} runs`); res(); });
      });
    }
  };
  await Promise.all(Array.from({ length: procs }, worker));
  process.stderr.write('\n');
  mkdirSync('dist/audit', { recursive: true });
  const file = `dist/audit/${new Date().toISOString().replace(/[:.]/g, '-')}.jsonl`;
  writeFileSync(file, samples.map(s => JSON.stringify(s)).join('\n') + '\n');
  console.log(`samples: ${file} (horizon ${horizon ? horizon + ' days' : 'to the end of the run'})`);
  report(samples);
}

if (process.argv[2] === 'run') {
  const [seeds, horizon, reseeds, kinds] = process.argv.slice(3);
  for (const seed of seeds.split(',').map(Number)) for (const s of runSeed(seed, Number(horizon), Number(reseeds), kinds.split(','))) process.stdout.write(JSON.stringify(s) + '\n');
} else if (process.argv[2] === 'priors') {
  // the bot's charter track record (BOT.charterPrior): each charter's mean lead over its card's average, in charters
  // finished, from audits played to the end of the run
  const samples: Sample[] = process.argv.slice(3).flatMap(file => readFileSync(file, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l))).filter((s: Sample) => s.kind === 'charter');
  const lead = new Map<string, number[]>();
  for (const s of samples) {
    const m = s.scores.map(r => r.reduce((a, b) => a + b, 0) / r.length), avg = m.reduce((a, b) => a + b, 0) / m.length;
    s.options.forEach((id, i) => lead.set(id, [...(lead.get(id) ?? []), m[i] - avg]));
  }
  const out = Object.fromEntries([...lead].map(([id, xs]) => [id, +(xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(2)]).sort((a, b) => (b[1] as number) - (a[1] as number)));
  console.log(`${samples.length} charter cards; paste into BOT.charterPrior:\n${JSON.stringify(out)}`);
} else if (process.argv[2] === 'report') {
  report(process.argv.slice(3).flatMap(file => readFileSync(file, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l))));
} else main().catch(e => { console.error(e); process.exit(1); });
