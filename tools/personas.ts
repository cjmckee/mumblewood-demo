// Persona harness: the expert bot, held back the ways a person is. Each persona keeps the same brain (the bot's rules)
// and changes only how often it looks at the colony, whether it micromanages, whether it knows the content, and how
// often it picks something other than the bot's favourite. The gap between personas is what those limits cost.
//
// Usage:
//   npx tsx tools/personas.ts [runs=24] [maxDays=60] [personas=all|id,id] [procs=4]   # table of every persona
//   npx tsx tools/personas.ts run <persona> <seed,seed,...> [maxDays]                  # one worker: JSON lines
// Output JSON (all runs) goes to dist/personas/<stamp>.json for later comparison.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createWorld, tick, apply, day, alive, avgMood, everyoneAsleep, charterProgress, charterRequirements, tradeOf, isFocused, TICKS_PER_HOUR, COMMANDS, World, FEAST_MEALS } from '../src/sim/world';
import { JOB_KINDS, WorkKind, CHARTERS, SLOTS, MEALS, DRINKS, atLeast } from '../src/sim/content';
import { START } from '../src/sim/scenario';
import { autoDecide, autoBuild, autoStaff, autoFoodRules, autoStorage, BOT, FOREMAN_SCOPE } from '../src/sim/autoplayer';

export interface Persona {
  id: string; desc: string;
  /** game hours between check-ins: building, and micromanagement if it does any (decision cards are always answered: the game stops for them) */
  every: number;
  /** game hours between staffing passes (the bot's job plan: who works where, building priorities); 0 never, leaving the
   *  game's default work grids */
  staffEvery: number;
  /** re-staff at the next check-in after a building opens or a charter is picked (what a person notices) */
  staffOnChange?: boolean;
  /** staff the way a person sets a work grid: the planned trade first, building next, everything else still allowed
   *  (the bot's own way locks each person to one trade, which only works if it's redone every few hours) */
  soft?: boolean;
  /** recipes, food rules and storage filters at each check-in; off leaves the game's defaults */
  micro: boolean;
  /** designer knowledge: the win plan, finale routes and effort-costed charter picks */
  plan: boolean;
  /** share of decision cards answered at random instead of by the bot's ranking */
  noise: number;
  /** places buildings at all */
  build: boolean;
  /** buildings at most per check-in */
  maxPlace: number;
  /** decision kinds always answered at random (decision-value arms) */
  randomize?: string[];
  /** the game's foreman on (src/sim/world.ts FOREMAN), switched on at hour 0 the way a new colony is */
  foreman?: boolean;
  /** the bot's own loop, untouched: the reference */
  native?: boolean;
  /** days without any progress on a charter before giving it up for another (0 or missing: never) */
  abandonAfter?: number;
  /** per kind of choice ('charter', 'blueprint', 'perk'...), the share made carelessly, at random (BOT.blur) */
  blur?: Record<string, number>;
  /** how charters are weighed, overriding `plan`: 'plan' the whole run (designer knowledge), 'card' what the offer's
   *  route tiles show (buildings and drafts each still needs), 'progress' only how far along each already is */
  charter?: 'plan' | 'card' | 'progress';
  /** how blueprints are weighed, overriding `plan`: 'plan' every route the bot knows, 'card' what the card shows (the
   *  charter's needs and the route toward the finale), 'old' the card before it showed the finale route */
  blueprint?: 'plan' | 'card' | 'old';
}

/**
 * Player types as a skill per lever (docs/pacing-difficulty-plan.md §9). No playtests exist, so these are stated
 * assumptions: how often each looks, which levers it plays at all, how much of what the game shows it uses, and how
 * carelessly it makes each kind of choice. Carelessness is lowest on choices the game marks well (charters,
 * blueprints) and highest on ones that are hard to judge (events, recruits).
 */
const LEVERS = {
  engaged: { every: 4, maxPlace: 3, charter: 'card', blueprint: 'card', blur: { charter: 0.1, blueprint: 0.1, research: 0.15, perk: 0.15, recruit: 0.25, event: 0.25, trade: 0.25 } },
  casual: { every: 8, maxPlace: 3, charter: 'progress', blueprint: 'card', blur: { charter: 0.2, blueprint: 0.2, research: 0.3, perk: 0.3, recruit: 0.4, event: 0.4, trade: 0.4 } },
  novice: { every: 12, maxPlace: 2, charter: 'progress', blueprint: 'card', blur: { charter: 0.35, blueprint: 0.35, research: 0.5, perk: 0.5, recruit: 0.6, event: 0.6, trade: 0.6 } },
} as const;
const leverPersona = (id: keyof typeof LEVERS, desc: string, extra: Partial<Persona> = {}): Persona => ({
  id: `${id}-lv${extra.blueprint === 'old' ? '-oldcard' : ''}`, desc, staffEvery: 0, micro: false, plan: false, noise: 0, build: true, foreman: true,
  ...LEVERS[id], blur: { ...LEVERS[id].blur }, ...extra,
});

export const PERSONAS: Persona[] = [
  { id: 'expert', desc: 'the bot as shipped: looks every hour, re-staffs every 3 hours, knows the content', every: 1, staffEvery: 3, micro: true, plan: true, noise: 0, build: true, maxPlace: 1, native: true },
  { id: 'expert-4h', desc: 'the same brain and micro, looking every 4 game hours (about 15 s at 1x)', every: 4, staffEvery: 4, micro: true, plan: true, noise: 0, build: true, maxPlace: 3 },
  { id: 'staff-daily', desc: 'knows the content, builds every 4 hours, re-staffs once a day, no other micro', every: 4, staffEvery: 24, micro: false, plan: true, noise: 0, build: true, maxPlace: 3 },
  { id: 'staff-2days', desc: 'knows the content, builds every 4 hours, re-staffs every other day', every: 4, staffEvery: 48, micro: false, plan: true, noise: 0, build: true, maxPlace: 3 },
  { id: 'staff-on-change', desc: 'knows the content, builds every 4 hours, re-staffs only when a building opens or a charter changes', every: 4, staffEvery: 0, staffOnChange: true, micro: false, plan: true, noise: 0, build: true, maxPlace: 3 },
  { id: 'soft-daily', desc: 'knows the content, builds every 4 hours, sets a soft work grid once a day', every: 4, staffEvery: 24, soft: true, micro: false, plan: true, noise: 0, build: true, maxPlace: 3 },
  { id: 'soft-on-change', desc: 'knows the content, builds every 4 hours, sets a soft work grid when a building opens or a charter changes', every: 4, staffEvery: 0, staffOnChange: true, soft: true, micro: false, plan: true, noise: 0, build: true, maxPlace: 3 },
  { id: 'soft-engaged', desc: 'engaged, but staffing with a soft grid when something changes', every: 4, staffEvery: 0, staffOnChange: true, soft: true, micro: false, plan: false, noise: 0.2, build: true, maxPlace: 3 },
  { id: 'hands-off', desc: 'knows the content, builds every 4 hours, never touches the work grid', every: 4, staffEvery: 0, micro: false, plan: true, noise: 0, build: true, maxPlace: 3 },
  { id: 'engaged', desc: 'a keen new player: builds every 4 hours, staffs daily, no route planning, 20% off-pick choices', every: 4, staffEvery: 24, micro: false, plan: false, noise: 0.2, build: true, maxPlace: 3 },
  { id: 'casual', desc: 'builds every 8 hours (about half a minute at 1x), staffs every other day, no planning, 35% off-pick', every: 8, staffEvery: 48, micro: false, plan: false, noise: 0.35, build: true, maxPlace: 3 },
  { id: 'novice', desc: 'builds every 12 hours, never staffs, no planning, half its choices at random', every: 12, staffEvery: 0, micro: false, plan: false, noise: 0.5, build: true, maxPlace: 2 },
  // the game's foreman staffs for the charter; the player never touches the work grid
  { id: 'expert-foreman', desc: 'the shipped bot, with the game\u2019s foreman doing its staffing', every: 1, staffEvery: 0, micro: true, plan: true, noise: 0, build: true, maxPlace: 1, native: true, foreman: true },
  { id: 'hands-off-foreman', desc: 'knows the content, builds every 4 hours, the foreman staffs', every: 4, staffEvery: 0, micro: false, plan: true, noise: 0, build: true, maxPlace: 3, foreman: true },
  { id: 'engaged-foreman', desc: 'engaged (every 4 hours, no planning, 20% off-pick), the foreman staffs', every: 4, staffEvery: 0, micro: false, plan: false, noise: 0.2, build: true, maxPlace: 3, foreman: true },
  { id: 'casual-foreman', desc: 'casual (every 8 hours, no planning, 35% off-pick), the foreman staffs', every: 8, staffEvery: 0, micro: false, plan: false, noise: 0.35, build: true, maxPlace: 3, foreman: true },
  { id: 'novice-foreman', desc: 'novice (every 12 hours, no planning, half at random), the foreman staffs', every: 12, staffEvery: 0, micro: false, plan: false, noise: 0.5, build: true, maxPlace: 2, foreman: true },
  { id: 'idle-foreman', desc: 'answers cards, never builds; the foreman staffs', every: 24, staffEvery: 0, micro: false, plan: true, noise: 0, build: false, maxPlace: 0, foreman: true },
  { id: 'idle', desc: 'answers every card like the bot but never builds or manages anything', every: 24, staffEvery: 0, micro: false, plan: true, noise: 0, build: false, maxPlace: 0 },
  // player types as a skill per lever (LEVERS), the foreman staffing; -oldcard: the blueprint card before it showed routes
  leverPersona('engaged', 'looks every 4 hours, reads every card (charter route tiles, blueprint marks), 10–25% careless'),
  leverPersona('casual', 'looks every 8 hours, picks charters by how close they are, follows the blueprint marks, 20–40% careless'),
  leverPersona('novice', 'looks every 12 hours, picks charters by how close they are, follows the blueprint marks, 35–60% careless'),
  leverPersona('engaged', 'engaged-lv with the old blueprint card', { blueprint: 'old' }),
  leverPersona('casual', 'casual-lv with the old blueprint card', { blueprint: 'old' }),
  leverPersona('novice', 'novice-lv with the old blueprint card', { blueprint: 'old' }),
  // decision-value arms: the expert, with one kind of choice made at random
  ...['charter', 'blueprint', 'research', 'perk', 'recruit', 'event'].map((k): Persona => ({ id: `rand-${k}`, desc: `expert, ${k} choices at random`, every: 1, staffEvery: 3, micro: true, plan: true, noise: 0, build: true, maxPlace: 1, native: true, randomize: [k] })),
];

/** in-game hours per real second at 1x and at the fastest speed (src/main.ts), and the night skip */
const SPEED_1X = 0.27, SPEED_FAST = 1.1, NIGHT_SKIP = 4;
/** a person reading and answering a decision card */
const CARD_SECONDS = 10;

export interface RunResult {
  persona: string; seed: number; status: string; day: number; charterDays: number[]; deaths: number; departures: number;
  firstLossDay: number | null; peakPop: number; endPop: number; minMood: number; commands: number; commandsPerDay: number;
  decisions: Record<string, number>; awakeHours: number; nightHours: number; min1x: number; minFast: number; charters: string[];
  /** where a run that didn't end stood: the open charter, how far along, its parts, and the buildings owned */
  /** a loss: to the Crown's patience or to too many gone */
  lostTo?: string; cards: number;
  p15: number; p30: number;
  /** the charter open when the run ended */
  atEnd?: string | null;
  stuck?: { charter: string | null; tier: number; days: number; ratio: number; parts: string[]; built: string[] };
}

/** one run of a persona; onHour (for tracing tools) sees the world after each game hour */
export function play(p0: Persona, seed: number, maxDays: number, onHour?: (w: World) => void): RunResult {
  const p: Persona = { ...p0, ...KNOBS.p };
  Object.assign(BOT, { blur: p.blur ?? {}, charterPlan: true, staff: true, foodRules: true, storage: true, recipes: true, winPlan: true, finaleRoutes: true, effortPick: true, randomize: p.randomize ?? [], abandonAfter: KNOBS.abandon ?? p.abandonAfter ?? 0 });
  if (!p.plan) Object.assign(BOT, { winPlan: false, finaleRoutes: false, effortPick: false });
  if (p.charter) Object.assign(BOT, { effortPick: p.charter !== 'progress', charterPlan: p.charter === 'plan' });
  if (p.blueprint) Object.assign(BOT, { winPlan: p.blueprint !== 'old', finaleRoutes: p.blueprint === 'plan' });
  if (KNOBS.bot) Object.assign(BOT, KNOBS.bot);
  COMMANDS.n = 0; COMMANDS.byType = {};
  const w: World = createWorld(seed);
  if (p.foreman) apply(w, { type: 'foreman', on: true });
  let r = seed ^ 0x5bd1e995;
  const rand = () => ((r = (Math.imul(r, 1103515245) + 12345) >>> 0) / 4294967296);
  const decisions: Record<string, number> = {};
  const charterDays: number[] = [];
  let firstLossDay: number | null = null, minMood = 100, awake = 0, night = 0;
  // progress score: charters finished plus the open charter's share done, at day 15 and day 30 (kept as it stood if the
  // run ended first: a win scores 3)
  const score = () => (w.status === 'won' ? 3 : w.chartersDone.length + (charterProgress(w)?.ratio ?? 0));
  const progressAt: Record<number, number> = {};
  const decide = () => {
    for (const d of w.decisions) decisions[d.kind] = (decisions[d.kind] ?? 0) + 1;
    autoDecide(w, (KNOBS.noise ?? p.noise) > 0 && rand() < (KNOBS.noise ?? p.noise) ? 'random' : 'greedy', rand);
  };
  if (!p.native) Object.assign(BOT, { staff: false, foodRules: false, storage: false, recipes: p.micro });
  let h = 0, seen = '';
  const changeKey = () => `${w.buildings.filter(b => b.built).length}|${w.charter}`;
  while (w.status === 'playing' && day(w) <= maxDays) {
    if (w.decisions.length) decide();
    for (let t = 0; t < TICKS_PER_HOUR; t++) {
      if (everyoneAsleep(w)) night++; else awake++;
      tick(w);
      if (w.decisions.length) decide();
    }
    h++;
    if (p.native) autoBuild(w);
    else if ((Math.round(w.hour) - 9) % p.every === 0) {
      if (p.build) for (let k = 0; k < p.maxPlace; k++) { const n = w.buildings.length; autoBuild(w); if (w.buildings.length === n) break; }
      if (p.micro) { autoFoodRules(w); autoStorage(w); }
    }
    if (!p.native && p.staffEvery && (Math.round(w.hour) - 9) % p.staffEvery === 0) staff(w, !!p.soft);
    if (p.staffOnChange && (Math.round(w.hour) - 9) % p.every === 0 && changeKey() !== seen) { staff(w, !!p.soft); seen = changeKey(); }
    onHour?.(w);
    for (const d of [15, 30]) if (progressAt[d] == null && w.hour >= d * 24) progressAt[d] = +score().toFixed(3);
    if (w.chartersDone.length > charterDays.length) charterDays.push(+(w.hour / 24).toFixed(2));
    if (firstLossDay == null && w.stats.deaths + w.stats.departures > 0) firstLossDay = +(w.hour / 24).toFixed(2);
    if (Math.round(w.hour) % 24 === 12 && alive(w).length) minMood = Math.min(minMood, avgMood(w));
  }
  for (const d of [15, 30]) if (progressAt[d] == null) progressAt[d] = +score().toFixed(3);
  const nCards = Object.entries(decisions).filter(([k]) => k !== 'charter-complete').reduce((a, [, n]) => a + n, 0);
  const awakeHours = awake / TICKS_PER_HOUR, nightHours = night / TICKS_PER_HOUR;
  const realMin = (speed: number) => (awakeHours / speed + nightHours / (speed * NIGHT_SKIP) + nCards * CARD_SECONDS) / 60;
  const days = w.hour / 24;
  return {
    persona: p.id, seed, status: w.status === 'playing' ? 'timeout' : w.status, day: +days.toFixed(2), charterDays, charters: [...w.chartersDone],
    deaths: w.stats.deaths, departures: w.stats.departures, firstLossDay, peakPop: w.stats.peakPop, endPop: alive(w).length,
    minMood: Math.round(minMood), commands: COMMANDS.n, commandsPerDay: +(COMMANDS.n / Math.max(1, days)).toFixed(1), decisions,
    awakeHours: Math.round(awakeHours), nightHours: Math.round(nightHours), min1x: +realMin(SPEED_1X).toFixed(1), minFast: +realMin(SPEED_FAST).toFixed(1),
    lostTo: w.lostTo, cards: nCards, p15: progressAt[15], p30: progressAt[30], atEnd: w.charter,
    stuck: w.status !== 'playing' ? undefined : {
      charter: w.charter, tier: w.charterTier, days: +(days - (charterDays.at(-1) ?? 0)).toFixed(1), ratio: +(charterProgress(w)?.ratio ?? 0).toFixed(2),
      parts: charterRequirements(w).map(r => `${r.label} ${Math.floor(r.value)}/${r.target}`),
      built: [...new Set(w.buildings.filter(b => b.built).map(b => b.def))].sort(),
    },
  };
}

/** the bot's staffing pass, then (soft) each locked grid opened up: planned trade 1, building 2, the rest 3, disliked 4 */
function staff(w: World, soft: boolean) {
  autoStaff(w);
  if (!soft) return;
  for (const c of alive(w)) {
    if (!isFocused(w, c)) continue;
    const t = tradeOf(w, c);
    const prios: Partial<Record<WorkKind, number>> = { building: t ? 2 : 1 };
    for (const k of JOB_KINDS) prios[k] = k === t ? 1 : k === c.dislikes ? 4 : 3;
    apply(w, { type: 'prios', colonist: c.id, prios });
  }
}

/**
 * KNOBS='{"recruitEvery":2,"tally":0.6}': pacing what-ifs, applied in every worker. recruitEvery: days between recruit
 * offers in every season (and the first offer that day); tally: charter goods counts (meals eaten, drinks drunk,
 * planks made, renown) scaled by this; finale 'quality': the harder finale of before, a quality meal and drink each.
 */
const KNOBS = JSON.parse(process.env.KNOBS ?? '{}') as { recruitEvery?: number; tally?: number; finale?: 'quality'; scope?: Partial<typeof FOREMAN_SCOPE>; start?: Record<string, unknown>; abandon?: number; bot?: Partial<typeof BOT>; noise?: number; p?: Partial<Persona> };
// scope: what the game's foreman looks after besides staffing ({"recipes":true,"food":true,"storage":true})
if (KNOBS.scope) Object.assign(FOREMAN_SCOPE, KNOBS.scope);
// start: any scenario setting, merged into START ({"patience":{"on":false}}, {"seasons":{"start":{"season":"summer","day":6}}})
const merge = (to: Record<string, unknown>, from: Record<string, unknown>) => { for (const [k, v] of Object.entries(from)) { if (v && typeof v === 'object' && !Array.isArray(v) && to[k] && typeof to[k] === 'object') merge(to[k] as Record<string, unknown>, v as Record<string, unknown>); else to[k] = v; } };
if (KNOBS.start) merge(START as unknown as Record<string, unknown>, KNOBS.start);
// finale 'quality': the finale takes quality meals only (the stage costs and the feast both: the lists are changed in place)
if (KNOBS.finale === 'quality') { const q = atLeast(MEALS, 'quality'); SLOTS.feastMeal.members = q; FEAST_MEALS.splice(0, FEAST_MEALS.length, ...q); }
if (KNOBS.recruitEvery) { for (const k of Object.keys(START.seasons.recruitEvery) as (keyof typeof START.seasons.recruitEvery)[]) START.seasons.recruitEvery[k] = KNOBS.recruitEvery; START.firstRecruitDay = Math.min(START.firstRecruitDay, KNOBS.recruitEvery + 1); }
if (KNOBS.tally) for (const c of CHARTERS) for (const m of c.metric.kind === 'all' ? c.metric.parts : [c.metric]) if (m.kind === 'tally' || m.kind === 'renown') m.amount = Math.max(1, Math.round(m.amount * KNOBS.tally!));

const seedsFor = (n: number) => Array.from({ length: n }, (_, i) => 1000 + i * 7919);

async function main() {
  if (process.argv[2] === 'run') {
    const p = PERSONAS.find(x => x.id === process.argv[3]);
    if (!p) throw new Error(`no persona ${process.argv[3]}`);
    const maxDays = Number(process.argv[5] ?? 60);
    for (const s of process.argv[4].split(',').map(Number)) process.stdout.write(JSON.stringify(play(p, s, maxDays)) + '\n');
    return;
  }
  const runs = Number(process.argv[2] ?? 24), maxDays = Number(process.argv[3] ?? 60);
  const pick = process.argv[4] && process.argv[4] !== 'all' ? process.argv[4].split(',') : PERSONAS.map(p => p.id);
  const procs = Number(process.argv[5] ?? 4);
  const jobs: { persona: string; seeds: number[] }[] = [];
  const seeds = seedsFor(runs), chunk = Math.max(1, Math.ceil(runs / 3));
  for (const id of pick) for (let i = 0; i < seeds.length; i += chunk) jobs.push({ persona: id, seeds: seeds.slice(i, i + chunk) });
  const results: RunResult[] = [];
  let next = 0, done = 0;
  const t0 = Date.now();
  await Promise.all(Array.from({ length: procs }, async () => {
    while (next < jobs.length) {
      const job = jobs[next++];
      await new Promise<void>((res, rej) => {
        const child = spawn(process.execPath, ['--import', 'tsx', 'tools/personas.ts', 'run', job.persona, job.seeds.join(','), String(maxDays)], { stdio: ['ignore', 'pipe', 'inherit'] });
        let buf = '';
        child.stdout.on('data', d => (buf += d));
        child.on('close', code => { if (code) return rej(new Error(`${job.persona} exited ${code}`)); for (const l of buf.split('\n').filter(Boolean)) results.push(JSON.parse(l)); done++; process.stderr.write(`\r${done}/${jobs.length} jobs, ${Math.round((Date.now() - t0) / 1000)} s`); res(); });
      });
    }
  }));
  process.stderr.write('\n');
  mkdirSync('dist/personas', { recursive: true });
  const out = `dist/personas/${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
  writeFileSync(out, JSON.stringify({ runs, maxDays, results }, null, 1));
  report(results, pick, maxDays);
  console.log(`\nraw results: ${out}`);
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const med = (xs: number[]) => { if (!xs.length) return NaN; const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
const f = (x: number, d = 1) => (Number.isFinite(x) ? x.toFixed(d) : '-');
export function report(results: RunResult[], ids: string[], maxDays: number) {
  console.log(`\nmaxDays=${maxDays}. win/lost/stall: share of runs. c1/c2/win: median day each charter finished (runs that got there). min@1x: median real minutes at 1x for winners (cards at ${CARD_SECONDS} s).`);
  console.log(`recall: share of runs lost to the Crown's patience. lossDay: median day of a loss. cards: decision cards a run.`);
  console.log(`p15/p30: progress score on day 15 and 30, averaged: charters finished plus the open one's share done (a win is 3).`);
  console.log(['persona'.padEnd(16), 'win', 'lost', 'recall', 'stall', ' c1', ' c2', 'win', 'lossDay', 'min@1x', 'min@fast', 'deaths', 'left', 'cards', 'cmd/day', 'minMood', 'p15', 'p30'].join('\t'));
  for (const id of ids) {
    const rs = results.filter(r => r.persona === id); if (!rs.length) continue;
    const share = (s: string) => `${Math.round((rs.filter(r => r.status === s).length / rs.length) * 100)}%`;
    const won = rs.filter(r => r.status === 'won');
    const cday = (i: number) => med(rs.filter(r => r.charterDays.length > i).map(r => r.charterDays[i]));
    const recall = `${Math.round((rs.filter(r => r.lostTo === 'patience').length / rs.length) * 100)}%`;
    console.log([id.padEnd(16), share('won'), share('lost'), recall, share('timeout'), f(cday(0)), f(cday(1)), f(cday(2)), f(med(rs.filter(r => r.status === 'lost').map(r => r.day))), f(med(won.map(r => r.min1x)), 0), f(med(won.map(r => r.minFast)), 0),
      f(avg(rs.map(r => r.deaths)), 2), f(avg(rs.map(r => r.departures)), 2), f(avg(rs.map(r => r.cards)), 0),
      f(avg(rs.map(r => r.commandsPerDay)), 0), f(avg(rs.map(r => r.minMood)), 0), f(avg(rs.map(r => r.p15)), 2), f(avg(rs.map(r => r.p30)), 2)].join('\t'));
  }
}

if (process.argv[1]?.endsWith('personas.ts')) main().catch(e => { console.error(e); process.exit(1); });
