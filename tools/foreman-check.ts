// The foreman (docs/foreman.md): off unless switched on; when on, it staffs and sets recipes for the charter, its
// commands aren't the player's, and whatever the player set by hand (a settler's work, a workshop's priority or recipes)
// stays as they set it until handed back.
import { createWorld, tick, apply, alive, isFocused, tradeOf, prioOf, TICKS_PER_HOUR, COMMANDS, FOREMAN, World, built } from '../src/sim/world';
import { autoDecide } from '../src/sim/autoplayer';

let failed = 0;
const ok = (cond: boolean, what: string) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${what}`); if (!cond) failed++; };
const hours = (w: World, n: number) => { for (let h = 0; h < n; h++) for (let t = 0; t < TICKS_PER_HOUR; t++) { tick(w); if (w.decisions.length) autoDecide(w); } };

{
  const w = createWorld(1000);
  ok(!w.foreman, 'a world starts with the foreman off (the game switches it on for a new colony)');
  hours(w, 30);
  ok(alive(w).every(c => !isFocused(w, c)), 'off, nobody is staffed for them: everyone keeps the default work grid');
}

{
  const w = createWorld(1000);
  apply(w, { type: 'foreman', on: true });
  const kinds = ['trade', 'workPriority', 'toggleRecipe', 'recipePriority', 'productionLimit'];
  const staffing = () => kinds.reduce((n, k) => n + (COMMANDS.byType[k] ?? 0), 0);
  const before = staffing();
  hours(w, 60);
  ok(alive(w).some(c => isFocused(w, c)), `on, it staffs: ${alive(w).filter(c => isFocused(w, c)).map(c => tradeOf(w, c) ?? 'laborer').join(', ')}`);
  ok(staffing() === before, 'its staffing and recipe commands aren\u2019t counted as the player\u2019s');

  // a settler set by hand keeps their grid
  const c = alive(w)[0];
  apply(w, { type: 'prio', colonist: c.id, work: 'studying', level: 1 });
  apply(w, { type: 'prio', colonist: c.id, work: 'building', level: 3 });
  const grid = JSON.stringify(c.prios);
  ok(!!c.handSet, `${c.name} set by hand is marked so`);
  // a workshop's recipes and priority set by hand stay too
  const wc = built(w).find(b => b.def === 'woodcutter')!;
  apply(w, { type: 'toggleRecipe', building: wc.uid, recipe: 1, on: true });
  apply(w, { type: 'workPriority', building: wc.uid, prio: 0 });
  const off = JSON.stringify(wc.off ?? []);
  ok(!!wc.handRecipes && !!wc.handPrio, 'a workshop whose recipes and priority were set by hand is marked so');
  hours(w, 72);
  ok(JSON.stringify(c.prios) === grid, `three days later, ${c.name}'s grid is as the player left it`);
  ok(JSON.stringify(wc.off ?? []) === off && wc.prio === 0, 'and so are the woodcutter\u2019s recipes and priority');

  // handing back: the foreman has them again at the next hour
  apply(w, { type: 'handBack', colonist: c.id });
  apply(w, { type: 'handBack', building: wc.uid });
  ok(!c.handSet && !wc.handRecipes && !wc.handPrio && !!w.foremanDue, 'handed back: no longer marked, and the foreman looks again next hour');
  hours(w, 2);
  ok(!w.foremanDue && (isFocused(w, c) || prioOf(w, c, 'studying') !== 1 || JSON.stringify(c.prios) !== grid), `the foreman has ${c.name} again (${tradeOf(w, c) ?? 'laborer'})`);

  // switched off: it stops; nobody's work changes under the player
  apply(w, { type: 'foreman', on: false });
  apply(w, { type: 'autoAssign' });
  const grids = JSON.stringify(alive(w).map(x => x.prios));
  hours(w, 24);
  ok(JSON.stringify(alive(w).map(x => x.prios)) === grids, 'switched off, it changes nobody\u2019s work');
}

{
  // a charter picked: the foreman looks at the next hour, not three hours later
  const w = createWorld(24757);
  apply(w, { type: 'foreman', on: true });
  let looked = false;
  for (let h = 0; h < 24 * 4 && !looked; h++) for (let t = 0; t < TICKS_PER_HOUR; t++) {
    tick(w);
    if (w.decisions[0]?.kind === 'charter') { autoDecide(w); ok(!!w.foremanDue, 'picking a charter makes the foreman due'); tick(w); for (let k = 0; k < TICKS_PER_HOUR && w.foremanDue; k++) tick(w); looked = !w.foremanDue; break; }
    // answer what comes before the charter one card at a time, so the charter card is caught when it's first
    while (w.decisions.length && (w.decisions[0].kind as string) !== 'charter') apply(w, { type: 'resolve', option: 0 });
  }
  ok(looked, 'and it has looked by the next hour');
}

{
  // the plan must be loaded: a world with the foreman on never runs without it
  const w = createWorld(7);
  apply(w, { type: 'foreman', on: true });
  const plan = FOREMAN.plan; FOREMAN.plan = null;
  let threw = false;
  try { hours(w, 4); } catch { threw = true; } finally { FOREMAN.plan = plan; }
  ok(threw, 'with the foreman on and no plan loaded, the sim stops instead of quietly playing a different game');
}

console.log(failed ? `${failed} foreman checks failed` : 'foreman checks passed');
process.exit(failed ? 1 : 0);
