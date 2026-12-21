// Play logs replay exactly (src/playlog.ts, tools/playlog.ts): bot personas write logs as a player would, a fresh world
// replays them with no bot, and must end on the same hour, status and random state. A changed log must be caught. The
// metrics must place the expert's log on the expert, agreeing with itself on every card.
import { replay, metrics, botlog } from './playlog';

let failed = 0;
const ok = (cond: boolean, what: string) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${what}`); if (!cond) failed++; };

const expert = botlog('expert', 1000, 12);
const r1 = replay(expert);
ok(r1.ok, `expert, 12 days, ${expert.entries.length - 1} commands: ${r1.why}`);
const hands = botlog('casual-foreman', 8919, 12);
const r2 = replay(hands);
ok(r2.ok, `casual with foreman, 12 days, ${hands.entries.length - 1} commands: ${r2.why}`);

// drop one placement: the replay has to notice
const broken = structuredClone(expert);
const i = broken.entries.findIndex(e => e.c?.type === 'place');
broken.entries.splice(i, 1);
ok(!replay(broken).ok, 'a log missing one command does not pass as a match');

const m = metrics(expert);
ok(m.agreeWithBot === 1, `the expert agrees with itself on every card (${m.choices} cards)`);
// placing one log is a judgement on its timing, so it's checked on three: most must land on the expert
const placed = [m.nearestPersona, ...[8919, 16838].map(seed => metrics(botlog('expert', seed, 12)).nearestPersona)];
ok(placed.filter(id => id === 'expert').length >= 2, `the expert's logs are placed on the expert (got ${placed.join(', ')})`);
// (within three hours: with no caravan to trade at, a finished building is often followed by nothing to do for a while)
ok(m.fit.micro && m.reactionHours != null && m.reactionHours <= 3, `the expert micromanages and reacts within three hours (${m.reactionHours} h)`);

console.log(failed ? `${failed} play log replay checks failed` : 'play log replay checks passed');
process.exit(failed ? 1 : 0);
