// Forced checks for the start and the finales, without the bot's judgement in the way.
// Usage: npx tsx tools/finale-check.ts
import { createWorld, apply, runHours, findSpot, World, alive, built, desks, workersAt, charterProgress, feastCheck, costOf, laborers, day, debugGrow, strainPerDay, comfortsOf } from '../src/sim/world';
import { seasonOf } from '../src/sim/seasons';
import { BUILDING_BY_ID, MEALS, FINALE_COLONISTS } from '../src/sim/content';
import { START } from '../src/sim/scenario';
// this check starts from the research desk and follows strain, both of which the core game leaves out
Object.assign(START.core, { research: true, strain: true });

let fails = 0;
const ok = (cond: boolean, msg: string) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`); if (!cond) fails++; };
const clear = (w: World) => { for (let i = 0; i < 50 && w.decisions.length; i++) apply(w, { type: 'resolve', option: 0 }); };
const untilHour = (w: World, h: number, each: () => void = () => {}) => { for (let i = 0; i < 48 && Math.round(w.hour) % 24 !== h; i++) { each(); runHours(w, 1); clear(w); } };

// ---- the start ----
{
  const w = createWorld(77);
  ok(alive(w).length === 3, `3 settlers (got ${alive(w).length})`);
  ok(w.decisions.length === 0, 'no decisions at the start: no research offer, charter or draft yet');
  ok(!w.buildings.some(b => b.def === 'desk') && w.owned.includes('desk'), 'there is no research desk yet, but one can be built');
  ok(!w.owned.includes('kitchen') && !w.owned.includes('dining') && !w.owned.includes('clinic'), 'kitchen, dining hall and clinic start locked');
  ok(apply(w, { type: 'place', def: 'kitchen', x: 10, y: 10 }) !== null, 'placing a locked kitchen is refused');
  runHours(w, 6);
  ok(!w.decisions.some(d => d.kind === 'research'), 'no research offer without a desk');
  const ds = findSpot(w, 'desk', 16, 16, true)!;
  ok(!apply(w, { type: 'place', def: 'desk', x: ds.x, y: ds.y }), 'a research desk can be placed');
  for (let h = 0; h < 48 && !w.decisions.some(d => d.kind === 'research'); h++) { runHours(w, 1); for (let i = 0; i < 10 && w.decisions.length && w.decisions[0].kind !== 'research'; i++) apply(w, { type: 'resolve', option: 0 }); }
  const offer = w.decisions.find(d => d.kind === 'research');
  ok(!!offer && desks(w).length === 1, `finishing the desk brings the first research offer (day ${day(w)})`);
  ok(offer?.kind === 'research' && offer.options.join() === 'cookery,messhall,physick', 'the first offer is Cookery, Mess hall and Physick');
  while (w.decisions.length && w.decisions[0].kind !== 'research') apply(w, { type: 'resolve', option: 0 });
  apply(w, { type: 'resolve', option: 0 }); // Cookery
  const desk = desks(w)[0];
  const scholar = alive(w)[0];
  apply(w, { type: 'assign', colonist: scholar.id, building: desk.uid });
  let hours = 0;
  while (!w.owned.includes('kitchen') && hours < 72) { runHours(w, 1); hours++; clear(w); if (workersAt(w, desk.uid).length === 0) apply(w, { type: 'assign', colonist: scholar.id, building: desk.uid }); }
  ok(w.owned.includes('kitchen'), `Cookery unlocks the kitchen (after ${hours}h)`);
  ok(w.research!.done.includes('cookery'), 'Cookery is recorded as done');
  ok(w.flows['wood:-research'] >= 9.9 && w.flows['berries:-research'] >= 9.9, `the study used its goods (wood ${w.flows['wood:-research']?.toFixed(1)}, berries ${w.flows['berries:-research']?.toFixed(1)})`);
}

// ---- first charter timing and drafts waiting for it ----
{
  const w = createWorld(78);
  let sawBlueprint = false, charterDay = 0, charterHour = 0;
  for (let h = 0; h < 24 * 5 && !charterDay; h++) {
    runHours(w, 1);
    for (const d of w.decisions) { if (d.kind === 'blueprint') sawBlueprint = true; if (d.kind === 'charter' && !charterDay) { charterDay = day(w); charterHour = Math.round(w.hour) % 24; } }
    if (!charterDay) while (w.decisions.length && w.decisions[0].kind !== 'charter') apply(w, { type: 'resolve', option: 0 });
  }
  ok(charterDay === 2 && charterHour === 6, `the first charter is offered on the morning of day 2 (day ${charterDay}, ${charterHour}:00), with no research done`);
  ok(!sawBlueprint, 'no blueprint draft before the first charter');
  for (let i = 0; i < 20 && w.decisions.length && w.decisions[0].kind !== 'charter'; i++) apply(w, { type: 'resolve', option: 0 });
  apply(w, { type: 'resolve', option: 0 });
  ok(w.decisions.some(d => d.kind === 'blueprint'), 'picking the first charter brings the first blueprint draft');
}

// ---- strain grows with population ----
{
  const small = createWorld(79); small.nextEventHour = 1e9; // no story events: homesickness and inspectors add strain of their own
  for (let h = 0; h < 24 * 10; h++) { clear(small); for (const d of small.decisions) void d; runHours(small, 1); }
  // recruits are offered every other day; option 0 takes one, so the colony grows a little
  ok(day(small) >= 10, `ten days passed (day ${day(small)}, ${alive(small).length} settlers)`);
  const expect = START.strain.rate * Math.sqrt(alive(small).length) * 10 * 1.1;
  ok(small.strain > 0.5 && small.strain < expect * 1.6, `strain after 10 days follows population, not the calendar (${small.strain.toFixed(2)}, about ${expect.toFixed(1)} expected)`);
}

// ---- the Crown's Hall ----
{
  const w = createWorld(80); clear(w);
  w.charter = 'hall'; w.charterHolds = []; w.owned.push('hall');
  const spot = findSpot(w, 'hall', 16, 16, true)!;
  ok(!apply(w, { type: 'place', def: 'hall', x: spot.x, y: spot.y }), 'the Hall can be placed');
  const hall = w.buildings.find(b => b.def === 'hall')!;
  w.res.planks = 80; w.res.stew = 60; w.res.honeycake = 20; w.res.hippocras = 40;
  for (const c of alive(w)) { c.mood = 30; c.moodTarget = 30; c.job = null; }
  // grumpy settlers won't touch it (mood is recomputed hourly, so pin it low for the check)
  for (let h = 0; h < 12; h++) { for (const c of alive(w)) { c.mood = 30; } runHours(w, 1); clear(w); }
  ok(Object.keys(hall.delivered).length === 0 && hall.progress === 0, 'nobody below mood 55 hauls for or builds the Hall');
  // content settlers build all three stages
  let h = 0;
  while (!hall.built && h < 24 * 20) { for (const c of alive(w)) { c.mood = 70; c.hunger = 90; } w.res.planks = Math.max(w.res.planks, 20); w.res.stew = Math.max(w.res.stew, 20); w.res.honeycake = Math.max(w.res.honeycake, 20); w.res.hippocras = Math.max(w.res.hippocras, 20); runHours(w, 1); h++; clear(w); }
  ok(hall.built, `content settlers finish all three stages (${h}h, stage ${hall.stage})`);
  ok((hall.stage ?? 0) === 2, 'the Hall went through three stages');
  ok(costOf({ ...hall, stage: 0 }).fine === 20 && costOf({ ...hall, stage: 1 }).feastMeal === FINALE_COLONISTS && costOf({ ...hall, stage: 2 }).feastDrink === FINALE_COLONISTS, `stage costs: 20 fine, ${FINALE_COLONISTS} good meals, ${FINALE_COLONISTS} quality drinks: one each for the ${FINALE_COLONISTS} colonists the Hall asks for`);
  void laborers; void BUILDING_BY_ID;
}

// ---- the Long Table: the feast pavilion's larder, then the feast ----
/** a raised pavilion with its larder stocked as given (built once it's full) */
function pavilion(w: World, larder: Partial<Record<string, number>>, full = true) {
  if (!w.owned.includes('pavilion')) w.owned.push('pavilion');
  const s = findSpot(w, 'pavilion', 16, 16, true)!; ok(apply(w, { type: 'place', def: 'pavilion', x: s.x, y: s.y }) === null, 'the pavilion can be placed');
  const b = w.buildings.at(-1)!; b.stage = 1; b.delivered = { ...larder } as typeof b.delivered; b.built = full;
  return b;
}
{
  const w = createWorld(81); clear(w);
  w.decisions = [{ kind: 'charter', tier: 3, options: ['longtable', 'hall'] }]; apply(w, { type: 'resolve', option: 0 });
  ok(w.owned.includes('pavilion'), 'picking the Long Table brings the feast pavilion');
  ok(apply(w, { type: 'callFeast' }) !== null, 'the feast can\u2019t be called before the pavilion is stocked');
  ok(/Place the feast pavilion/.test(charterProgress(w)?.label ?? ''), 'the card says to place it');
  const half = pavilion(w, { honeycake: 9, cordial: FINALE_COLONISTS }, false);
  ok(new RegExp(`larder 9 / ${FINALE_COLONISTS} good meals, ${FINALE_COLONISTS} / ${FINALE_COLONISTS} quality drinks`).test(charterProgress(w)?.label ?? ''), `the card shows the larder (${charterProgress(w)?.label})`);
  // released, with goods back in storage
  const before = w.res.honeycake;
  ok(apply(w, { type: 'releaseStash', building: half.uid }) === null && w.res.honeycake === before + 9 && !Object.keys(half.delivered).length, 'releasing the larder puts it back in storage');
  w.buildings = w.buildings.filter(b => b !== half);
  // too few people: it falls short, the leftovers stay in the larder, and it waits three days
  const p = pavilion(w, { honeycake: 14, cordial: 14 });
  ok(apply(w, { type: 'callFeast' }) === null, 'with a stocked pavilion the feast can be called');
  ok(apply(w, { type: 'callFeast' }) !== null, 'calling it twice is refused');
  untilHour(w, 19);
  ok(!w.feast!.done && w.feast!.readyAt > w.hour + 60, `a feast with 3 settlers falls short and waits 3 days (${w.feast!.last})`);
  ok(!p.built && (p.stage ?? 0) === 1 && (p.delivered.honeycake ?? 0) === 14 - (w.flows['honeycake:-feast'] ?? 0), `the rest stays in the larder and the pavilion goes back to stocking (${p.delivered.honeycake} left)`);
  ok(apply(w, { type: 'callFeast' }) !== null, 'it can’t be called again right away');
  // a full table: 14 settlers, the larder full
  const w2 = createWorld(82); clear(w2);
  w2.charter = 'longtable';
  const donor = createWorld(83);
  let n = 0;
  while (alive(w2).length < 14) { const c = { ...structuredClone(donor.colonists[n % donor.colonists.length]), id: 1000 + n, partner: null, job: null, bed: null }; w2.colonists.push(c); n++; }
  pavilion(w2, { honeycake: 7, supper: 7, cordial: 8, hippocras: 7 });
  for (const c of alive(w2)) { c.sulking = false; c.mood = 60; c.illness = null; }
  const f = feastCheck(w2);
  ok(f.ok, `with 14 settlers and a full larder, the check says ready (${f.served} served, ${f.seats} seats)`);
  ok(apply(w2, { type: 'callFeast' }) === null, 'the feast is called');
  w2.res.stew = 80;
  untilHour(w2, 19, () => { for (const c of alive(w2)) { c.sulking = false; c.illness = null; c.mood = Math.max(c.mood, 40); } });
  ok(!!w2.feast!.done, `the feast succeeds (${w2.feast!.last})`);
  ok(w2.status === 'won' || w2.chartersDone.includes('longtable'), `the Long Table charter completes (status ${w2.status})`);
  // tastes don't bar anyone: with only hippocras in the larder, the one settler who dislikes it drinks it anyway, and
  // remembers the feast less fondly than those who got their favourite
  const w3 = createWorld(82); clear(w3); w3.charter = 'longtable';
  pavilion(w3, { honeycake: 14, hippocras: 14 });
  alive(w3)[0].tastes = { loves: ['honeycake', 'cordial'], dislikes: ['stew', 'hippocras'] };
  for (const c of alive(w3).slice(1)) c.tastes = { loves: ['honeycake', 'hippocras'], dislikes: ['stew', 'mead'] };
  ok(feastCheck(w3).hungry === 0, `with only hippocras, the settler who dislikes it is still served (${feastCheck(w3).hungry} unserved)`);
  for (const c of alive(w3)) { c.sulking = false; c.illness = null; c.mood = 60; }
  ok(apply(w3, { type: 'callFeast' }) === null, 'that feast can be called');
  untilHour(w3, 19, () => { for (const c of alive(w3)) { c.sulking = false; c.illness = null; c.mood = Math.max(c.mood, 40); } });
  const mem = (c: (typeof w3.colonists)[number]) => c.memories.find(m => m.key === 'feast');
  const [hater, ...fans] = alive(w3);
  ok(mem(hater)?.value === 4 && fans.every(c => mem(c)?.value === 10), `a disliked drink is remembered at +${mem(hater)?.value}, favourites at +${mem(fans[0])?.value}`);
  // deliveries leave fractions: 9.5 cordials and 4.5 hippocras are still 14 drinks
  const w5 = createWorld(82); clear(w5); w5.charter = 'longtable';
  let k = 0; while (alive(w5).length < 14) { w5.colonists.push({ ...structuredClone(donor.colonists[k % donor.colonists.length]), id: 2000 + k, partner: null, job: null, bed: null }); k++; }
  for (const c of alive(w5)) { c.sulking = false; c.illness = null; c.tastes = { loves: ['honeycake', 'cordial'], dislikes: ['stew', 'mead'] }; }
  pavilion(w5, { honeycake: 14, cordial: 9.5, hippocras: 4.5 });
  ok(feastCheck(w5).served === 14, `a larder of 9.5 cordials and 4.5 hippocras serves 14 (${feastCheck(w5).served})`);
  // nothing in the larder is eaten before the feast
  const w4 = createWorld(84); clear(w4); w4.charter = 'longtable'; for (const c of alive(w4)) c.hunger = 10;
  const p4 = pavilion(w4, { honeycake: 14, cordial: 14 }); w4.res.honeycake = 0; w4.res.stew = 10; w4.res.berries = 30;
  for (let h = 0; h < 48; h++) { runHours(w4, 1); clear(w4); }
  ok(p4.delivered.honeycake === 14, 'settlers don\u2019t eat from the larder');
  void built; void charterProgress;
}

// ---- needs are mood lines: a growing town expects better than a shack ----
{
  const w = createWorld(92); clear(w); debugGrow(w, 6);
  const lean = w.buildings.find(b => b.def === 'leanto')!;
  const c = alive(w)[0]; c.bed = lean.uid;
  const line = () => { runHours(w, 1); clear(w); return c.thoughts.find(t => t.label === 'Still in a shack' || t.label.startsWith('A village, and'))?.value ?? 0; };
  ok(line() === 0, 'a camp doesn\u2019t mind a shack');
  w.chartersDone = ['settled']; c.bed = lean.uid;
  ok(line() === -1, 'a settlement: still in a shack, \u22121');
  w.chartersDone = ['settled', 'bread']; c.bed = lean.uid;
  ok(line() === -2, 'a village: still in a shack, \u22122');
  // strain rises at a steady rate: the same with everyone miserable or content
  for (const x of alive(w)) { x.fun = 0; x.bed = null; }
  const low = strainPerDay(w);
  for (const x of alive(w)) { x.fun = 90; x.bed = lean.uid; }
  ok(strainPerDay(w) === low, `strain no longer depends on comfort (${low.toFixed(2)} a day)`);
  // winter: warmth counts at every standing, and a home with no wood is cold
  const wi = createWorld(93); clear(wi); debugGrow(wi, 4);
  wi.hour = (31 - 1) * 24 + 12; // a spring start: day 31 is the first day of winter
  ok(seasonOf(wi).season === 'winter' && seasonOf(wi).winter === 1, `day 31 is the first winter (${seasonOf(wi).season} ${seasonOf(wi).winter})`);
  // decisions pause the clock, so clear them as the hours go
  const hours = (n: number) => { for (let i = 0; i < n; i++) { clear(wi); runHours(wi, 1); } clear(wi); };
  wi.res.wood = 0; hours(2);
  ok(alive(wi).filter(x => x.bed != null).every(x => x.cold), 'with no wood, every home is cold');
  wi.res.wood = 200; hours(2);
  ok(alive(wi).filter(x => x.bed != null).every(x => !x.cold), 'with wood, homes are warm again');
}

// ---- comforts shield against strain (claude/mumblewood-mood-boost.md) ----
{
  const w = createWorld(83); w.nextEventHour = 1e9; w.strain = 20;
  const c = alive(w).find(x => !(x.traits ?? []).includes('stoic'))!;
  const wear = () => { runHours(w, 1); return -(c.thoughts.find(t => t.label.startsWith('The frontier'))?.value ?? 0); };
  c.fun = 10; c.drankOn = []; c.goodMealAt = undefined;
  const bare = wear(), n0 = comfortsOf(w, c).filter(k => k.met).length;
  c.fun = 90; c.drankOn = [day(w)]; c.goodMealAt = w.hour;
  const eased = wear(), n1 = comfortsOf(w, c).filter(k => k.met).length;
  ok(n1 >= n0 + 3, `a drink, fun and a good meal count as comforts (${n0} → ${n1})`);
  ok(eased < bare * 0.8, `comforts ease the frontier's wear (${bare.toFixed(1)} → ${eased.toFixed(1)})`);
  ok(comfortsOf(w, c).length * START.comforts.ease <= 0.5, 'comforts take off at most half the wear');
}

// ---- strain relief: charters ----
{
  const w = createWorld(90); clear(w); debugGrow(w, 6);
  w.charter = 'settled'; w.charterHolds = []; w.strain = 20; w.tally = { eaten: { stew: 30 }, drunk: {}, made: {}, used: {} };
  w.res.stew = 40; w.moodLog = Array(24).fill(60); for (const c of alive(w)) { c.mood = 60; c.moodTarget = 60; }
  runHours(w, 1); clear(w);
  ok(w.chartersDone.includes('settled'), 'Settled in completes with 6 settlers, 30 meals eaten and mood 60');
  ok(Math.abs(w.strain - 14) < 0.5, `finishing a charter eases 30% of strain (20 → ${w.strain.toFixed(1)})`);
}

// ---- strain events and boons ----
{
  const ev = (w: ReturnType<typeof createWorld>, id: string, option: number) => { w.decisions.push({ kind: 'event', eventId: id }); apply(w, { type: 'resolve', option }); };
  const w = createWorld(93); clear(w); debugGrow(w, 6);
  for (const c of alive(w)) c.sulking = false;
  w.res.berries = 40; w.strain = 20; ev(w, 'letters', 0);
  ok(Math.abs(w.strain - 17) < 0.01, `letters, nobody sulking: strain eases 15% (20 → ${w.strain.toFixed(1)})`);
  w.strain = 20; w.res.wood = 30; ev(w, 'homesick', 0);
  ok(w.strain === 20 && w.res.wood === 10, 'a bonfire: 20 wood, strain unchanged');
  ev(w, 'homesick', 1);
  ok(w.strain === 23, 'toughing it out: strain rises by 3');
  w.strain = 20; w.res.stew = 20; ev(w, 'moon', 0);
  ok(w.strain < 18.1 && w.strain > 15, `a harvest moon dance with a meal each: strain eases about 10% (${w.strain.toFixed(1)})`);
  w.strain = 20; w.res.ale = 10; ev(w, 'bard', 0);
  ok(Math.abs(w.strain - 18.4) < 0.01, `the bard: strain eases 8% (${w.strain.toFixed(1)})`);
  // cornerstones
  w.perks.push('postRider'); w.strain = 20; w.res.ale = 10; ev(w, 'bard', 0);
  ok(Math.abs(w.strain - 14.4) < 0.01, `a post rider adds 20%: the bard eases 28% (${w.strain.toFixed(1)})`);
  // strain events only come when strain bites
  const calm = createWorld(94); clear(calm); calm.strain = 2; let seen = 0;
  for (let i = 0; i < 300; i++) { calm.nextEventHour = calm.hour; runHours(calm, 1); for (const d of calm.decisions) if (d.kind === 'event' && ['letters', 'homesick'].includes(d.eventId)) seen++; clear(calm); calm.strain = 2; }
  ok(seen === 0, 'letters and the cold wind never come while strain is under 6');
}

// ---- Fed and rested: a full day of cooked meals at a table ----
{
  const w = createWorld(95); clear(w); debugGrow(w, 6);
  w.charter = 'rested'; w.charterHolds = [];
  for (let h = 0; h < 6; h++) { w.ateOffTable = false; w.ateRaw = false; runHours(w, 1); clear(w); }
  const held = w.charterHolds?.[2] ?? 0;
  w.ateRaw = true; w.ateOffTable = false; runHours(w, 1); clear(w);
  ok((w.charterHolds?.[2] ?? 0) <= 1 || held === 0, `raw food resets the cooked-meals day (${held}h → ${w.charterHolds?.[2] ?? 0}h)`);
}

console.log(fails ? `\n${fails} check(s) failed` : '\nall checks passed');
process.exit(fails ? 1 : 0);
