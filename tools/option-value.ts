// What each option of a choice is worth, measured: at every card of one kind (event, research, recruit), copy the world,
// take each option, play on with the expert bot and the foreman for a few days, and compare progress. The bot's own
// choices for these cards are hand-written rules; this says which option actually leaves the colony further along, so
// the rules can be checked and the bot kept an honest measuring stick (docs/pacing-difficulty-plan.md §9).
//
// Usage: npx tsx tools/option-value.ts <event|research|recruit|charter|blueprint> [runs=24] [horizonDays=8] [procs=4]
//        npx tsx tools/option-value.ts run <kind> <seed,seed,...> <horizonDays>   (one worker: JSON lines)
import { spawn } from 'node:child_process';
import { createWorld, tick, apply, TICKS_PER_HOUR, World, Decision, charterProgress, day } from '../src/sim/world';
import { autoDecide, autoBuild } from '../src/sim/autoplayer';
import { EVENTS } from '../src/sim/content';

type Kind = 'event' | 'research' | 'recruit' | 'charter' | 'blueprint';
interface Sample { seed: number; day: number; key: string; options: string[]; scores: number[] }

/** progress: charters finished plus the open one's share done; a win is 3, a loss costs a whole charter */
const score = (w: World) => (w.status === 'won' ? 3 : w.chartersDone.length + (charterProgress(w)?.ratio ?? 0) - (w.status === 'lost' ? 1 : 0));
const hour = (w: World) => { autoDecide(w); for (let t = 0; t < TICKS_PER_HOUR; t++) { tick(w); autoDecide(w); } autoBuild(w); };

function optionsOf(w: World, d: Decision): { labels: string[]; values: number[] } {
  if (d.kind === 'event') { const ev = EVENTS.find(e => e.id === d.eventId)!; return { labels: ev.options.map(o => o.label), values: ev.options.map((_, i) => i) }; }
  if (d.kind === 'research' || d.kind === 'charter' || d.kind === 'blueprint') return { labels: [...d.options], values: d.options.map((_, i) => i) };
  if (d.kind === 'recruit') return { labels: [...d.options.map((c, i) => `#${i}${c.fee ? ` (${c.fee} gold)` : ''}`), 'send all away'], values: [...d.options.map((c, i) => ((c.fee ?? 0) > w.gold ? -1 : i)), 99] };
  return { labels: [], values: [] };
}
const keyOf = (d: Decision) => (d.kind === 'event' ? d.eventId : d.kind === 'charter' ? `charter (tier ${d.tier})` : d.kind);

function runSeed(kind: Kind, seed: number, horizon: number, maxDays = 40): Sample[] {
  const w = createWorld(seed); apply(w, { type: 'foreman', on: true });
  const out: Sample[] = [];
  const decide = () => {
    while (w.decisions.length) {
      const d = w.decisions[0];
      if (d.kind === kind) {
        const { labels, values } = optionsOf(w, d);
        const scores = values.map(v => {
          if (v < 0) return NaN;
          const c: World = JSON.parse(JSON.stringify(w));
          apply(c, { type: 'resolve', option: v });
          const end = c.hour + horizon * 24;
          while (c.status === 'playing' && c.hour < end) hour(c);
          return +score(c).toFixed(3);
        });
        // the main line goes on with the bot's own choice
        out.push({ seed, day: Math.floor(day(w)), key: keyOf(d), options: labels, scores });
        autoDecide(w);
        continue;
      }
      autoDecide(w, 'greedy', Math.random, kind);
      if (!w.decisions.length || w.decisions[0].kind !== kind) break;
    }
  };
  while (w.status === 'playing' && day(w) <= maxDays) {
    decide();
    for (let t = 0; t < TICKS_PER_HOUR; t++) { tick(w); decide(); }
    autoBuild(w);
  }
  return out;
}

async function main() {
  const kind = process.argv[2] as Kind;
  const runs = Number(process.argv[3] ?? 24), horizon = Number(process.argv[4] ?? 8), procs = Number(process.argv[5] ?? 4);
  const seeds = Array.from({ length: runs }, (_, i) => 1000 + i * 7919);
  const chunks: number[][] = Array.from({ length: procs }, (_, k) => seeds.filter((_, i) => i % procs === k)).filter(c => c.length);
  const samples: Sample[] = [];
  await Promise.all(chunks.map(c => new Promise<void>((res, rej) => {
    const child = spawn(process.execPath, ['--import', 'tsx', 'tools/option-value.ts', 'run', kind, c.join(','), String(horizon)], { stdio: ['ignore', 'pipe', 'inherit'] });
    let buf = ''; child.stdout.on('data', d => (buf += d));
    child.on('close', code => { if (code) return rej(new Error(`worker exited ${code}`)); for (const l of buf.split('\n').filter(Boolean)) samples.push(JSON.parse(l)); res(); });
  })));
  // per card: how often each option came out best, and its average lead over the card's mean
  const byKey = new Map<string, Sample[]>();
  for (const s of samples) byKey.set(s.key, [...(byKey.get(s.key) ?? []), s]);
  console.log(`${kind}: ${samples.length} cards over ${runs} runs, each option played ${horizon} days on with the expert bot`);
  console.log('card\tn\toption: mean lead over the card\u2019s average (best share)');
  for (const [key, ss] of [...byKey].sort((a, b) => b[1].length - a[1].length)) {
    const n = Math.max(...ss.map(s => s.scores.length));
    const cols: string[] = [];
    for (let i = 0; i < n; i++) {
      const leads: number[] = [], best: number[] = [];
      for (const s of ss) {
        const ok = s.scores.filter(x => Number.isFinite(x)); if (!Number.isFinite(s.scores[i]) || ok.length < 2) continue;
        const mean = ok.reduce((a, b) => a + b, 0) / ok.length;
        leads.push(s.scores[i] - mean); best.push(s.scores[i] >= Math.max(...ok) - 1e-9 ? 1 : 0);
      }
      if (!leads.length) continue;
      const label = kind === 'event' || kind === 'recruit' ? ss[0].options[i] : 'slot ' + i;
      cols.push(`${label}: ${(leads.reduce((a, b) => a + b, 0) / leads.length >= 0 ? '+' : '')}${(leads.reduce((a, b) => a + b, 0) / leads.length).toFixed(3)} (${Math.round(100 * best.reduce((a, b) => a + b, 0) / best.length)}%)`);
    }
    console.log(`${key}\t${ss.length}\t${cols.join(' | ')}`);
  }
  if (kind === 'research' || kind === 'charter' || kind === 'blueprint') {
    // these options are projects, charters or buildings: their lead wherever they were offered
    const lead = new Map<string, number[]>();
    for (const s of samples) { const ok = s.scores.filter(Number.isFinite); const mean = ok.reduce((a, b) => a + b, 0) / ok.length; s.options.forEach((o, i) => lead.set(o, [...(lead.get(o) ?? []), s.scores[i] - mean])); }
    console.log(`\n${kind === 'research' ? 'project' : kind}\tn\tmean lead`);
    for (const [o, xs] of [...lead].sort((a, b) => b[1].reduce((x, y) => x + y, 0) / b[1].length - a[1].reduce((x, y) => x + y, 0) / a[1].length)) console.log(`${o}\t${xs.length}\t${(xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(3)}`);
  }
}

if (process.argv[2] === 'run') {
  const kind = process.argv[3] as Kind, horizon = Number(process.argv[5]);
  for (const seed of process.argv[4].split(',').map(Number)) for (const s of runSeed(kind, seed, horizon)) process.stdout.write(JSON.stringify(s) + '\n');
} else main().catch(e => { console.error(e); process.exit(1); });
