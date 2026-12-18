// Play logs (src/playlog.ts): replay them, measure how the person played, and place them among the bot personas.
//
//   npx tsx tools/playlog.ts replay  <logs.json>          # replay each run; check it ends where the log says it did
//   npx tsx tools/playlog.ts metrics <logs.json>          # how they played: cadence, staffing, micro, choices vs the bot, real time
//   npx tsx tools/playlog.ts botlog  <persona> <seed> <out.json> [maxDays]   # a log written by a bot persona, to test the two above
//
// <logs.json> is what window.__game.downloadPlaylogs() saves in the browser: an array of logs (a single log works too).
import { readFileSync, writeFileSync } from 'node:fs';
import { createWorld, tick, apply, day, alive, TICKS_PER_HOUR, COMMANDS, World, Command, Decision } from '../src/sim/world';
import { autoDecide, autoBuild, autoStaff, autoFoodRules, autoStorage, BOT } from '../src/sim/autoplayer';
import type { PlayLog, LogEntry } from '../src/playlog';
import { PERSONAS } from './personas';

const STAFF = new Set(['assign', 'trade', 'prio', 'prios', 'workPriority', 'autoAssign', 'setAutoAssignNew', 'settle']);
const MICRO = new Set(['foodRule', 'storageFilter', 'storagePriority', 'productionLimit', 'recipePriority', 'toggleRecipe', 'toggleOption', 'releaseStash', 'pause']);
const BUILD = new Set(['place', 'cancel', 'path']);
const CHOICE_KINDS = new Set(['charter', 'blueprint', 'research', 'perk', 'recruit', 'event']);

/** the bot as shipped, for judging choices: botlog and the personas change BOT's switches */
const SHIPPED_BOT = structuredClone(BOT);

const readLogs = (file: string): PlayLog[] => { const j = JSON.parse(readFileSync(file, 'utf8')); return Array.isArray(j) ? j : [j]; };

/** tick a world up to an hour (commands are logged with the hour before them) */
function tickTo(w: World, h: number, onTick?: () => void) {
  let guard = 0;
  while (w.hour < h - 1e-9 && w.status === 'playing') {
    if (w.decisions.length) throw new Error(`replay diverged: a ${w.decisions[0].kind} card is waiting at hour ${w.hour.toFixed(2)} but the log's next command is at ${h.toFixed(2)}`);
    tick(w); onTick?.();
    if (++guard > 1e7) throw new Error('replay ran away');
  }
}

/** what the expert bot would answer to the card on top, without touching the real world */
function botAnswer(w: World): Command | null {
  const clone = structuredClone(w) as World;
  const sent: Command[] = [];
  const prevTap = COMMANDS.tap, prevN = COMMANDS.n, prevBy = { ...COMMANDS.byType };
  COMMANDS.tap = c => { if (c.type === 'resolve' || c.type === 'reroll') sent.push(c); };
  try { autoDecide(clone); } finally { COMMANDS.tap = prevTap; COMMANDS.n = prevN; COMMANDS.byType = prevBy; }
  return sent[0] ?? null;
}

interface Replayed { w: World; ok: boolean; why: string; choices: { kind: string; human: Command; bot: Command | null; options: number }[]; latency: number[] }
export function replay(log: PlayLog, judge = false): Replayed {
  const w = createWorld(log.seed);
  const choices: Replayed['choices'] = [];
  // attention: how long after a building finishes the player next does something (a card answered doesn't count: the
  // game stops for cards)
  const latency: number[] = [];
  let builtN = w.buildings.filter(b => b.built).length, waiting: number | null = null;
  const onTick = () => { const n = w.buildings.filter(b => b.built).length; if (n > builtN && waiting == null) waiting = w.hour; builtN = n; };
  const fail = (why: string): Replayed => ({ w, ok: false, why, choices, latency });
  try {
    for (const e of log.entries) {
      if (!e.c) continue;
      tickTo(w, e.h, judge ? onTick : undefined);
      if (waiting != null && e.c.type !== 'resolve' && e.c.type !== 'sendOnErrand') { latency.push(w.hour - waiting); waiting = null; }
      const top: Decision | undefined = w.decisions[0];
      if (judge && top && CHOICE_KINDS.has(top.kind) && (e.c.type === 'resolve' || e.c.type === 'reroll')) choices.push({ kind: top.kind, human: e.c, bot: botAnswer(w), options: 'options' in top && Array.isArray(top.options) ? top.options.length : 2 });
      const r = apply(w, e.c);
      if ((r === null) !== (e.ok ?? true)) return fail(`command ${e.c.type} at hour ${e.h.toFixed(2)} ${r === null ? 'succeeded' : `failed (${r})`} in replay but not in the log`);
    }
  } catch (err) { return fail(String((err as Error).message)); }
  const end = log.entries.find(e => e.ev === 'end')?.end;
  if (end) {
    tickTo(w, end.hour);
    if (w.status !== end.status || w.rngState !== end.rng || Math.abs(w.hour - end.hour) > 1e-6) return fail(`ended ${w.status} at ${w.hour.toFixed(2)} rng ${w.rngState}, log says ${end.status} at ${end.hour.toFixed(2)} rng ${end.rng}`);
    return { w, ok: true, why: 'matches the logged ending', choices, latency };
  }
  const last = log.entries[log.entries.length - 1];
  if (last) tickTo(w, last.h);
  return { w, ok: true, why: 'unfinished run: replayed to the last entry', choices, latency };
}

/** bursts of one kind of command, merged when closer than `gap` game hours; the median game hours between bursts */
function cadence(entries: LogEntry[], kinds: Set<string>, gap = 1): { bursts: number; median: number | null } {
  const hs = entries.filter(e => e.c && kinds.has(e.c.type)).map(e => e.h);
  const starts: number[] = [];
  for (const h of hs) if (!starts.length || h - starts[starts.length - 1] >= gap) starts.push(h);
  if (starts.length < 2) return { bursts: starts.length, median: null };
  const gaps = starts.slice(1).map((h, i) => h - starts[i]).sort((a, b) => a - b);
  return { bursts: starts.length, median: +gaps[Math.floor(gaps.length / 2)].toFixed(1) };
}

function realTime(log: PlayLog) {
  let paused = 0, total = 0, speedNow = 1;
  const bySpeed: Record<number, number> = {};
  const es = log.entries;
  for (let i = 0; i < es.length; i++) {
    if (es[i].s != null) speedNow = es[i].s!;
    const dt = i + 1 < es.length && es[i].ev !== 'hidden' ? es[i + 1].t - es[i].t : 0;
    total += dt; bySpeed[speedNow] = (bySpeed[speedNow] ?? 0) + dt;
    if (speedNow === 0) paused += dt;
  }
  return { minutes: total / 60, pausedShare: total ? paused / total : 0, bySpeed };
}

export function metrics(log: PlayLog) {
  Object.assign(BOT, structuredClone(SHIPPED_BOT));
  const r = replay(log, true);
  const days = Math.max(1, r.w.hour / 24);
  const build = cadence(log.entries, BUILD), staff = cadence(log.entries, STAFF), micro = log.entries.filter(e => e.c && MICRO.has(e.c.type)).length;
  const counted = r.choices.filter(x => x.bot);
  const same = counted.filter(x => JSON.stringify(x.human) === JSON.stringify(x.bot)).length;
  const byKind: Record<string, string> = {};
  for (const k of CHOICE_KINDS) { const xs = counted.filter(x => x.kind === k); if (xs.length) byKind[k] = `${xs.filter(x => JSON.stringify(x.human) === JSON.stringify(x.bot)).length}/${xs.length}`; }
  const rt = realTime(log);
  const agree = counted.length ? same / counted.length : null;
  // a random pick agrees with the bot by chance 1 time in n: off-pick rate = disagreement / (1 - 1/n)
  const chance = counted.length ? counted.reduce((a, x) => a + 1 / Math.max(2, x.options), 0) / counted.length : 0.5;
  const lat = [...r.latency].sort((x, y) => x - y), medLat = lat.length ? lat[Math.floor(lat.length / 2)] : null;
  const fit = {
    // looking in every N hours at random moments: a building waits N/2 on average for the next look
    every: medLat == null ? 24 : Math.max(1, Math.round(medLat * 2)), staffEvery: staff.bursts < 2 ? 0 : staff.median!, micro: micro / days > 0.5, noise: agree == null ? null : +Math.min(1, (1 - agree) / (1 - chance)).toFixed(2),
  };
  // the nearest persona on the four axes, each scaled to about 0..1
  const lg = (h: number) => Math.log2(Math.max(1, h)) / Math.log2(48);
  const dist = (p: typeof PERSONAS[number]) => Math.abs(lg(p.every) - lg(fit.every)) + Math.abs((p.staffEvery ? lg(p.staffEvery) : 1.2) - (fit.staffEvery ? lg(fit.staffEvery) : 1.2)) + (p.micro === fit.micro ? 0 : 0.5) + (fit.noise == null ? 0 : Math.abs(p.noise - fit.noise));
  const nearest = PERSONAS.filter(p => !p.randomize && p.build).sort((a, b) => dist(a) - dist(b))[0];
  return {
    seed: log.seed, startedAt: log.startedAt, replay: r.ok ? 'ok' : `FAILED: ${r.why}`, status: r.w.status, day: +(r.w.hour / 24).toFixed(1), charters: r.w.chartersDone.length, pop: alive(r.w).length,
    realMinutes: +rt.minutes.toFixed(1), realSecondsPerDay: +((rt.minutes * 60) / days).toFixed(0), pausedShare: +rt.pausedShare.toFixed(2),
    commands: log.entries.filter(e => e.c).length, commandsPerDay: +(log.entries.filter(e => e.c).length / days).toFixed(1),
    buildBursts: build.bursts, buildEveryHours: build.median, reactionHours: medLat == null ? null : +medLat.toFixed(1), staffBursts: staff.bursts, staffEveryHours: staff.median, microPerDay: +(micro / days).toFixed(2),
    choices: counted.length, agreeWithBot: agree == null ? null : +agree.toFixed(2), agreeByKind: byKind,
    fit, nearestPersona: nearest.id,
  };
}

/** a persona plays and its commands are logged as if a person sent them; the ending is logged too */
export function botlog(personaId: string, seed: number, maxDays: number): PlayLog {
  const p = PERSONAS.find(x => x.id === personaId);
  if (!p) throw new Error(`no persona ${personaId}`);
  Object.assign(BOT, { staff: true, foodRules: true, storage: true, recipes: true, winPlan: p.plan, finaleRoutes: p.plan, effortPick: p.plan, randomize: p.randomize ?? [] });
  if (!p.native) Object.assign(BOT, { staff: false, foodRules: false, storage: false, recipes: p.micro });
  const w = createWorld(seed);
  const log: PlayLog = { v: 1, seed, startedAt: new Date(0).toISOString(), entries: [] };
  let t = 0;
  COMMANDS.tap = (c, hour, ok) => log.entries.push({ h: hour, t: +(t += 2).toFixed(1), c, ok });
  if (p.foreman) apply(w, { type: 'foreman', on: true });
  let r = seed ^ 0x5bd1e995;
  const rand = () => ((r = (Math.imul(r, 1103515245) + 12345) >>> 0) / 4294967296);
  const decide = () => autoDecide(w, p.noise > 0 && rand() < p.noise ? 'random' : 'greedy', rand);
  while (w.status === 'playing' && day(w) <= maxDays) {
    if (w.decisions.length) decide();
    for (let k = 0; k < TICKS_PER_HOUR; k++) { tick(w); if (w.decisions.length) decide(); }
    if (p.native) autoBuild(w);
    else if ((Math.round(w.hour) - 9) % p.every === 0) {
      if (p.build) for (let k = 0; k < p.maxPlace; k++) { const n = w.buildings.length; autoBuild(w); if (w.buildings.length === n) break; }
      if (p.micro) { autoFoodRules(w); autoStorage(w); }
    }
    if (!p.native && p.staffEvery && (Math.round(w.hour) - 9) % p.staffEvery === 0) autoStaff(w);
  }
  COMMANDS.tap = null;
  log.entries.push({ h: w.hour, t, ev: 'end', end: { status: w.status, hour: w.hour, rng: w.rngState, charters: [...w.chartersDone] } });
  return log;
}

const [cmd, a, b, c, d] = process.argv[1]?.endsWith('playlog.ts') ? process.argv.slice(2) : [];
if (!cmd) { /* imported */ }
else if (cmd === 'replay') for (const log of readLogs(a)) { const r = replay(log); console.log(`seed ${log.seed} ${log.startedAt}: ${r.ok ? 'ok' : 'FAILED'} — ${r.why}; ${r.w.status} on day ${day(r.w)} with ${r.w.chartersDone.length} charters (hour ${r.w.hour.toFixed(4)} rng ${r.w.rngState})`); if (!r.ok) process.exitCode = 1; }
else if (cmd === 'metrics') for (const log of readLogs(a)) console.log(JSON.stringify(metrics(log), null, 1));
else if (cmd === 'botlog') { const log = botlog(a, Number(b), Number(d ?? 60)); writeFileSync(c, JSON.stringify([log])); console.log(`${log.entries.length - 1} commands, ${log.entries[log.entries.length - 1].end!.status} on day ${(log.entries[log.entries.length - 1].h / 24).toFixed(1)} → ${c}`); }
else console.log('usage: playlog.ts replay|metrics <logs.json>  |  playlog.ts botlog <persona> <seed> <out.json> [maxDays]');
