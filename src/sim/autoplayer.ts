// A heuristic player, used by the balance harness to play thousands of runs headlessly.
// It reads the active charter and plays towards it, the way a person would.
import { WANT_BY_ID, WantId, BUILDING_BY_ID, BUILDINGS, CATEGORIES, CharterMetric, RESEARCH_BY_ID, EVENTS, ResourceId, MEALS, RAW_FOODS, RESOURCES, Recipe, InputKey, membersOf, recipeRate, LORE_BOOST, GUILD_BOOST, RENOWN, TIER, TIER_STAGE, SLOTS, FINALE_COLONISTS, JobKind, JOB_KINDS, renownFor } from './content';
import { assess, Concern, defsOf, KIND_DEFS } from './advisor';
import { isFocused, FOREMAN, canAbandon, patiencePerDay, workProgress, comfortsOf, type Decision } from './world';
import { World, feastUnservedDrinks, feastUnservedMeals, orderedRecipes, costOf, tallyOf, renownOf, FEAST_MEALS, FEAST_DRINKS, workshopInputPlan, apply, alive, beds, mealTotal, sites, findSpot, CENTER, avgMood, built, MAP_SIZE, pathAt, terrainAt, T_WATER, bdef, workersAt, blockedReason, opinion, Building, Colonist, hourOfDay, charterProgress, buildingByUid, yieldIn, storageFree, storages, FOODS, GOODS, bedridden, foodTotal, currentRecipe, drinkTotal, siteOk, enabledRecipes, recipesOf, rerollCost, stockOf, usableHere, charterDef, charterHelpers, feastCheck, desks, researchLeft, edibleTotal, doorTile, centerOf, winterStores, storageCap, stored, lastDay, lastDayHours, remainingCost, seasonYield, recipeOn, spotOf, canPlace, coversPath, efficiencyAt, footprint, BUILD_MIN, BUILD_MAX, blockedGrid, storePrio, workHours, tradeOf, workPrio, wantMet, wantSupported } from './world';
import { seasonOf } from './seasons';
import { START } from './scenario';
import { draftLinks, finalePlan } from './charterplan';

const BLUEPRINT_PRIORITY = ['sawmill', 'pieoven', 'dock', 'cottage', 'brewery', 'ciderpress', 'tavern', 'kiln', 'claypit', 'carpenter', 'orchard', 'field', 'apiary', 'smokehouse', 'cellar', 'stage', 'bathhouse', 'bakery', 'cookhouse', 'supperhouse', 'mill', 'stillhouse', 'apothecary', 'herbgarden', 'oakhut', 'tailor', 'weaver', 'flaxfield', 'tanner', 'trapper'];
const DRINK_MAKERS = ['brewery', 'ciderpress'];
/** workshops that make planks, bricks or wicker */
const FINE_MAKERS = ['sawmill', 'kiln', 'carpenter'];
/** Optional first-winter objective: three ready coats, with food and beds protected. */
export function winterClothingGoal(w: World): number {
  const s = seasonOf(w);
  if (!BOT.clothingDeadline || s.winter > 0 || s.toWinter > 15 || alive(w).length < 6 || beds(w) < alive(w).length || foodTotal(w) < alive(w).length * 3) return 0;
  const owned = alive(w).filter(c => (c.coatHours ?? 0) > 0).length;
  const ready = w.res.coats + built(w).reduce((n, b) => n + (b.outbox.coats ?? 0), 0);
  return Math.max(0, Math.min(3, alive(w).length) - owned - ready);
}
/** Follow one owned route; do not staff both chains just because both blueprints exist. */
export function clothingChain(w: World): string[] {
  const need = alive(w).filter(c => (c.coatHours ?? 0) < 24).length;
  if (!need || w.res.coats >= need || !w.owned.includes('tailor')) return [];
  if (w.res.cloth >= 2 || w.res.leather >= 2) return ['tailor'];
  if (['flaxfield', 'weaver'].every(id => w.owned.includes(id)) && siteOk(w, BUILDING_BY_ID.flaxfield)) return ['flaxfield', 'weaver', 'tailor'];
  if (['trapper', 'tanner'].every(id => w.owned.includes(id))) return ['trapper', 'tanner', 'tailor'];
  return [];
}
/** Batch to coat demand; an incomplete pipeline can prime one coat without stockpiling. */
export function clothingJob(w: World): string | undefined {
  const chain = clothingChain(w);
  const deadline = winterClothingGoal(w);
  if (!chain.length || (!deadline && (alive(w).length < 8 || foodTotal(w) < alive(w).length * 3 || seasonOf(w).toWinter > 10))) return;
  if (BOT.clothingDeadline && seasonOf(w).winter === 0 && !deadline) return;
  if (!BOT.clothingBatch && !deadline) {
    for (const id of [...chain].reverse()) {
      const b = built(w).find(b => b.def === id); if (!b || seasonYield(w, id) <= 0) continue;
      if (recipesOf(b).some(r => Object.entries(r.inputs).every(([k, n]) => stockOf(w, k as InputKey) + membersOf(k as InputKey).reduce((sum, key) => sum + (b.inbox[key] ?? 0), 0) >= (n ?? 0)))) return id;
    }
    return;
  }
  const incomplete = chain.some(id => !built(w).some(b => b.def === id));
  const demand = Math.max(0, alive(w).filter(c => (c.coatHours ?? 0) < 24).length - w.res.coats - built(w).reduce((n, b) => n + (b.outbox.coats ?? 0), 0));
  const need = deadline || (incomplete ? Math.min(1, demand) : demand);
  if (need <= 0) return;
  const held = (r: ResourceId) => w.res[r] + built(w).reduce((n, b) => n + (b.inbox[r] ?? 0) + (b.outbox[r] ?? 0), 0);
  for (const id of [...chain].reverse()) {
    const b = built(w).find(b => b.def === id); if (!b || seasonYield(w, id) <= 0) continue;
    const rec = currentRecipe(w, b); if (!rec) continue;
    // Two cloth/leather per coat and two raw inputs per intermediate unit.
    const target = rec.output === 'coats' ? need : ['cloth', 'leather'].includes(rec.output) ? need * 2 : Math.max(0, need * 4 - (held('cloth') + held('leather')) * 2);
    if (rec.output !== 'coats' && held(rec.output) >= target) continue;
    if (Object.entries(rec.inputs).every(([k, n]) => stockOf(w, k as InputKey) + membersOf(k as InputKey).reduce((sum, key) => sum + (b.inbox[key] ?? 0), 0) >= Math.min(1, n ?? 0))) return id;
  }
}

const rawStock = (w: World) => RAW_FOODS.reduce((n, r) => n + w.res[r], 0);
/** gatherers (no inputs) the colony owns that make r, on this map */
const gatherersOf = (w: World, r: string) => BUILDINGS.filter(d => w.owned.includes(d.id) && siteOk(w, d) && (d.recipes ?? []).some(x => x.output === r && !Object.keys(x.inputs).length)).map(d => d.id);
/** the best switched-on recipe a workshop could run once its gatherers are going: every input has a built or owned gatherer here */
function plannedRecipe(w: World, b: Building): Recipe | undefined {
  return enabledRecipes(b).find(r => Object.keys(r.inputs).every(k => membersOf(k as InputKey).some(m => runnable(w, m))));
}
/**
 * a good the colony can get: gathered by something owned, or made by an owned workshop from goods it can get
 * (flour from grain), within `depth` processing steps. The ladder runs three steps from raw to quality, so the
 * steps are worked out once an hour for every good rather than searched each time.
 */
const STEPS = new WeakMap<World, { key: string; steps: Map<string, number> }>();
function stepsTo(w: World): Map<string, number> {
  const key = `${w.hour}|${w.owned.length}|${w.buildings.length}`;
  const hit = STEPS.get(w); if (hit && hit.key === key) return hit.steps;
  const steps = new Map<string, number>();
  const defs = BUILDINGS.filter(d => w.owned.includes(d.id));
  for (const d of defs) if (siteOk(w, d)) for (const x of d.recipes ?? []) if (!Object.keys(x.inputs).length) steps.set(x.output, 0);
  // goods already in the stores count as at hand: twenty sacks of flour bake bread without a mill
  for (const r of RESOURCES) if ((w.res[r.id] ?? 0) >= 1) steps.set(r.id, 0);
  for (let changed = true; changed;) {
    changed = false;
    for (const d of defs) for (const x of d.recipes ?? []) {
      const ks = Object.keys(x.inputs); if (!ks.length) continue;
      let worst = 0;
      for (const k of ks) { const best = Math.min(...membersOf(k as InputKey).map(m => steps.get(m) ?? Infinity)); worst = Math.max(worst, best); }
      if (worst < Infinity && worst + 1 < (steps.get(x.output) ?? Infinity)) { steps.set(x.output, worst + 1); changed = true; }
    }
  }
  STEPS.set(w, { key, steps });
  return steps;
}
function suppliable(w: World, r: ResourceId, depth: number): boolean {
  return (stepsTo(w).get(r) ?? Infinity) <= depth;
}
/** an input a workshop can run on: some of it in the stores, or a chain the colony owns that makes it */
const runnable = (w: World, r: ResourceId) => w.res[r] >= 1 || suppliable(w, r, LADDER);
const LADDER = 5;
/** gatherers the colony's built workshops are counting on: what their planned recipes take */
function neededGatherers(w: World): string[] {
  const out = new Set<string>();
  for (const b of built(w)) {
    if (!recipesOf(b).length) continue;
    const r = plannedRecipe(w, b); if (!r) continue;
    for (const k of Object.keys(r.inputs)) for (const m of membersOf(k as InputKey)) for (const g of gatherersOf(w, m)) if (!['forager', 'woodcutter'].includes(g)) out.add(g);
  }
  return [...out];
}
/** how many of these goods some built workshop could make with what the colony can get */
const kindsMakeable = (w: World, goods: ResourceId[]) => goods.filter(r => built(w).some(b => enabledRecipes(b).some(x => x.output === r && Object.keys(x.inputs).every(k => membersOf(k as InputKey).some(m => runnable(w, m)))))).length;
/** kinds of meal, drink or fine material that owning this blueprint would let the colony make, that it can't make now */
function newKinds(w: World, id: string) {
  const goods = [...CATEGORIES.meal.members, ...CATEGORIES.drink.members, ...CATEGORIES.fine.members];
  const can = (r: ResourceId, owned: string[]) => BUILDINGS.some(d => owned.includes(d.id) && siteOk(w, d) && (d.recipes ?? []).some(x => x.output === r && Object.keys(x.inputs).every(k => membersOf(k as InputKey).some(m => BUILDINGS.some(g => owned.includes(g.id) && siteOk(w, g) && (g.recipes ?? []).some(y => y.output === m))))));
  return goods.filter(r => !can(r, w.owned) && can(r, [...w.owned, id])).length;
}
const plannedUses = (w: World, input: ResourceId) => built(w).some(b => { const r = plannedRecipe(w, b); return !!r && Object.keys(r.inputs).some(k => membersOf(k as InputKey).includes(input)); });
/** a cottage can go up with this much to spare: its cost as the scenario has it (planks, or wood alone when comforts are near) */
function cottageOk(w: World, spare = 0) {
  const c = BUILDING_BY_ID.cottage.cost as Record<string, number>;
  return (c.fine ?? 0) <= 0 ? w.res.wood >= (c.wood ?? 0) + 10 + spare * 2 : stockOf(w, 'fine') >= (c.fine ?? 0) + spare;
}
const COMFORT_DRAFTS = ['cottage', 'tavern', 'brewery', 'ciderpress', 'pieoven'];
const MOOD_BUILDINGS = ['tavern', 'brewery', 'ciderpress', 'pieoven', 'bathhouse', 'cottage', 'stage'];
/**
 * Which recipes each workshop runs. A workshop makes the first recipe it can, so left alone the apothecary makes
 * poultices for ever and never a tonic. While the charter is short of something a workshop can make, it makes only
 * that; otherwise it skips anything there's already plenty of.
 */
/** Experimental fallback: use one starting hut, protect wood, prefer usable drafted makers. */
export function roughPlankMaker(w: World): number | undefined {
  if (!BOT.roughPlanks || !BUILDING_BY_ID.woodcutter.recipes?.some(r => r.output === 'planks')) return;
  // the budget is a nudge toward drafting a proper plank maker; with none drafted, the woodcutter keeps going
  const makerOwned = FINE_MAKERS.some(id => w.owned.includes(id) && usableHere(w, id));
  if (makerOwned && (w.flows['planks:+woodcutter'] ?? 0) >= BOT.roughPlankBudget) return;
  if (built(w).some(b => FINE_MAKERS.includes(b.def) && !blockedReason(w, b))) return;
  let needed = sites(w).reduce((sum, b) => sum + (remainingCost(b).fine ?? 0), 0);
  if (BOT.plannedRoughDemand) {
    // The construction planner waits for costs before placing a site. Include
    // its charter route and one usable upgrade so that the fallback can supply
    // those plans instead of waiting for an unplaceable site.
    const planned = new Set(charterChain(w));
    const upgrade = FINE_MAKERS.find(id => w.owned.includes(id) && usableHere(w,id) && !w.buildings.some(b => b.def === id));
    if (upgrade) planned.add(upgrade);
    for (const id of planned) if (!w.buildings.some(b => b.def === id)) needed += BUILDING_BY_ID[id].cost.fine ?? 0;
  }
  if (winterClothingGoal(w) > 0) needed += clothingChain(w).filter(id => !w.buildings.some(b => b.def === id)).reduce((sum, id) => sum + (BUILDING_BY_ID[id].cost.fine ?? 0), 0);
  if (w.charter === 'firstplanks') needed = Math.max(needed, 30);
  const held = stockOf(w, 'fine') + built(w).reduce((sum, b) => sum + membersOf('fine').reduce((n, r) => n + (b.outbox[r] ?? 0), 0), 0);
  if (held >= needed) return;
  const huts = built(w).filter(b => b.def === 'woodcutter').sort((a,b) => b.eff-a.eff);
  const active = huts.find(b => recipesOf(b).some((r,i) => r.output === 'planks' && recipeOn(b,i)) && !recipeOn(b,0));
  const threshold = Math.max(active ? BOT.roughWoodStop : BOT.roughWoodStart, BOT.roughKeepWinterReserve ? winterStores(w).wood : 0);
  return w.res.wood >= threshold ? (active ?? huts[0])?.uid : undefined;
}
/**
 * planks, bricks and wicker: a stock target on each maker, so crafters stop at enough for what's being built plus a
 * margin (a colony once stacked 195 planks). None while a charter counts them made.
 */
function fineTargets(w: World) {
  // still counting: a charter's tally of planks made that isn't reached yet (it plans as a stock above what's stored)
  const counting = partsOf(w).some(p => p.kind === 'stock' && p.resources.some(r => CATEGORIES.fine.members.includes(r)) && p.amount > p.resources.reduce((n, r) => n + w.res[r], 0));
  const owed = sites(w).reduce((n, b) => n + (remainingCost(b).fine ?? 0) + CATEGORIES.fine.members.reduce((m, r) => m + (remainingCost(b)[r] ?? 0), 0), 0);
  const target = counting ? null : Math.max(BOT.fineCap, Math.ceil(owed) + 20);
  for (const b of built(w)) for (const r of recipesOf(b)) {
    if (!CATEGORIES.fine.members.includes(r.output)) continue;
    const cur = b.productionLimits?.[r.output] ?? null;
    if (cur !== target) apply(w, { type: 'productionLimit', building: b.uid, output: r.output, limit: target });
  }
}
/**
 * Bills for a gatherer with several finds (the forager: berries, and a few herbs, acorns and mushrooms) and for the
 * stew pot. Without them the forager only ever picks berries (the best recipe is always ready) and a small colony's
 * mill and smokehouse wait on acorns and mushrooms nobody gathers, while the kitchen stacks hundreds of stews.
 * Each find a built workshop uses is capped at a few days' worth, so the forager moves on to the next; finds nothing
 * uses are switched off.
 */
function gathererBills(w: World) {
  const pop = alive(w).length;
  const uses = (r: ResourceId) => built(w).some(b => !b.paused && recipesOf(b).some((x, i) => recipeOn(b, i) && (Object.keys(x.inputs) as InputKey[]).some(k => membersOf(k).includes(r))));
  for (const b of built(w)) {
    const recs = recipesOf(b);
    if (b.def === 'kitchen') {
      const i = recs.findIndex(r => r.output === 'stew'); const cap = Math.max(12, pop * 4);
      if (i >= 0 && b.productionLimits?.stew !== cap) apply(w, { type: 'productionLimit', building: b.uid, output: 'stew', limit: cap });
      continue;
    }
    // a single-crop gatherer (orchard, apiary, herb garden, cellar, dock) stops at about a week's worth: 70 apples
    // rotting in store is a hand that could have cut wood
    if (recs.length === 1 && !Object.keys(recs[0].inputs).length && !['wood', 'clay'].includes(recs[0].output)) {
      const wdc = winterDrinks(w);
      const cap = Math.max(30, pop * 5) + (wdc && wdc.have < wdc.need + pop && wdc.crops.includes(b.def) ? wdc.need + pop - wdc.have : 0);
      if ((b.productionLimits?.[recs[0].output] ?? null) !== cap) apply(w, { type: 'productionLimit', building: b.uid, output: recs[0].output, limit: cap });
      continue;
    }
    // and the woodcutter stops at a winter's fuel and a few buildings' worth: with a faster axe, an unwatched
    // woodcutter stacks a thousand logs while the bakery waits on flour
    if (b.def === 'woodcutter') {
      const cap = Math.max(150, pop * 20);
      if ((b.productionLimits?.wood ?? null) !== cap) apply(w, { type: 'productionLimit', building: b.uid, output: 'wood', limit: cap });
      continue;
    }
    if (recs.length < 2 || recs.some(r => Object.keys(r.inputs).length)) continue;
    const slow = recs.filter(r => r.stars < 3).map(r => r.output);
    const needed = slow.filter(uses);
    // a find the charter's own chain waits on (acorns for the mill on a map with no field) goes first while it's short,
    // the way a player bumps it up the forager's list
    const chain = w.charter ? charterChain(w) : [];
    // but never while people are short of food: berries first then, and the slow finds only a few at a time
    const hungry = rawStock(w) + mealTotal(w) < pop * 3;
    const forChain = hungry ? [] : needed.filter(r => w.res[r] < 12 && built(w).some(x => chain.includes(x.def) && recipesOf(x).some(y => (Object.keys(y.inputs) as InputKey[]).some(k => membersOf(k).includes(r)))));
    const want = recs.map((r, i) => ({ i, k: forChain.includes(r.output) ? 0 : r.stars === 3 ? 1 : 2 })).sort((a, c) => a.k - c.k || a.i - c.i).map(x => x.i);
    for (let guard = 0; guard < 8; guard++) {
      const cur = orderedRecipes(b).map(x => x.i);
      const pos = want.findIndex((x, j) => cur[j] !== x); if (pos < 0) break;
      apply(w, { type: 'recipePriority', building: b.uid, recipe: want[pos], delta: -1 });
    }
    recs.forEach((r, i) => {
      const on = r.stars === 3 || needed.includes(r.output);
      if (on !== recipeOn(b, i)) apply(w, { type: 'toggleRecipe', building: b.uid, recipe: i, on });
      const limit = !needed.length ? null : r.stars === 3 ? Math.max(15, pop * 4) : hungry ? 4 : 12;
      if ((b.productionLimits?.[r.output] ?? null) !== limit) apply(w, { type: 'productionLimit', building: b.uid, output: r.output, limit });
    });
  }
}
function manageRecipes(w: World) {
  const pop = alive(w).length;
  if (BOT.fineCap > 0) fineTargets(w);
  if (BOT.smallColony) gathererBills(w);
  const rough = roughPlankMaker(w);
  const wanted = new Set<ResourceId>();
  // a finale's categories are worked along one chosen route each: its steps' goods, in its own workshops
  const routes = BOT.finaleRoutes ? finaleRoutes(w) : [];
  const routedKeys = new Set<string>(routes.map(r => r.key));
  const routePairs = new Set(routes.flatMap(r => r.steps.map(x => `${x.def}:${x.output}`)));
  const routed = new Set<ResourceId>(routes.flatMap(r => r.steps.map(x => x.output)));
  for (const r of routed) wanted.add(r);
  const routedMembers = new Set<ResourceId>([...routedKeys].flatMap(k => membersOf(k as InputKey)));
  /** route steps, last step first: the order workshops on a route work them in */
  const routeOrder = routes.flatMap(r => [...r.steps].reverse());
  for (const p of partsOf(w)) {
    // a stock of any of several goods: the shallowest ones the colony can make (ale and cider, not cordial)
    if (p.kind === 'stock' && p.resources.reduce((n, r) => n + w.res[r], 0) < p.amount) {
      const stage = (r: ResourceId) => TIER_STAGE[TIER[r] ?? 'plain'] ?? 0;
      const can = p.resources.filter(r => suppliable(w, r, LADDER)), low = Math.min(...can.map(stage));
      for (const r of can.length ? can.filter(r => stage(r) <= low) : p.resources) wanted.add(r);
    }
    if (p.kind === 'variety') for (const r of (p.members ?? CATEGORIES[p.category].members)) if (w.res[r] < p.each) wanted.add(r);
    // the founders' feast: a choice of drinks, so nobody is left with only one they dislike
    if (p.kind === 'longTable') {
      // the pavilion's larder first: whatever of its good meals and quality drinks are still owed
      const pav = w.buildings.find(x => x.def === 'pavilion' && !x.built);
      if (pav) for (const [k, n] of Object.entries(remainingCost(pav))) if (k !== 'fine' && !routedKeys.has(k)) for (const r of membersOf(k as InputKey)) if (w.res[r] < (n ?? 0)) wanted.add(r);
      for (const r of FEAST_MEALS) if (w.res[r] < alive(w).length) wanted.add(r);
      // drinks for the guests nothing on hand suits
      const unserved = feastUnservedDrinks(w), takes = (r: ResourceId) => unserved.some(c => !c.tastes.dislikes.includes(r));
      for (const r of FEAST_DRINKS) if (w.res[r] < 6 || takes(r)) wanted.add(r);
    }
    // a monument's next stage: its goods (the Hall's good meals, then its quality drinks) get made, not left to chance
    if (p.kind === 'monument' && BOT.supperRules) { const b = w.buildings.find(x => x.def === p.def && !x.built); if (b) for (const [k, n] of Object.entries(remainingCost(b))) if (!routedKeys.has(k)) for (const r of membersOf(k as InputKey)) if (w.res[r] < (n ?? 0)) wanted.add(r); }
  }
  // daily fare: once there are meals enough, the better kitchens make quality meals for everyone, not just for charters
  // (but not during a finale, when those kitchens are busy with its suppers)
  const finale = partsOf(w).some(p => p.kind === 'monument' || p.kind === 'longTable');
  // during a finale (unless pushing for the finish), good food for the table keeps coming, but only off the routes:
  // nothing a route makes or takes, so the supper cooks don't eat the larder's hotpot
  const routeGoods = new Set<ResourceId>(routes.flatMap(r => [r.good, ...r.steps.flatMap(x => [x.output, ...stepInputsOf(x)])]));
  const fareDuring = finale && BOT.finaleFare && routes.length > 0 && !pushing(w);
  const offRoute = (r: Recipe) => !routeGoods.has(r.output) && Object.keys(r.inputs).every(k => membersOf(k as InputKey).some(m => !routeGoods.has(m)));
  if (BOT.dailyQuality && (!finale || fareDuring) && mealTotal(w) >= pop * 1.5) {
    const fare = MEALS.filter(m => fareDuring ? ['good', 'quality'].includes(TIER[m] ?? '') && !routeGoods.has(m) : TIER[m] === 'quality');
    for (const r of fare) if (w.res[r] < pop) wanted.add(r);
  }
  // settlers' wants: something sweet in the larder for the sweet tooths, and a third or fourth kind of meal for the gourmands
  if (BOT.wants && (!finale || fareDuring)) {
    const um = unmetWants(w);
    if ((um.sweetTooth ?? 0) > 0) for (const r of ['pie'] as ResourceId[]) if (w.res[r] < (um.sweetTooth ?? 0) * 2 && suppliable(w, r, LADDER)) wanted.add(r);
    if ((um.gourmand ?? 0) > 0) { const kinds = MEALS.filter(r => w.res[r] >= 1).length; if (kinds < 4) for (const r of MEALS.filter(r => w.res[r] < 2 && suppliable(w, r, LADDER) && TIER[r] !== 'quality').slice(0, 4 - kinds)) wanted.add(r); }
  }
  const plenty = (r: ResourceId) => w.res[r] >= Math.max(30, pop * 3);
  // a category worked along a route isn't also made every other way
  for (const k of routedKeys) for (const m of membersOf(k as InputKey)) if (!routed.has(m)) wanted.delete(m);
  // follow the aims back down the ladder: a honeycake wanted means fish pie wanted, which means hotpot, which means
  // smoked fish, in whichever workshop makes them. An input already in the stores (8 or more) stops the walk there.
  const canRun = (r: Recipe) => Object.keys(r.inputs).every(k => membersOf(k as InputKey).some(m => runnable(w, m)));
  for (let step = 0; step < LADDER; step++) {
    let grew = false;
    for (const b of built(w)) for (const r of recipesOf(b)) {
      if (!wanted.has(r.output) || routed.has(r.output) || !canRun(r)) continue;
      for (const k of Object.keys(r.inputs)) {
        if (stockOf(w, k as InputKey) >= 8) continue;
        for (const m of membersOf(k as InputKey)) if (!wanted.has(m) && suppliable(w, m, LADDER) && built(w).some(x => recipesOf(x).some(y => y.output === m && Object.keys(y.inputs).length))) { wanted.add(m); grew = true; }
      }
    }
    if (!grew) break;
  }
  for (const b of built(w)) {
    const recs = recipesOf(b); if (recs.length < 2) continue;
    if (b.def === 'woodcutter' && recs.some(r => r.output === 'planks')) {
      recs.forEach((r,i) => { const on = b.uid === rough ? r.output === 'planks' : r.output === 'wood'; if (on !== recipeOn(b,i)) apply(w,{type:'toggleRecipe',building:b.uid,recipe:i,on}); });
      continue;
    }
    const can = recs.map(r => Object.keys(r.inputs).every(k => membersOf(k as InputKey).some(m => runnable(w, m))));
    const aimed0 = recs.map((r, i) => can[i] && wanted.has(r.output) && (!routed.has(r.output) || routePairs.has(`${b.def}:${r.output}`)) && (routed.has(r.output) || !fareDuring || offRoute(r) || !MEALS.includes(r.output)));
    // a recipe here that makes an ingredient of an aimed one stays on while that ingredient runs short: a bakery
    // switched to suppers still bakes the bread they need, and a smokehouse still smokes their fish
    const feeds = new Set(recs.flatMap((r, i) => aimed0[i] ? Object.keys(r.inputs).flatMap(k => membersOf(k as InputKey)) : []));
    const aimed = recs.map((r, i) => aimed0[i] || (can[i] && feeds.has(r.output) && w.res[r.output] < 8));
    let on = aimed.some(Boolean) ? aimed : recs.map((r, i) => !plenty(r.output) || !can[i]);
    // nothing aimed here: an ingredient nothing built uses (mash with no brewery or still) isn't made at all
    if (BOT.skipUnused && !aimed.some(Boolean)) { const used = on.map((x, i) => x && usedFor(w, recs[i].output)); if (used.some((x, i) => x && can[i])) on = used; }
    if (!on.some((x, i) => x && can[i])) on = recs.map(() => true);
    // the staple stays on while meals are short: a kitchen aimed at hotpot still makes stew when people are hungry
    if (BOT.dailyQuality && mealTotal(w) < pop * 2) on = on.map((x, i) => x || (recs[i].output === 'stew' && can[i]));
    // a category worked along a route is made only on the route: no fish pies in the pie oven while the route is honey cakes
    on = on.map((x, i) => x && !(routedMembers.has(recs[i].output) && !routePairs.has(`${b.def}:${recs[i].output}`)));
    // the balance tools' avoided steps stay off, so a forced route is really forced
    if (ROUTE_AVOID.length) on = on.map((x, i) => x && !ROUTE_AVOID.includes(b.def) && !ROUTE_AVOID.includes(`${b.def}:${recs[i].output}`));
    on.forEach((x, i) => { if (x !== recipeOn(b, i)) apply(w, { type: 'toggleRecipe', building: b.uid, recipe: i, on: x }); });
    // a workshop on a route finishes before it starts: the last step whenever its inputs are in, the earlier ones
    // only when they aren't. Its route steps go to the top, the last step first.
    let mine = routeOrder.filter(x => x.def === b.def).map(x => recs.findIndex(r => r.output === x.output)).filter(i => i >= 0);
    // a kitchen keeping the staple on while it makes something for the charter works like a bill: the aimed recipe
    // first while there's a day of meals in store, the staple first when there isn't. Otherwise the staple, always
    // ready, would keep the cooks from ever baking the bread a pie oven waits on.
    const staple = recs.findIndex(r => r.output === 'stew');
    if (!mine.length && BOT.billOrder && staple >= 0 && on[staple]) {
      const aimedHere = recs.map((_, i) => i).filter(i => i !== staple && on[i] && aimed[i] && can[i]);
      // raw food counts: people can eat berries for a day while the oven gets its bread (BOT.rawCounts)
      if (aimedHere.length) mine = (BOT.rawCounts ? edibleTotal(w) >= pop * 2 && mealTotal(w) >= pop * 0.3 : mealTotal(w) >= pop) ? aimedHere : [staple];
    }
    if (mine.length) {
      const want = [...mine, ...orderedRecipes(b).map(x => x.i).filter(i => !mine.includes(i))];
      for (let pos = 0; pos < mine.length; pos++) {
        let cur = orderedRecipes(b).map(x => x.i);
        for (let guard = 0; cur.indexOf(want[pos]) > pos && guard < recs.length; guard++) { apply(w, { type: 'recipePriority', building: b.uid, recipe: want[pos], delta: -1 }); cur = orderedRecipes(b).map(x => x.i); }
      }
    }
  }
}
/** is a good of use to anyone: eaten, drunk, built with, used by the clinic, worn, or taken by a recipe somewhere built? */
function usedFor(w: World, r: ResourceId) {
  if (MEALS.includes(r) || RAW_FOODS.includes(r) || (['drink', 'fine', 'remedy'] as const).some(k => CATEGORIES[k].members.includes(r)) || r === 'wood' || r === 'coats') return true;
  return built(w).some(b => recipesOf(b).some(x => Object.keys(x.take).some(k => membersOf(k as InputKey).includes(r))));
}
/** settlers whose want isn't met right now, by want */
export function unmetWants(w: World): Partial<Record<WantId, number>> {
  const out: Partial<Record<WantId, number>> = {};
  for (const c of alive(w)) for (const id of c.wants ?? []) if (!wantMet(w, c, id)) out[id] = (out[id] ?? 0) + 1;
  return out;
}
/** the buildings settlers' unmet wants call for, most wanted first (two or more settlers, or one at village standing) */
function wantedBuildings(w: World): string[] {
  // at camp an unmet want costs little: wood goes to the basics first
  if (!BOT.wants || w.chartersDone.length < 1) return [];
  const um = unmetWants(w), out: string[] = [];
  for (const [id, n] of (Object.entries(um) as [WantId, number][]).sort((a, b) => b[1] - a[1])) {
    if (n < 2) continue;
    for (const d of WANT_BY_ID[id].buildings) if (!out.includes(d)) out.push(d);
    if (id === 'tippler') for (const d of DRINK_MAKERS) if (!out.includes(d)) out.push(d);
  }
  return out;
}
/** the parts of the current charter (an all-at-once charter has several) */
const partsOf = (w: World): CharterMetric[] => { const m = charterDef(w.charter)?.metric; return (!m ? [] : m.kind === 'all' ? m.parts : [m]).map(p => planPart(w, p)); };
/**
 * Tally and renown conditions, as the bot plans for them. A tally ("30 pies eaten") becomes a small stock to keep
 * making: enough for a round of eating, not the whole count, since eating is what fills it. Renown becomes "a few of
 * each of several kinds". The food rules never hold these back: they count when they're eaten.
 */
function planPart(w: World, p: CharterMetric): CharterMetric {
  if (p.kind === 'tally') {
    const left = Math.max(0, p.amount - tallyOf(w, p.how, p.resources));
    return { kind: 'stock', resources: p.resources, amount: p.how === 'made' ? left + p.resources.reduce((n, r) => n + w.res[r], 0) : Math.min(left, Math.max(4, Math.ceil(alive(w).length * 0.6))) };
  }
  if (p.kind === 'renown') {
    const { points, kinds } = renownOf(w, p.category, p.min, p.how);
    return points >= p.amount && kinds.length >= p.kinds ? { kind: 'stock', resources: [], amount: 0 } : { kind: 'variety', category: p.category, kinds: p.kinds, each: 4, members: (p.category === 'meal' ? MEALS : CATEGORIES.drink.members).filter(r => renownFor(r) > 0) };
  }
  return p;
}
/** a charter that needs contented people: one with a mood condition, or a finale */
const moodCharter = (w: World) => partsOf(w).some(p => ['avgMood', 'monument', 'longTable'].includes(p.kind));
/** what each charter leans on, for staffing */
const FOCUS: Record<string, string[]> = {
  settled: ['kitchen', 'rawFood'], woodsmoke: ['smokehouse', 'rawFood'], firstplanks: ['sawmill', 'kiln', 'claypit', 'woodcutter'], rested: ['kitchen', 'rawFood', 'woodcutter'],
  bread: ['mill', 'bakery', 'field'], hotpot: ['smokehouse', 'cookhouse', 'rawFood', 'herbgarden'],
  roof: ['sawmill', 'kiln', 'drinks', 'tavern', 'field', 'apiary'],
  // drinks drunk: they're drunk at the tavern, so it stays open while the makers keep it stocked
  taproom: ['drinks', 'tavern', 'field', 'orchard', 'apiary'],
  // quality drinks made: the press or brewery and the still house (the chain staffs the crops and herbs)
  finecellar: ['drinks'], hearty: ['apothecary', 'herbgarden', 'apiary', 'clinic'],
  menu: ['kitchen', 'smokehouse', 'cookhouse', 'bakery', 'rawFood'], tasting: ['drinks', 'apothecary', 'herbgarden', 'field', 'apiary'],
  hall: ['sawmill', 'kiln', 'claypit', 'woodcutter', 'smokehouse', 'bakery', 'cookhouse', 'pieoven', 'supperhouse', 'drinks'], longtable: ['sawmill', 'drinks', 'smokehouse', 'bakery', 'cookhouse', 'pieoven', 'supperhouse', 'mill', 'rawFood'],
};
/** research the bot wants first: what fixes today's problems, then the rest in a sensible order */
const RESEARCH_ORDER = ['cookery', 'messhall', 'physick', 'warehousing', 'gardening', 'masonry'];
function researchParts(w: World, id: string): Record<string, number> {
  const basic = RESEARCH_ORDER.includes(id);
  const p: Record<string, number> = basic ? { 'usual order': [10, 9, 8, 7, 3, 2][RESEARCH_ORDER.indexOf(id)] } : {};
  // lore: worth it for the chains the colony runs on or is building toward
  const lore = LORE_BOOST[id];
  if (lore) {
    const chain = w.charter ? charterChain(w) : [];
    const n = lore.defs.filter(d => chain.includes(d)).length, b = lore.defs.filter(d => built(w).some(x => x.def === d && workersAt(w, x.uid).length)).length;
    if (n) p['speeds up the charter\u2019s chain'] = 4 + n;
    if (b) p['speeds up buildings at work now'] = 2 * b;
  }
  if (id === 'handcarts') p['laborers haul all day'] = 5;
  if (id === 'roads') p['paths everywhere'] = 3;
  if (id === 'preserving') p['food spoils'] = 2 + (built(w).some(b => b.def === 'storehouse') ? 0 : 2);
  if (id === 'salting' && built(w).some(b => b.def === 'dock' || b.def === 'smokehouse')) p['fish to keep'] = 3;
  if (id === 'cellaring' && built(w).some(b => b.def === 'tavern')) p['a tavern pours'] = 4;
  if (id === 'quarantine') p['flu goes round'] = 2 + (alive(w).some(c => c.illness?.contagious) ? 3 : 0);
  if (id === 'physick' && alive(w).some(c => c.illness)) p['someone is ill'] = 10;
  // a handful of settlers rarely needs a clinic yet: physick waits until someone falls ill or the colony grows
  if (BOT.smallColony && id === 'physick' && !alive(w).some(c => c.illness) && alive(w).length < 6) p['usual order'] = 1;
  if (id === 'warehousing' && storages(w).every(b => (bdef(b).storage ?? 0) - Object.values(b.stock).reduce((n, x) => n + (x ?? 0), 0) < 40)) p['storage nearly full'] = 4;
  if (BOT.researchFeasible) {
    const missing = Object.entries(RESEARCH_BY_ID[id].cost).filter(([k, n]) => stockOf(w, k as InputKey) < (n ?? 0));
    if (missing.some(([k]) => !membersOf(k as InputKey).some(r => suppliable(w, r, LADDER)))) p['missing goods with no owned production chain'] = -100;
  }
  void RESEARCH_BY_ID;
  return p;
}
const researchScore = (w: World, id: string) => sumParts(researchParts(w, id));
/** Preserve goal scores; break ties by readiness, study time, then a stable identity. */
function researchChoice(w: World, options: string[]): number {
  const ready = (id: string) => Object.entries(RESEARCH_BY_ID[id].cost).every(([k, n]) => stockOf(w, k as InputKey) >= (n ?? 0));
  return options.map((id, i) => ({ id, i })).sort((a, b) =>
    researchScore(w, b.id) - researchScore(w, a.id) ||
    Number(ready(b.id)) - Number(ready(a.id)) ||
    RESEARCH_BY_ID[a.id].hours - RESEARCH_BY_ID[b.id].hours || a.id.localeCompare(b.id))[0].i;
}
// ---------- Charter effort ----------
/**
 * Rough work to start making a good: 0 when something built makes it, 1 for each owned building still to put up, 3 for
 * each blueprint still to be drafted (luck), and the same again for whatever it's made from. 50 means this map can't.
 */
export function goodCost(w: World, r: ResourceId, depth = 3): number {
  if (['wood', 'berries'].includes(r)) return 0;
  // a building still behind research costs a study (about two), like a draft costs luck
  const step = (id: string) => (built(w).some(b => b.def === id) ? 0 : w.owned.includes(id) ? 1 : researchLeft(w).some(r => r.unlocks.includes(id)) ? 2 : BUILDING_BY_ID[id].draftable ? 3 : 50);
  let best = 50;
  for (const d of BUILDINGS) {
    if (!siteOk(w, d)) continue;
    for (const rec of d.recipes ?? []) {
      if (rec.output !== r) continue;
      let c = step(d.id);
      if (c >= best) continue;
      if (depth <= 0 && Object.keys(rec.inputs).length) continue;
      for (const k of Object.keys(rec.inputs)) c += Math.min(...membersOf(k as InputKey).map(m => goodCost(w, m, depth - 1)));
      best = Math.min(best, c);
    }
  }
  return best;
}
const cheapest = (w: World, goods: ResourceId[]) => Math.min(...goods.map(g => goodCost(w, g)));
/** for the founders' feast: kinds of meal and drink the colony makes now, and the settlers none of them would suit */
function feastGaps(w: World) {
  const making = (cat: 'meal' | 'drink') => (cat === 'meal' ? FEAST_MEALS : FEAST_DRINKS).filter(r => w.res[r] >= 1 || goodCost(w, r) === 0);
  const meals = making('meal'), drinks = making('drink');
  const unsuited = (goods: ResourceId[]) => alive(w).filter(c => !goods.some(g => !c.tastes.dislikes.includes(g)));
  return { meals, drinks, noMeal: unsuited(meals), noDrink: unsuited(drinks) };
}
/** the next kind that would suit the most unsuited settlers, cheapest first */
function nextKind(w: World, cat: 'meal' | 'drink', have: ResourceId[], people: Colonist[]) {
  const options = (cat === 'meal' ? FEAST_MEALS : FEAST_DRINKS).filter(r => !have.includes(r) && goodCost(w, r) < 50);
  return options.sort((a, b) => people.filter(c => !c.tastes.dislikes.includes(b)).length - people.filter(c => !c.tastes.dislikes.includes(a)).length || goodCost(w, a) - goodCost(w, b))[0];
}
/** how far a charter is from done, part by part: the bot picks the charter with the least left to do */
export function charterEffort(w: World, id: string): Record<string, number> {
  const def = charterDef(id)!;
  const parts = def.metric.kind === 'all' ? def.metric.parts : [def.metric];
  const pop = alive(w).length;
  const log = w.moodLog ?? [];
  const mood = log.length ? log.reduce((a, b) => a + b, 0) / log.length : avgMood(w);
  const out: Record<string, number> = {};
  const add = (k: string, v: number) => { if (v) out[k] = Math.round(((out[k] ?? 0) + v) * 10) / 10; };
  for (const p of parts) switch (p.kind) {
    case 'population': add(`${Math.max(0, p.amount - pop)} more settlers`, Math.max(0, p.amount - pop) * 0.4); break;
    case 'avgMood': add(`mood ${Math.round(mood)} → ${p.amount}`, Math.max(0, p.amount - mood) / 4); break;
    case 'stock': {
      const have = p.resources.reduce((n, r) => n + w.res[r], 0);
      if (have < p.amount) add(`make ${p.resources.length > 3 ? 'them' : p.resources.join('/')}`, cheapest(w, p.resources) + 2 * (1 - have / p.amount));
      break;
    }
    case 'variety': {
      const costs = (p.members ?? CATEGORIES[p.category].members).map(r => (w.res[r] >= p.each ? 0 : goodCost(w, r) + 1)).sort((a, b) => a - b).slice(0, p.kinds);
      add(`${p.kinds} kinds of ${p.category}`, costs.reduce((a, b) => a + b, 0));
      break;
    }
    case 'tally': {
      // a tally fills as fast as the town enjoys the goods, so the chain matters more than the count
      if (tallyOf(w, p.how, p.resources) < p.amount) add(`${p.how}: ${p.resources.length > 3 ? 'them' : p.resources.join('/')}`, cheapest(w, p.resources) + 2 + p.amount / 20);
      break;
    }
    case 'renown': {
      const goods = (p.category === 'meal' ? MEALS : CATEGORIES.drink.members).filter(r => renownFor(r) > 0);
      const costs = goods.map(r => goodCost(w, r) + 1).sort((a, b) => a - b).slice(0, p.kinds);
      add(`${p.kinds} kinds of ${p.category} for renown`, costs.reduce((a, b) => a + b, 0) + p.amount / 20);
      break;
    }
    case 'built': {
      const n = built(w).filter(b => b.def === p.def).length;
      if (n < p.amount) add(`${p.amount - n} more ${p.def}s`, (p.amount - n) * 0.7 + (w.owned.includes(p.def) ? 0 : 3) + (BUILDING_BY_ID[p.def].cost.fine ? cheapest(w, CATEGORIES.fine.members) : 0));
      break;
    }
    case 'everyoneBed': add('beds', Math.max(0, pop - beds(w)) * 0.3); break;
    case 'allTable': add('a table for everyone', built(w).some(b => b.def === 'dining') ? 0.5 : w.owned.includes('dining') ? 1.5 : 2.5); if (p.cooked) add('cooked meals for everyone', cheapest(w, MEALS) + 1); break;
    case 'healthy': add('a day with nobody sick', 1); break;
    case 'monument': {
      add('the Hall: planks, quality meals and drinks', cheapest(w, CATEGORIES.fine.members) + cheapest(w, FEAST_MEALS) + cheapest(w, FEAST_DRINKS) + 3);
      // only happy settlers will build it, so a glum town has a long way to go first
      const gate = BUILDING_BY_ID[p.def].moodGate ?? 0;
      if (BOT.hallMood && gate) add(`only settlers at mood ${gate}+ build it (mood is ${Math.round(mood)})`, Math.max(0, gate + 5 - mood) / 2);
      break;
    }
    case 'longTable': {
      add(`${Math.max(0, p.pop - pop)} more settlers`, Math.max(0, p.pop - pop) * 0.4);
      const g = feastGaps(w);
      // each settler no kind on hand would suit needs another kind; a drink at all is the first step
      const drinkStep = !g.drinks.length ? cheapest(w, CATEGORIES.drink.members) : 0;
      const nd = nextKind(w, 'drink', g.drinks, g.noDrink.length ? g.noDrink : alive(w)), nm = nextKind(w, 'meal', g.meals, g.noMeal);
      add('a drink for everyone', drinkStep + (g.noDrink.length || !g.drinks.length ? (nd ? goodCost(w, nd) + 1 : 50) : 0));
      add('a meal for everyone', g.noMeal.length ? (nm ? goodCost(w, nm) + 1 : 50) : 0);
      add('seats for everyone', 1 + Math.max(0, p.pop - built(w).reduce((n, b) => n + (bdef(b).seats ?? 0), 0)) / 6);
      add('nobody sulking', 1);
      break;
    }
  }
  return out;
}

// ---------- Charter chains ----------
/** the goods the current charter is waiting on, by its unfinished parts */
function charterGoods(w: World): ResourceId[] {
  const out: ResourceId[] = [];
  const routedKeys = new Set<string>((BOT.finaleRoutes ? finaleRoutes(w) : []).map(r => r.key));
  const makeable = (r: ResourceId) => suppliable(w, r, LADDER) || BUILDINGS.some(d => w.owned.includes(d.id) && (d.recipes ?? []).some(x => x.output === r));
  for (const p of partsOf(w)) {
    // a count of goods (30 drinks drunk) is cheapest from the shallowest goods: ale before cordial
    if (p.kind === 'stock') out.push(...p.resources.filter(r => w.res[r] < p.amount).sort((a, b) => Number(makeable(b)) - Number(makeable(a)) || (TIER_STAGE[TIER[a] ?? 'plain'] ?? 0) - (TIER_STAGE[TIER[b] ?? 'plain'] ?? 0)).slice(0, 2));
    if (p.kind === 'variety') {
      const have = (p.members ?? CATEGORIES[p.category].members).filter(r => w.res[r] >= p.each);
      const rest = (p.members ?? CATEGORIES[p.category].members).filter(r => !have.includes(r)).sort((a, b) => Number(makeable(b)) - Number(makeable(a)));
      out.push(...rest.slice(0, Math.max(0, p.kinds - have.length)));
    }
    if (p.kind === 'built' && BUILDING_BY_ID[p.def].cost.fine) out.push('planks');
    if (p.kind === 'allTable' && p.cooked && mealTotal(w) < alive(w).length * 3) out.push(...MEALS.filter(makeable).slice(0, 1));
    if (p.kind === 'monument') { const b = w.buildings.find(x => x.def === p.def); const key = Object.keys(b ? (BUILDING_BY_ID[p.def].stages?.[b.stage ?? 0]?.cost ?? {}) : BUILDING_BY_ID[p.def].cost)[0]; if (key && !routedKeys.has(key)) out.push(...membersOf(key as InputKey).filter(makeable).slice(0, 2)); }
    // the pavilion's larder: quality meals and quality drinks, both at once
    if (p.kind === 'longTable') { const pav = w.buildings.find(x => x.def === 'pavilion' && !x.built); if (pav) for (const [k, n] of Object.entries(remainingCost(pav))) if (k !== 'fine' && !routedKeys.has(k) && (n ?? 0) > stockOf(w, k as InputKey)) out.push(...membersOf(k as InputKey).filter(makeable).slice(0, 2)); }
    if (p.kind === 'longTable') {
      // what the feast is missing: a meal and a drink at all, then the kinds that suit the people nothing on hand suits
      const g = feastGaps(w);
      // while the larder is being stocked along routes, the routes are the plan
      if (routedKeys.size && !w.buildings.some(x => x.def === 'pavilion' && x.built)) continue;
      if (!g.meals.length) out.push(...FEAST_MEALS.filter(makeable).slice(0, 1)); else out.push(...g.meals);
      if (!g.drinks.length) { const d = nextKind(w, 'drink', [], alive(w)); if (d) out.push(d); } else out.push(...g.drinks);
      const nd = g.noDrink.length ? nextKind(w, 'drink', g.drinks, g.noDrink) : undefined; if (nd) out.push(nd);
      const nm = g.noMeal.length ? nextKind(w, 'meal', g.meals, g.noMeal) : undefined; if (nm) out.push(nm);
    }
  }
  return [...new Set(out)];
}
/** buildings (owned, on this map) that make a good, best recipe first, and the ones that feed them, gatherers first */
function chainFor(w: World, goods: ResourceId[]): string[] {
  const out: string[] = [];
  const visit = (r: ResourceId, depth: number) => {
    if (depth < 0 || ['wood', 'berries'].includes(r)) return;
    const makers = BUILDINGS.filter(d => w.owned.includes(d.id) && siteOk(w, d) && (d.recipes ?? []).some(x => x.output === r))
      .map(d => ({ d, rec: (d.recipes ?? []).filter(x => x.output === r).sort((a, b) => b.stars - a.stars)[0] }))
      .filter(x => Object.keys(x.rec.inputs).every(k => membersOf(k as InputKey).some(m => suppliable(w, m, LADDER) || ['wood', 'berries'].includes(m))))
      .sort((a, b) => b.rec.stars - a.rec.stars);
    const m = makers[0]; if (!m) return;
    for (const k of Object.keys(m.rec.inputs)) { const ms = membersOf(k as InputKey); const pick = ms.find(x => w.res[x] >= 1) ?? ms.find(x => suppliable(w, x, LADDER)); if (pick) visit(pick, depth - 1); }
    if (!out.includes(m.d.id)) out.push(m.d.id);
  };
  for (const g of goods) visit(g, LADDER);
  return out;
}
/** Choose one owned fine-material route, preserving existing workshops and sites. */
export function fineMaterialChain(w: World): string[] {
  const exists=(id:string)=>w.buildings.some(b=>b.def===id);
  const missing=(ids:string[])=>ids.filter(id=>!exists(id)).length;
  const routes:{ids:string[];maker:string;stars:number}[]=[];
  for(const maker of FINE_MAKERS){
    if(!w.owned.includes(maker)||!siteOk(w,BUILDING_BY_ID[maker]))continue;
    for(const rec of BUILDING_BY_ID[maker].recipes??[]){
      if(!CATEGORIES.fine.members.includes(rec.output))continue;
      const ids:string[]=[];let feasible=true;
      for(const k of Object.keys(rec.inputs)){
        const options=membersOf(k as InputKey).filter(r=>suppliable(w,r,LADDER)).map(r=>chainFor(w,[r]));
        if(!options.length){feasible=false;break;}
        options.sort((a,b)=>missing(a)-missing(b)||a.length-b.length);
        ids.push(...options[0]);
      }
      if(feasible)routes.push({ids:[...new Set([...ids,maker])],maker,stars:rec.stars});
    }
  }
  const progress=(id:string)=>built(w).some(b=>b.def===id)?0:exists(id)?1:2;
  const woodCost=(ids:string[])=>ids.filter(id=>!exists(id)).reduce((n,id)=>n+(BUILDING_BY_ID[id].cost.wood??0),0);
  routes.sort((a,b)=>progress(a.maker)-progress(b.maker)||missing(a.ids)-missing(b.ids)||woodCost(a.ids)-woodCost(b.ids)||b.stars-a.stars);
  return routes[0]?.ids??[];
}
/** the staffing kind a building belongs to ("rawFood" for a forager, "drinks" for a brewery) */
const kindFor = (id: string) => (['forager', 'dock', 'cellar', 'orchard'].includes(id) ? 'rawFood' : id === 'carpenter' ? 'sawmill' : id);
// ---------- Finale routes ----------
/**
 * A finale asks for a category (12 quality meals, 12 quality drinks), and the ladder has several ways to each.
 * The bot picks one way per category: the chain of (workshop, recipe) steps with the fewest worker-hours for what's
 * still owed, through what the colony owns, counting what's in the stores. Workshops not yet built cost a setup
 * allowance. It then works that one chain rather than every recipe that could help, which split the workers
 * across parallel chains. A route sticks until it's no longer possible or another is much cheaper.
 */
export interface RouteStep { def: string; output: ResourceId }
export interface FinaleRoute { key: InputKey; good: ResourceId; qty: number; hours: number; steps: RouteStep[] }
/** experiment switch for the balance tools: workshops ("apothecary") or steps ("apothecary:cordial") the planner won't use */
export const ROUTE_AVOID: string[] = [];
const SETUP_HOURS = { built: 0, site: 12, owned: 30 };
const FEAST_KEYS: InputKey[] = ['feastMeal', 'feastDrink'];
/** what the finale still owes, by category: the stage under way and the stages after it */
export function finaleOwed(w: World): Partial<Record<InputKey, number>> {
  const out: Partial<Record<InputKey, number>> = {};
  const site = w.charter === 'longtable' ? 'pavilion' : w.charter === 'hall' ? 'hall' : null;
  if (!site) return out;
  const b = w.buildings.find(x => x.def === site);
  // a stocked pavilion still owes a drink for each guest nothing in it (or in storage) suits
  // a stocked pavilion still owes a meal and a drink for each guest nothing in it (or in storage) suits, such as
  // someone who arrived after it was stocked
  if (b?.built) { if (site === 'pavilion' && !w.feast?.done) { const un = feastUnservedDrinks(w), um = feastUnservedMeals(w); if (un.length) out.feastDrink = un.length; if (um.length) out.feastMeal = um.length; } return out; }
  const stages = BUILDING_BY_ID[site].stages ?? [];
  const from = b?.stage ?? 0;
  stages.forEach((st, i) => {
    if (i < from) return;
    const cost = i === from && b ? remainingCost(b) : st.cost;
    for (const k of FEAST_KEYS) if (cost[k]) out[k] = (out[k] ?? 0) + (cost[k] ?? 0);
  });
  // whole servings: a larder at 13.87 of 14 still needs one more honey cake made, not a fraction nobody can carry
  for (const k of FEAST_KEYS) if (out[k] !== undefined) { out[k] = Math.ceil(Math.max(0, out[k]! - stockOf(w, k)) - 1e-6); if (out[k]! <= 0) delete out[k]; }
  return out;
}
/** the cheapest way to `qty` of one of `goods` through what the colony owns */
export function cheapestRoute(w: World, goods: ResourceId[], qty: number): { good: ResourceId; hours: number; steps: RouteStep[] } | undefined {
  const avoid = (def: string, out: ResourceId) => ROUTE_AVOID.includes(def) || ROUTE_AVOID.includes(`${def}:${out}`);
  const setup = (def: string) => built(w).some(b => b.def === def) ? SETUP_HOURS.built : w.buildings.some(b => b.def === def) ? SETUP_HOURS.site : SETUP_HOURS.owned;
  const defs = BUILDINGS.filter(d => w.owned.includes(d.id) && siteOk(w, d) && (d.recipes ?? []).length);
  type Way = { hours: number; steps: RouteStep[] };
  const memo = new Map<string, Way | null>();
  const way = (g: ResourceId, q: number, depth: number, path: string[]): Way | null => {
    const need = q - (w.res[g] ?? 0);
    if (need <= 0) return { hours: 0, steps: [] };
    if (depth < 0 || path.includes(g)) return null;
    const key = `${g}|${Math.round(need)}|${depth}`;
    if (memo.has(key)) return memo.get(key)!;
    let best: Way | null = null;
    for (const d of defs) for (const rec of d.recipes ?? []) {
      if (rec.output !== g || avoid(d.id, g)) continue;
      let hours = need / recipeRate(rec), steps: RouteStep[] = [{ def: d.id, output: g }];
      let ok = true;
      for (const [k, amt] of Object.entries(rec.inputs) as [InputKey, number][]) {
        let pick: Way | null = null;
        for (const m of membersOf(k)) { const x = way(m, need * amt, depth - 1, [...path, g]); if (x && (!pick || x.hours < pick.hours)) pick = x; }
        if (!pick) { ok = false; break; }
        hours += pick.hours; steps = [...pick.steps, ...steps];
      }
      if (!ok) continue;
      // a workshop's setup is paid once, however many steps it runs: the inputs' ways already paid for theirs
      if (!steps.slice(0, -1).some(x => x.def === d.id)) hours += setup(d.id);
      if (!best || hours < best.hours) best = { hours, steps };
    }
    memo.set(key, best);
    return best;
  };
  let out: { good: ResourceId; hours: number; steps: RouteStep[] } | undefined;
  for (const g of goods) { const x = way(g, qty, LADDER + 1, []); if (x && (!out || x.hours < out.hours)) out = { good: g, ...x, steps: dedupeSteps(x.steps) }; }
  return out;
}
/**
 * Blueprints that would open a route for a finale category the colony has no way to make yet: one that does it alone,
 * or else either half of the cheapest pair. These rank with the charter's missing links in a draft.
 */
/**
 * The win plan (claude/mumblewood-root-families.md): the fewest blueprints still to draft to finish a tier-2 charter
 * (the one picked, or `charter` when weighing a pick) and then the finale's quality meal and quality drink, on this map.
 * Each good's routes are the sets of drafted buildings that make it; the plan is the cheapest union of a tier-2 route,
 * a meal route and a drink route, counting what's owned as free. The bot drafts toward it from the start, so the
 * charter's buildings are the ones the finale reuses.
 */
export function winPlan(w: World, charter = w.charter): { need: string[]; meal?: ResourceId; drink?: ResourceId } {
  const key = `${w.version}:${w.owned.length}:${charter}:${w.charterTier}`;
  const cached = PLAN_CACHE.get(w);
  if (cached?.key === key) return cached.plan;
  // a building tied to a site (soil, a grove) needs room left on it: a field with its soil all built over is no route
  let best = finalePlan(w, charter, { avoid: ROUTE_AVOID, room: BOT.smallColony });
  // the finale only goes up with people at mood 55: homes and a tavern (a cosy home, a drink) are part of winning, as a
  // player reading the Hall's gate would plan them
  if (BOT.smallColony) best = { ...best, need: [...best.need, ...['cottage', 'tavern'].filter(id => !w.owned.includes(id) && !best.need.includes(id) && usableHere(w, id))] };
  PLAN_CACHE.set(w, { key, plan: best });
  return best;
}
/**
 * Winter drink stores: a finale's quality drinks are made from ale, cider or mead, and those come from crops that
 * yield nothing in winter (field, orchard, apiary). In autumn and through winter, the bot puts by the plain drinks the
 * owed quality drinks will take, the way a player brews before the frost: they stay out of the tavern, and the brewer
 * and the crop keep a hand until the store is full. Null when the plan's drinks don't hang on a crop, or it isn't the
 * season for it.
 */
export function winterDrinks(w: World): { goods: ResourceId[]; need: number; have: number; makers: string[]; crops: string[] } | null {
  if (!BOT.smallColony || (w.charterTier ?? 1) < 2) return null;
  // a charter that counts drinks drunk needs them poured now, not put by for the finale
  const cm = charterDef(w.charter)?.metric, cparts = !cm ? [] : cm.kind === 'all' ? cm.parts : [cm];
  if (cparts.some(p => (p.kind === 'tally' && p.how === 'drunk') || (p.kind === 'renown' && p.category === 'drink'))) return null;
  const s = seasonOf(w);
  if (s.season !== 'autumn' && s.season !== 'winter') return null;
  // the plain drinks the colony's built makers can brew, and the crops behind them
  const goods: ResourceId[] = [], makers: string[] = [], crops: string[] = [];
  // makers built, owned, or on the win plan: the apples can be put by before the press is even drafted
  const planned = [...new Set([...built(w).map(b => b.def), ...w.owned, ...(BOT.winPlan ? winPlan(w).need : [])])];
  for (const def of planned) for (const r of BUILDING_BY_ID[def]?.recipes ?? []) {
    if (!SLOTS.brew.members.includes(r.output)) continue;
    const b = { def };
    const from = (Object.keys(r.inputs) as InputKey[]).flatMap(k => membersOf(k)).flatMap(m => BUILDINGS.filter(d => (d.recipes ?? []).some(x => x.output === m && !Object.keys(x.inputs).length)).map(d => d.id));
    const crop = from.filter(id => yieldIn(id, 'winter') === 0);
    if (!crop.length || !crop.every(id => from.filter(f => yieldIn(f, 'winter') > 0).length === 0)) continue;
    if (!goods.includes(r.output)) goods.push(r.output);
    if (!makers.includes(b.def)) makers.push(b.def);
    for (const c of crop) if (!crops.includes(c) && w.owned.includes(c)) crops.push(c);
  }
  if (!goods.length) return null;
  // what the finale's quality drinks still owe, in plain drinks (two make three), plus a few for the tavern
  const delivered = w.buildings.filter(b => ['hall', 'pavilion'].includes(b.def)).reduce((n, b) => n + ((b.delivered as Record<string, number> | undefined)?.feastDrink ?? 0), 0);
  const owedQ = Math.max(0, Math.max(alive(w).length, FINALE_COLONISTS) - delivered - stockOf(w, 'feastDrink'));
  const need = Math.ceil(owedQ * 2 / 3) + 4;
  const have = goods.reduce((n, g) => n + w.res[g], 0);
  return { goods, need, have, makers, crops };
}
/** from charter 2, a cottage is a comfort that eases strain for everyone in it: worth a draft before the finale */
function cottagePull(w: World, id: string) {
  return BOT.smallColony && id === 'cottage' && (w.charterTier ?? 1) >= 2 && !w.owned.includes('cottage') ? -30 : 0;
}
/** the win plan's drink-route blueprints, from late summer, when the plan's plain drinks come from crops */
function autumnDrinkDrafts(w: World, planNeed: string[]): string[] {
  const s = seasonOf(w);
  if (!(s.season === 'autumn' || (s.season === 'summer' && s.toWinter <= 15))) return [];
  const drinkish = ['brewery', 'ciderpress', 'stillhouse', 'apothecary', 'field', 'orchard', 'apiary', 'herbgarden'];
  return planNeed.filter(id => drinkish.includes(id));
}
const PLAN_CACHE = new WeakMap<World, { key: string; plan: { need: string[]; meal?: ResourceId; drink?: ResourceId } }>();

export function finaleLinks(w: World): string[] {
  const owed = finaleOwed(w), out = new Set<string>();
  const candidates = BUILDINGS.filter(d => d.draftable && !w.owned.includes(d.id) && !ROUTE_AVOID.includes(d.id) && siteOk(w, d) && (d.recipes ?? []).length).map(d => d.id);
  const routeWith = (ids: string[], k: InputKey, qty: number) => { const before = w.owned; w.owned = [...before, ...ids]; try { return cheapestRoute(w, finaleGoods(w, k), qty); } finally { w.owned = before; } };
  for (const [k, qty] of Object.entries(owed) as [InputKey, number][]) {
    const goods = finaleGoods(w, k);
    if (cheapestRoute(w, goods, qty)) continue;
    const singles = candidates.map(id => ({ ids: [id], r: routeWith([id], k, qty) })).filter(x => x.r);
    if (singles.length) { singles.sort((a, b) => a.r!.hours - b.r!.hours); for (const x of singles.slice(0, 2)) out.add(x.ids[0]); continue; }
    let best: { ids: string[]; hours: number } | undefined;
    for (let i = 0; i < candidates.length; i++) for (let j = i + 1; j < candidates.length; j++) {
      const r = routeWith([candidates[i], candidates[j]], k, qty);
      if (r && (!best || r.hours < best.hours)) best = { ids: [candidates[i], candidates[j]], hours: r.hours };
    }
    if (best) for (const id of best.ids) out.add(id);
  }
  return [...out];
}
/** what a route step's recipe takes: the hotpot for a honey cake */
export const stepInputsOf = (x: RouteStep): ResourceId[] => (BUILDING_BY_ID[x.def].recipes ?? []).filter(r => r.output === x.output).flatMap(r => Object.keys(r.inputs).flatMap(k => membersOf(k as InputKey)));
const dedupeSteps = (steps: RouteStep[]) => steps.filter((x, i) => steps.findIndex(y => y.def === x.def && y.output === x.output) === i);
const ROUTES = new WeakMap<World, { hour: number; routes: FinaleRoute[] }>();
/** the routes the bot is working toward the finale, one per category still owed, cached per hour */
export function finaleRoutes(w: World): FinaleRoute[] {
  const hit = ROUTES.get(w); if (hit && hit.hour === Math.floor(w.hour)) return hit.routes;
  const owed = finaleOwed(w), routes: FinaleRoute[] = [];
  const goodsFor = (k: InputKey) => finaleGoods(w, k);
  for (const [k, qty] of Object.entries(owed) as [InputKey, number][]) {
    const fresh = cheapestRoute(w, goodsFor(k), qty);
    const old = hit?.routes.find(r => r.key === k);
    // keep the old route while it still works and nothing is much cheaper: switching wastes what's half-made
    const again = old && goodsFor(k).includes(old.good) ? cheapestRouteVia(w, old, qty) : undefined;
    const pick = again && (!fresh || again.hours <= fresh.hours * 1.3) ? again : fresh;
    if (pick) routes.push({ key: k, qty, ...pick });
  }
  ROUTES.set(w, { hour: Math.floor(w.hour), routes });
  return routes;
}
/**
 * Pushing for the finish: everyday good food stops and its cooks join the routes. Worth it only near the end, and only
 * with mood to spare: the Hall's masons work at 55+, and sulkers (below 20) skip the Long Table.
 */
export function finaleDaysLeft(w: World): number {
  const routes = finaleRoutes(w); if (!routes.length) return Infinity;
  const defs = new Set(routes.flatMap(r => r.steps.map(x => x.def)));
  const hands = Math.max(2, built(w).filter(b => defs.has(b.def)).reduce((n, b) => n + workersAt(w, b.uid).length, 0));
  const [wake, dusk] = workHours(w);
  return routes.reduce((n, r) => n + r.hours, 0) / hands / Math.max(1, dusk - wake);
}
export function pushing(w: World): boolean {
  if (BOT.push === 'never') return false;
  const owed = Object.keys(finaleOwed(w)).length > 0;
  if (!owed) return false;
  if (BOT.push === 'always') return true;
  if (finaleDaysLeft(w) > BOT.pushDays) return false;
  const moods = alive(w).filter(c => !bedridden(c)).map(c => c.mood);
  if (!moods.length) return false;
  return w.charter === 'hall' ? moods.filter(m => m >= 62).length >= moods.length * 0.6 : Math.min(...moods) >= 35;
}
/** the goods that settle what a finale owes in a category: any of them, or, topping up a stocked larder, the drinks the guests still unserved would rather have */
export function finaleGoods(w: World, k: InputKey): ResourceId[] {
  const topUp = k === 'feastDrink' && w.charter === 'longtable' && !!w.buildings.find(x => x.def === 'pavilion')?.built;
  const unserved = topUp ? feastUnservedDrinks(w) : [];
  const liked = membersOf(k).filter(r => unserved.every(c => !c.tastes.dislikes.includes(r)));
  return unserved.length && liked.length ? liked : membersOf(k);
}
/** the same route recosted: the same good from the same final workshop, by whatever way to its inputs is cheapest now */
function cheapestRouteVia(w: World, r: FinaleRoute, qty: number) {
  const last = r.steps.at(-1); if (!last) return undefined;
  const saved = [...ROUTE_AVOID];
  ROUTE_AVOID.push(...BUILDINGS.filter(d => d.id !== last.def && (d.recipes ?? []).some(x => x.output === r.good)).map(d => `${d.id}:${r.good}`));
  try { return cheapestRoute(w, [r.good], qty); } finally { ROUTE_AVOID.length = 0; ROUTE_AVOID.push(...saved); }
}
/** the chain the current charter needs, cached per hour */
const chains = new WeakMap<World, { hour: number; ids: string[] }>();
export function charterChain(w: World): string[] {
  if (!w.charter) return [];
  const c = chains.get(w); if (c && c.hour === Math.floor(w.hour)) return c.ids;
  const ids = chainFor(w, charterGoods(w));
  // the finale's routes: their workshops, gatherers first, ahead of the rest
  if (BOT.finaleRoutes) for (const r of finaleRoutes(w)) for (const x of r.steps) if (!ids.includes(x.def)) ids.unshift(x.def);
  // drinks drunk are drunk at the tavern: it belongs to the chain
  const m = charterDef(w.charter)?.metric, parts = !m ? [] : m.kind === 'all' ? m.parts : [m];
  if (parts.some(p => p.kind === 'tally' && p.how === 'drunk') && w.owned.includes('tavern') && !ids.includes('tavern')) ids.push('tavern');
  chains.set(w, { hour: Math.floor(w.hour), ids });
  return ids;
}

/**
 * How each charter tends to go: its mean lead over the card's average in charters finished, from the decision audit
 * (96 maps, every option played to the end twice; regenerate with `tools/decision-audit.ts priors <samples>` when the
 * charters change). An experienced player's memory: the effort estimate alone picked worse than chance (docs §11).
 */
const CHARTER_PRIOR = { bread: 0.19, woodsmoke: 0.18, firstplanks: 0.13, hotpot: 0.12, settled: 0.07, finecellar: -0.30, rested: -0.38 };
/** experiment switches for the balance tools */
/**
 * Experiment switches for the balance tools. `advisor` makes the bot play from what's on screen (the complaint
 * panel) instead of its own rules; it's off by default because, so far, it plays worse (see the project doc).
 */
export const BOT = { staff: true, foodRules: true, storage: true, winPlan: true, smallColony: true, dailyQuality: true, supperRules: true, urgentClinic: true, clinicWoodBuffer: 10, seasonalStaffing: true, feasibleVariety: true, summerBank: false, summerService: false, fineInputs: true, plannedRoughDemand: true, chainGatherers: true, roughPlanks: true, roughPlankBudget: 12, roughWoodStart: 35, roughWoodStop: 20, roughKeepWinterReserve: false, clothingReserve: false, clothingDeadline: false, clothingBatch: false, researchFeasible: false, populationTargets: false, randomize: [] as string[], blur: {} as Record<string, number>, trade: true, shopsByStore: false, layout: true, hutPull: 0.3, recipes: true, rateStaffing: false, unlockChain: true, ruleGap: true, hallMood: true, varietyRules: true, bankDrinks: true, bankHall: false, chainBeforeWinter: true, effortPick: true, comfortsFirst: false, recruitCap: 99, recruitExtra: 4, comforts: true, abandonAfter: 0, foodDepot: 'food' as false | 'food' | 'meals', laborersPer: 5, advisor: false, gate: true, ranked: true, comfort: 'strict' as 'strict' | 'econ' | 'none', rescue: false, rescueAt: 40, moodBlock: false, reroll: true, variety: false, routes: false, finaleRoutes: true, routeOnlyReserve: true, finaleFare: true, push: 'rule' as 'rule' | 'never' | 'always', pushDays: 3, billOrder: true, downstreamFirst: true, wants: true, chainReserve: true, chainFirst: true, rawCounts: true, skipUnused: true, fineCap: 40, routeGatherers: true, plankFirst: true, charterPlan: true, eventValues: true, moodAt: 45, comfortDraft: 0, comfortBuild: true, stockedGatherers: true, planWeight: 1, priorWeight: 10, charterPrior: CHARTER_PRIOR as Record<string, number>, off: [] as string[], skip: [] as string[] };

// ---------- Explaining the bot ----------
/** the open charter's best work progress so far, and the hour it last grew, per world */
const PROGRESS_SEEN = new WeakMap<World, { charter: string; best: number; hour: number }>();
/**
 * Give up a stuck charter, as a player would: one below the finale whose work hasn't moved for BOT.abandonAfter days
 * (0: never), while
 * the Crown's patience can stand the cost with a couple of days to spare. Slow progress is still progress: only a
 * charter that's gone nowhere is dropped. Not the foreman's call: only the player's.
 */
export function autoAbandon(w: World) {
  // the finale works in long steps (a stage, a stocked larder), so a quiet spell there isn't a stall
  if (!BOT.abandonAfter || !w.charter || w.charterTier >= 3) return;
  const now = workProgress(w), seen = PROGRESS_SEEN.get(w);
  if (!seen || seen.charter !== w.charter || now > seen.best + 1e-6) { PROGRESS_SEEN.set(w, { charter: w.charter, best: Math.max(now, seen?.charter === w.charter ? seen.best : 0), hour: w.hour }); return; }
  if (w.hour - seen.hour < BOT.abandonAfter * 24 || canAbandon(w)) return;
  if (w.patience != null && w.patience - START.patience.abandon < 2 * patiencePerDay(w)) return;
  apply(w, { type: 'abandonCharter' });
}

/** one thing the bot decided and why: each option with its score broken into parts, or a staffing or build step */
export interface BotNote {
  day: number; hour: number; kind: 'decision' | 'staff' | 'build';
  title: string;
  options?: { id: string; score: number; parts: Record<string, number> }[];
  chosen?: string;
  /** "higher" or "lower" score wins */
  better?: 'higher' | 'lower';
  lines?: string[];
}
/** switch on to record why the bot does what it does (tools/explain.ts); off in normal play and the harness */
export const TRACE = { on: false, notes: [] as BotNote[] };
/** Optional diagnostic override, used to replay both choices at an identical encounter. */
export const EVENT_EXPERIMENT: { choose?: (w: World, eventId: string) => number | undefined } = {};
function note(w: World, n: Omit<BotNote, 'day' | 'hour'>) { if (TRACE.on) TRACE.notes.push({ ...n, day: Math.floor(w.hour / 24) + 1, hour: Math.round(hourOfDay(w)) }); }
const sumParts = (p: Record<string, number>) => Object.values(p).reduce((a, b) => a + b, 0);
const depots = new WeakMap<World, number>();
/** what the bot read off the screen this hour; it plays from this rather than from hidden state */
const advice = new WeakMap<World, { hour: number; concerns: Concern[] }>();
export function concernsOf(w: World): Concern[] {
  const a = advice.get(w);
  if (a && a.hour === Math.floor(w.hour)) return a.concerns;
  const concerns = BOT.advisor ? assess(w) : [];
  advice.set(w, { hour: Math.floor(w.hour), concerns });
  return concerns;
}
/** survival problems get fixed at once; comfort fixes wait until food and wood are comfortable, like a player who keeps the lights on first */
const SURVIVAL = ['hungry', 'cold', 'winter', 'coldhomes', 'wood', 'sick', 'beds', 'storage', 'idle-', 'foodflow', 'woodflow', 'slack'];
const comfortable = (w: World) => BOT.comfort === 'none' || (foodTotal(w) >= alive(w).length * 4 && w.res.wood >= 25 && (BOT.comfort === 'econ' || !concernsOf(w).some(c => c.id === 'stretched')))
  // when people are about to walk out, their complaints come first, whatever it costs
  || (BOT.rescue && (avgMood(w) < BOT.rescueAt || alive(w).some(c => c.sulking)));
/** the concerns the bot is acting on this hour: the top few, with comfort ones waiting for a healthy economy */
export const actedConcerns = (w: World, top = 4) => concernsOf(w)
  .filter(c => !BOT.skip.some(k => c.id.startsWith(k)))
  .filter(c => !BOT.gate || SURVIVAL.some(k => c.id.startsWith(k)) || comfortable(w))
  .slice(0, top);
const fixesOf = (w: World, top = 4) => actedConcerns(w, top).flatMap(c => c.fixes).filter(f => !BOT.off.includes(Object.keys(f)[0]));

/** how far along a charter would already be if picked now, 0..1 */
function progressIf(w: World, id: string) {
  const saved = { charter: w.charter, holds: w.charterHolds, log: w.moodLog };
  w.charter = id; w.charterHolds = []; w.moodLog = [];
  const r = charterProgress(w)?.ratio ?? 0;
  w.charter = saved.charter; w.charterHolds = saved.holds; w.moodLog = saved.log;
  return r;
}
const charterKind = (w: World) => charterDef(w.charter)?.metric.kind;
const day = (w: World) => Math.floor(w.hour / 24) + 1;

export function autoDecide(w: World, style: 'greedy' | 'random' = 'greedy', rand = Math.random, stopAt?: Decision['kind']) {
  while (w.decisions.length) {
    const d = w.decisions[0];
    // a tool stepping in on this kind of card (tools/option-value.ts) takes it from here
    if (stopAt && d.kind === stopAt) return;
    // An acknowledgement consumes no choice RNG and changes no strategy or rewards.
    if (d.kind === 'charter-complete') { apply(w, { type: 'resolve', option: 0 }); continue; }
    let option = 0;
    // this kind of choice made at random: the whole control (style 'random'), or one kind at a time (BOT.randomize) to see what it's worth
    // or now and then (BOT.blur): how carelessly a player of some skill makes this kind of choice
    const rnd = style === 'random' || BOT.randomize.includes(d.kind) || ((BOT.blur[d.kind] ?? 0) > 0 && rand() < BOT.blur[d.kind]);
    if (d.kind === 'errand') {
      // send a healthy laborer, or the best-skilled person if the job uses a skill
      const e = w.errands.find(x => x.id === d.errandId);
      const pool = alive(w).filter(c => !c.illness && c.errand == null);
      const best = pool.sort((a, b) => (e?.skill ? b.skills[e.skill] - a.skills[e.skill] : 0) + (Number(tradeOf(w, a) != null) - Number(tradeOf(w, b) != null)) * 2)[0];
      option = style === 'random' && rand() < 0.3 ? 0 : best?.id ?? 0;
    } else if (d.kind === 'research') {
      option = rnd ? Math.floor(rand() * d.options.length) : BOT.researchFeasible ? researchChoice(w, d.options) : d.options.map(id => researchScore(w, id)).reduce((b, s, i, arr) => (s > arr[b] ? i : b), 0);
      if (TRACE.on) note(w, { kind: 'decision', title: 'Research pick', better: 'higher', chosen: d.options[option], options: d.options.map(id => ({ id, parts: researchParts(w, id), score: researchScore(w, id) })) });
    } else if (d.kind === 'trade') {
      if (rnd) randomTrade(w, rand); else if (BOT.trade) botTrade(w);
    } else if (rnd) {
      // the control: any option at random (a recruit offer can be sent away too), never one it can't pay for
      const n = d.kind === 'event' ? 2 : d.kind === 'recruit' ? 4 : d.options.length;
      option = Math.floor(rand() * n);
      if (d.kind === 'recruit' && (option >= 3 || (d.options[option]?.fee ?? 0) > w.gold)) option = 99;
    } else if (d.kind === 'charter') {
      // prefer charters we're already close to; long mood holds are a gamble
      // the charter with the least left to do: each condition's gap, and the buildings and drafts its goods still need
      const scoreParts = (id: string): Record<string, number> => {
        const parts = BOT.effortPick ? charterEffort(w, id) : { 'progress already (×−3)': -progressIf(w, id) * 3 };
        // a tier-2 charter whose buildings the finale reuses: the drafts the whole win still needs after picking it
        if (BOT.winPlan && BOT.charterPlan && d.tier === 2) parts['drafts left to win'] = winPlan(w, id).need.length * BOT.planWeight;
        // a player's memory of how each charter tends to go (BOT.charterPrior: its lead in charters finished, from the
        // decision audit), worth priorWeight points of effort per charter of lead
        const prior = BOT.charterPrior[id] ?? 0;
        if (BOT.priorWeight && prior) parts['how it tends to go'] = Math.round(-prior * BOT.priorWeight * 10) / 10;
        return parts;
      };
      const score = (id: string) => sumParts(scoreParts(id));
      option = d.options.map(score).reduce((b, s, i, arr) => (s < arr[b] ? i : b), 0);
      if (TRACE.on) note(w, { kind: 'decision', title: `Charter pick (tier ${d.tier})`, better: 'lower', chosen: d.options[option], options: d.options.map(id => ({ id, parts: scoreParts(id), score: score(id) })) });
    } else if (d.kind === 'blueprint') {
      const helpers = charterHelpers(w.charter);
      const planNeed = BOT.winPlan ? winPlan(w).need : [];
      // in autumn the plan's drink route comes first when it runs on crops: the brewing has to be done before the frost
      const drinkFirst = BOT.smallColony ? autumnDrinkDrafts(w, planNeed) : [];
      // the one blueprint the charter's cheapest route is still missing (a mill for the dough) beats any helper
      const links = [...draftLinks(w), ...(BOT.finaleRoutes ? finaleLinks(w) : [])];
      // a second plank maker isn't a help to First planks once one is owned: one sawmill is enough for a small colony
      const feedable = (id: string) => (id !== 'smokehouse' || ['dock', 'cellar', 'forager'].some(x => w.owned.includes(x))) && !(BOT.smallColony && FINE_MAKERS.includes(id) && FINE_MAKERS.some(f => f !== id && w.owned.includes(f)));
      // a blueprint that needs planks is dead weight until there's a sawmill; a tavern without a brewery serves nothing
      const usableParts = (id: string): Record<string, number> => ({
        'needs planks, nothing makes them': BUILDING_BY_ID[id].cost.fine && !FINE_MAKERS.some(f => w.owned.includes(f) && usableHere(w, f)) && !FINE_MAKERS.includes(id) ? 6 : 0,
        'tavern with no drink maker': id === 'tavern' && !DRINK_MAKERS.some(d => w.owned.includes(d)) ? 3 : 0,
        // a gatherer is worth more once something owned turns its harvest into a drink; a drink maker is worth more when its best recipe can be fed here
        'feeds a workshop we own': -(BUILDING_BY_ID[id].needs && (BUILDING_BY_ID[id].recipes ?? []).some(r => w.owned.some(d => (BUILDING_BY_ID[d].recipes ?? []).some(x => Object.keys(x.inputs).includes(r.output)))) ? 6 : 0),
        // a workshop nothing owned can feed yet (a kiln before a clay pit) waits behind the rest
        'nothing owned can feed it': BUILDING_BY_ID[id].recipes && !usableHere(w, id) ? 5 : 0,
        'drink maker that can be fed': -drinkFed(id),
      });
      const noPlanks = (id: string) => BOT.smallColony && FINE_MAKERS.includes(id) && usableHere(w, id) && !FINE_MAKERS.some(f => w.owned.includes(f) && usableHere(w, f));
      const drinkFed = (id: string) => (DRINK_MAKERS.includes(id) && (BUILDING_BY_ID[id].recipes ?? []).filter(r => r.stars >= 2).some(r => Object.keys(r.inputs).every(k => gatherersOf(w, k).length || BUILDINGS.some(d => d.draftable && siteOk(w, d) && (d.recipes ?? []).some(x => x.output === k)))) ? 2 : 0);
      const asked = fixesOf(w, 3).filter((f): f is { draft: string } => 'draft' in f).map(f => f.draft);
      const usable = (id: string) => sumParts(usableParts(id));
      const wantsAsk = wantedBuildings(w).filter(id => !w.owned.includes(id));
      const rankParts = (id: string): Record<string, number> => ({
        // every workshop past the stew kitchen costs planks: with no plank maker, the plan's buildings can't go up at all
        'nothing makes planks yet': noPlanks(id) ? -300 : 0,
        'efficient fine-material upgrade': BOT.roughPlanks && !built(w).some(b => FINE_MAKERS.includes(b.def) && !blockedReason(w,b)) && FINE_MAKERS.includes(id) && usableHere(w,id) ? -120 : 0,
        'the charter\u2019s route waits on it': links.includes(id) ? -110 : 0,
        'on the win plan': BOT.winPlan && planNeed.includes(id) ? -95 : 0,
        'brew before the frost': drinkFirst.includes(id) ? -12 : 0,
        'a cosy home eases the frontier': cottagePull(w, id),
        'helps the charter': helpers.includes(id) && feedable(id) ? -100 + helpers.indexOf(id) : 0,
        'a note asks for it': asked.includes(id) ? -50 + asked.indexOf(id) : 0,
        'settlers want it': wantsAsk.includes(id) ? -40 + wantsAsk.indexOf(id) : 0,
        'standing priority': BLUEPRINT_PRIORITY.indexOf(id),
        ...usableParts(id),
        ...(BOT.routes ? { 'new kinds it unlocks (×3)': -newKinds(w, id) * 3 } : {}),
      });
      const rank = (id: string) => (noPlanks(id) ? -300 : 0) + (drinkFirst.includes(id) ? -12 : 0) + cottagePull(w, id) + (BOT.winPlan && planNeed.includes(id) ? -95 : 0) + (links.includes(id) ? -110 : 0) + (helpers.includes(id) && feedable(id) ? -100 + helpers.indexOf(id) : 0) + (asked.includes(id) ? -50 + asked.indexOf(id) : 0) + (wantsAsk.includes(id) ? -40 + wantsAsk.indexOf(id) : 0) + BLUEPRINT_PRIORITY.indexOf(id) + usable(id);
      // nothing on offer the colony is missing and wants: pay for a reroll while gold stays comfortable
      const core = ['sawmill', 'tavern', 'cottage', 'pieoven', 'stage', 'bathhouse', 'dock', ...(DRINK_MAKERS.some(x => w.owned.includes(x)) ? [] : DRINK_MAKERS)];
      const wanted = (id: string) => planNeed.includes(id) || links.includes(id) || (helpers.includes(id) && feedable(id)) || asked.includes(id) || wantsAsk.includes(id) || (core.includes(id) && usable(id) < 6);
      if (BOT.reroll && !d.options.some(wanted) && w.gold >= rerollCost(w) + 20) {
        const offered = d.options.join(', ');
        if (!apply(w, { type: 'reroll' })) { note(w, { kind: 'decision', title: 'Blueprint reroll', lines: [`nothing wanted in ${offered}; ${Math.floor(w.gold)} gold covers the ${rerollCost(w) - 10} reroll`] }); continue; }
      }
      // routes: credit for each new kind of meal, drink or fine material the blueprint makes feedable right away
      // an experiment (BOT.comfortDraft): comforts against the frontier's wear drafted early, before the charter's own needs
      const comfortPull = (id: string) => (BOT.comfortDraft && COMFORT_DRAFTS.includes(id) && !w.owned.includes(id) && !(id !== 'tavern' && DRINK_MAKERS.includes(id) && DRINK_MAKERS.some(x => w.owned.includes(x))) ? -BOT.comfortDraft : 0);
      const rank2 = (id: string) => rank(id) + comfortPull(id) - (BOT.routes ? newKinds(w, id) * 3 : 0) + (ROUTE_AVOID.includes(id) ? 1000 : 0);
      option = d.options.map(rank2).reduce((best, p, i, arr) => (p < arr[best] ? i : best), 0);
      if (TRACE.on) note(w, { kind: 'decision', title: 'Blueprint pick', better: 'lower', chosen: d.options[option], options: d.options.map(id => ({ id, parts: rankParts(id), score: rank2(id) })) });
    } else if (d.kind === 'perk') {
      const score = (id: string) => sumParts(perkParts(w, id));
      option = d.options.map(score).reduce((best, v, i, arr) => (v > arr[best] ? i : best), 0);
      if (TRACE.on) note(w, { kind: 'decision', title: 'Cornerstone pick', better: 'higher', chosen: d.options[option], options: d.options.map(id => ({ id, parts: perkParts(w, id), score: score(id) })) });
    } else if (d.kind === 'recruit') {
      const score = (c: typeof d.options[number]) => (c.fee ? (w.gold >= c.fee + 15 ? 3 : -99) : 0) + (c.traits.includes('sunny') ? 2 : 0) + (c.traits.includes('diligent') ? 1 : 0)
        - (c.traits.includes('grumbler') ? 2 : 0) - (c.traits.includes('drama') ? 1 : 0) - (c.traits.includes('vain') ? 1 : 0)
        // wants the colony can already meet make a happy newcomer; ones it can't will cost mood as the town grows
        + (BOT.wants ? (c.wants ?? []).reduce((n, id) => n + (wantSupported(w, id) ? 2 : -1), 0) : 0);
      const bestI = d.options.map(score).reduce((b, s, i, arr) => (s > arr[b] ? i : b), 0);
      const kind = charterKind(w);
      // charters ask for a population as one of their parts
      const popPart = partsOf(w).map(p => (p.kind === 'population' ? p.amount : p.kind === 'longTable' ? p.pop : 0)).reduce((a, b) => Math.max(a, b), 0);
      const wantsPeople = kind === 'population' || (popPart > 0 && alive(w).length < popPart + 1);
      // mood charters: every settler past 8 adds strain, so take only as many as the charter needs
      const m = charterDef(w.charter)?.metric as { pop?: number } | undefined;
      const cap = BOT.recruitCap || (BOT.populationTargets ? [6, 11, 15][Math.min(2, w.charterTier - 1)] : (popPart ? Math.max(popPart + BOT.recruitExtra, 8) : 12));
      // only take on mouths the larder can feed
      const raw = rawStock(w) + mealTotal(w);
      const ws = winterStores(w);
      const fed = raw > alive(w).length * 3 && (ws.food === 0 || raw >= ws.food * 0.9);
      const ok = alive(w).length < cap && alive(w).length < beds(w) + 2 && (wantsPeople || avgMood(w) > 40) && fed;
      option = ok ? bestI : 99;
      if (TRACE.on) {
        const tp = (c: typeof d.options[number]) => Object.fromEntries(c.traits.filter(t => ['sunny', 'diligent', 'grumbler', 'drama', 'vain'].includes(t)).map(t => [t, t === 'sunny' ? 2 : t === 'diligent' ? 1 : t === 'grumbler' ? -2 : -1]));
        const checks = [`colonists ${alive(w).length} < cap ${cap}: ${alive(w).length < cap ? 'yes' : 'no'}`, `beds ${beds(w)} + 2 > colonists: ${alive(w).length < beds(w) + 2 ? 'yes' : 'no'}`, `charter wants people or mood ${Math.round(avgMood(w))} > 40: ${wantsPeople || avgMood(w) > 40 ? 'yes' : 'no'}`, `food ${Math.floor(raw)} > 3 per colonist: ${fed ? 'yes' : 'no'}`];
        note(w, { kind: 'decision', title: 'Recruit', better: 'higher', chosen: ok ? d.options[bestI].name : 'sent them all away', lines: checks, options: d.options.map(c => ({ id: c.name, parts: tp(c), score: score(c) })) });
      }
    } else if (d.kind === 'event') {
      const ev = EVENTS.find(e => e.id === d.eventId)!;
      option = BOT.eventValues && SECOND_BETTER[ev.id]?.(w) ? 1 : canPay(w, ev.options[0].effect) ? 0 : 1;
      option = EVENT_EXPERIMENT.choose?.(w, d.eventId) ?? option;
      if (TRACE.on) note(w, { kind: 'decision', title: `Event: ${ev.title}`, chosen: ev.options[option].label, lines: [`can pay for "${ev.options[0].label}": ${option === 0 ? 'yes' : 'no'}`] });
    }
    apply(w, { type: 'resolve', option });
  }
}

/** how much of each good the current charter still wants: stock and variety targets, the feast's meals and drinks, a monument's goods */
function charterShort(w: World): Partial<Record<ResourceId, number>> {
  const out: Partial<Record<ResourceId, number>> = {};
  const add = (r: ResourceId, n: number) => { if (n > 0) out[r] = Math.max(out[r] ?? 0, n); };
  const pop = alive(w).length;
  for (const p of partsOf(w)) {
    if (p.kind === 'stock') { const short = p.amount - p.resources.reduce((n, r) => n + w.res[r], 0); for (const r of p.resources) add(r, short); }
    if (p.kind === 'variety') {
      const members = (p.members ?? CATEGORIES[p.category].members), full = members.filter(r => w.res[r] >= p.each).length;
      for (const r of members.filter(r => w.res[r] < p.each).sort((a, b) => w.res[b] - w.res[a]).slice(0, Math.max(0, p.kinds - full))) add(r, p.each - w.res[r]);
    }
    if (p.kind === 'longTable') { for (const r of FEAST_DRINKS) add(r, Math.ceil(pop / 2) - w.res[r]); for (const r of FEAST_MEALS) add(r, pop - w.res[r]); }
    if (p.kind === 'monument') { const b = w.buildings.find(x => x.def === p.def && !x.built); if (b) for (const [k, n] of Object.entries(remainingCost(b))) for (const r of membersOf(k as InputKey)) add(r, (n ?? 0) - w.res[r]); }
  }
  return out;
}
/** goods any part of the current charter counts, so the bot never sells them */
function charterCounts(w: World): Set<ResourceId> {
  const out = new Set<ResourceId>();
  if (alive(w).some(c => (c.coatHours ?? 0) <= 0)) out.add('coats');
  for (const p of partsOf(w)) {
    if (p.kind === 'stock') p.resources.forEach(r => out.add(r));
    if (p.kind === 'variety') (p.members ?? CATEGORIES[p.category].members).forEach(r => out.add(r));
    if (p.kind === 'longTable' || p.kind === 'monument') [...MEALS, ...CATEGORIES.drink.members, ...CATEGORIES.fine.members].forEach(r => out.add(r));
  }
  return out;
}
/**
 * At the caravan: sell what's spare, buy what the charter is short of, and a blueprint when one helps the charter or
 * fills a gap the bot would draft for anyway.
 */
function botTrade(w: World) {
  const t = w.caravan; if (!t) return;
  const pop = alive(w).length, ws = winterStores(w), counted = charterCounts(w);
  const keep = (r: ResourceId): number => {
    if (r === 'wood') return Math.max(80, ws.wood + 40);
    if (RAW_FOODS.includes(r)) return Math.max(pop * 4, ws.food * 0.6);
    if (MEALS.includes(r)) return pop * 2;
    if (CATEGORIES.drink.members.includes(r)) return pop * 2;
    if (CATEGORIES.remedy.members.includes(r)) return 10;
    if (CATEGORIES.fine.members.includes(r)) return planksWanted(w) + 20;
    return 30;
  };
  const sold: string[] = [], bought: string[] = [];
  for (const { id: r } of RESOURCES) {
    if (counted.has(r)) continue;
    const spare = Math.floor(w.res[r] - keep(r));
    if (spare >= 5 && !apply(w, { type: 'sell', res: r, n: spare })) sold.push(r);
  }
  const short = charterShort(w);
  for (const [r, item] of Object.entries(t.stock) as [ResourceId, { n: number; price: number }][]) {
    const want = Math.ceil(short[r] ?? 0);
    if (want > 0 && item.n > 0 && !apply(w, { type: 'buy', res: r, n: Math.min(want, item.n) })) bought.push(r);
  }
  const uncoated = alive(w).filter(c => (c.coatHours ?? 0) <= 0).length;
  const coats = t.stock.coats;
  if (coats && uncoated > w.res.coats && seasonOf(w).toWinter <= 10) {
    const n = Math.min(Math.ceil(uncoated - w.res.coats), coats.n, Math.max(0, Math.floor((w.gold - 30) / coats.price)));
    if (n > 0 && !apply(w, { type: 'buy', res: 'coats', n })) bought.push('coats');
  }
  const helpers = charterHelpers(w.charter);
  const core = ['sawmill', 'tavern', 'cottage', 'pieoven', 'dock', ...DRINK_MAKERS];
  for (const bp of [...t.blueprints].sort((a, b) => Number(helpers.includes(b.id)) - Number(helpers.includes(a.id)))) {
    const useful = (helpers.includes(bp.id) || core.includes(bp.id) || (BOT.roughPlanks && FINE_MAKERS.includes(bp.id) && !built(w).some(b => FINE_MAKERS.includes(b.def)))) && usableHere(w, bp.id);
    if (useful && w.gold >= bp.price && !apply(w, { type: 'buyBlueprint', id: bp.id })) bought.push(bp.id);
  }
  if (TRACE.on) note(w, { kind: 'decision', title: 'Caravan', lines: [`sold ${sold.join(', ') || 'nothing'}; bought ${bought.join(', ') || 'nothing'}; ${Math.floor(w.gold)} gold left`] });
}

/** the control's trading: a few random sales and purchases, with no thought for what the colony needs */
function randomTrade(w: World, rand: () => number) {
  const t = w.caravan; if (!t) return;
  const have = RESOURCES.filter(r => w.res[r.id] >= 2);
  for (let i = 0; i < 2 && have.length; i++) { const r = have[Math.floor(rand() * have.length)].id; if (rand() < 0.5) apply(w, { type: 'sell', res: r, n: Math.floor(w.res[r] / 2) }); }
  const wares = Object.keys(t.stock) as ResourceId[];
  if (wares.length && rand() < 0.5) apply(w, { type: 'buy', res: wares[Math.floor(rand() * wares.length)], n: 5 });
  if (t.blueprints.length && rand() < 0.25) apply(w, { type: 'buyBlueprint', id: t.blueprints[0].id });
}

/** what a cornerstone is worth to this colony now: a standing value, and the run's own circumstances for the ones that depend on them */
const PERK_BASE: Record<string, number> = {
  ironWill: 18, postRider: 16, saintsDay: 16, warmHearth: 14, lumberGuild: 14, barnRaising: 13, overtime: 13,
  hearthkeepers: 8, communalPot: 6, hearthSongs: 2, crownsFavour: 6, merchantsFavour: 8, rootCellars: 7,
  pilgrimsRoad: 5, openRoad: 3, rentCollector: 2, brewersGuild: 0, fishingRights: 0, masonsLodge: 0, bakersRow: 0,
};
function perkParts(w: World, id: string): Record<string, number> {
  const p: Record<string, number> = { 'standing value': PERK_BASE[id] ?? 0 };
  const chain = w.charter ? charterChain(w) : [];
  const working = (ds: string[]) => ds.filter(d => built(w).some(b => b.def === d && workersAt(w, b.uid).length)).length;
  const guild = GUILD_BOOST[id];
  if (guild) { const n = guild.filter(d => chain.includes(d)).length; if (n) p['the charter runs on it'] = 18 + 2 * n; if (working(guild)) p['already at work'] = 6 * working(guild); }
  if (id === 'hearthSongs' && built(w).some(b => b.def === 'tavern')) p['there is a tavern'] = 13;
  if (id === 'communalPot' && built(w).some(b => b.def === 'kitchen')) p['meals are cooked'] = 6;
  if (id === 'hearthkeepers' && seasonOf(w).toWinter <= 12) p['winter is close'] = 6;
  if (id === 'crownsFavour' && w.chartersDone.length < 2) p['stipends still to come'] = 8;
  return p;
}

/**
 * Events whose second answer measures better (tools/option-value.ts: each answer played ten days on). In a short run
 * food is scarce and gold cheap: slip the inspector gold rather than meals, let the blight run rather than burn the
 * crop, and a couple of days' mood beats a little gold or fish.
 */
const SECOND_BETTER: Record<string, (w: World) => boolean> = {
  inspector: w => w.gold >= 25, blight: () => true, purse: () => true, frogs: () => true,
};
function canPay(w: World, effect: string) {
  const food = rawStock(w) + mealTotal(w);
  switch (effect) {
    case 'payFood20': return food > 60;
    case 'feverSendOff': return food >= 10 + alive(w).length * 2;
    case 'bardPlay': return drinkTotal(w) >= 6;
    case 'pigeonBribe': return w.res.berries >= 15;
    case 'wedding': return mealTotal(w) >= 8 && drinkTotal(w) >= 5;
    case 'outhouseFix': return w.res.planks >= 10;
    case 'peddlerPlanks': return w.res.wood >= 50;
    case 'relic': return w.gold >= 30;
    case 'taxPay': return w.gold >= 12;
    case 'buskerPay': return w.gold >= 25 && w.strain >= 5;
    case 'tollPay': return w.gold >= 30;
    case 'inspectorMeals': return mealTotal(w) >= 15 + alive(w).length;
    case 'blightBurn': return ['field', 'orchard'].some(id => built(w).some(b => b.def === id && workersAt(w, b.uid).length));
    // a free skilled hand costs 10 patience: worth it with patience to spare and a bed for him
    case 'deserterTake': return beds(w) > alive(w).length && w.strain < 10 && (w.patience == null || w.patience > 50) && (!BOT.populationTargets || alive(w).length < [6, 11, 15][Math.min(2, w.charterTier - 1)]);
    case 'authorHost': return mealTotal(w) >= alive(w).length * 2;
    // strain trades: worth it once strain bites, if the larder or woodpile can spare it
    case 'lettersRead': return edibleTotal(w) >= 15 + alive(w).length * 2;
    case 'bonfire': return w.res.wood >= 40;
    case 'moonDance': return mealTotal(w) >= alive(w).length * 2 && w.strain >= 5;
    default: return true;
  }
}

/** Lay out blueprints the colony can afford, at most two construction sites at a time. Called hourly. */
// ---------- Staffing by need ----------
// Food and wood are staffed from what the colony actually uses and what a worker actually brings in, read off the
// ledger, not from thresholds: (daily use + a refill toward a target stock over a couple of days) / output per worker.
// Off by default (BOT.rateStaffing): over 100 runs it kept colonies safer (18% collapse against 28%) but held so many
// hands on food and wood that charters crawled (21% wins at day 81 against 33% at day 59). The thresholds it replaces
// let stocks run thin, which frees people for the charter. Worth another look once layouts cut gatherers' walking.
const RAW_MAKERS = ['forager', 'dock', 'cellar', 'orchard'];
interface EconMemory { day: number; woodUse: number[]; rawUse: number[]; staff: { wood: number; raw: number }[] }
const econMemory = new WeakMap<World, EconMemory>();
const sumKeys = (ld: Record<string, number>, test: (good: string, src: string) => boolean) =>
  Object.entries(ld).reduce((n, [k, v]) => { const [g, s] = k.split(':'); return s && test(g, s) ? n + v : n; }, 0);
/** once an hour: who works the food and wood jobs, and at each dawn yesterday's use */
function rememberEconomy(w: World) {
  const m = econMemory.get(w) ?? { day: 0, woodUse: [], rawUse: [], staff: [] };
  econMemory.set(w, m);
  const at = (ids: string[]) => alive(w).filter(c => { const j = buildingByUid(w, c.job); return !!j && ids.includes(j.def); }).length;
  m.staff.push({ wood: at(['woodcutter']), raw: at(RAW_MAKERS) }); if (m.staff.length > 24) m.staff.shift();
  if (day(w) !== m.day) {
    m.day = day(w);
    const ld = lastDay(w), scale = 24 / lastDayHours(w);
    m.woodUse.push(sumKeys(ld, (g, s) => g === 'wood' && s.startsWith('-')) * scale); if (m.woodUse.length > 3) m.woodUse.shift();
    m.rawUse.push(sumKeys(ld, (g, s) => RAW_FOODS.includes(g as ResourceId) && s.startsWith('-')) * scale); if (m.rawUse.length > 3) m.rawUse.shift();
  }
}
/** workers wanted on wood and on raw food, and why (for explaining) */
export function staffByNeed(w: World): { woodcutter: number; rawFood: number; why: string } {
  const m = econMemory.get(w);
  const pop = alive(w).length, ws = winterStores(w), ld = lastDay(w), scale = 24 / lastDayHours(w);
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  const staffAvg = (k: 'wood' | 'raw') => avg((m?.staff ?? []).map(x => x[k]));
  // what one worker brings in a day, from the last day's output, or a modest guess before there's any to go on
  const perWorker = (made: number, k: 'wood' | 'raw', guess: number) => ((m?.staff.length ?? 0) >= 12 && staffAvg(k) >= 0.5 ? Math.max(guess * 0.4, made * scale / staffAvg(k)) : guess);
  // wood: today's use or the last few days' (construction comes in lumps), plus what open building sites still need
  const woodUse = Math.max(sumKeys(ld, (g, s) => g === 'wood' && s.startsWith('-')) * scale, avg(m?.woodUse ?? []), 4);
  const siteWood = sites(w).reduce((n, b) => n + (remainingCost(b).wood ?? 0), 0);
  const woodTarget = Math.max(30, ws.wood) + siteWood;
  const woodRefill = Math.max(-woodUse * 0.5, (woodTarget - w.res.wood) / 2);
  const woodPer = perWorker(sumKeys(ld, (g, s) => g === 'wood' && s === '+woodcutter'), 'wood', 6);
  const woodcutter = Math.max(1, Math.ceil((woodUse + woodRefill) / woodPer));
  // raw food: eaten, cooked and spoiled; the target covers a few days for everyone and what winter wants put by
  const rawUse = Math.max(sumKeys(ld, (g, s) => RAW_FOODS.includes(g as ResourceId) && s.startsWith('-')) * scale, avg(m?.rawUse ?? []), pop * 1.2);
  const rawTarget = Math.max(pop * 3, ws.food - mealTotal(w));
  const rawRefill = Math.max(-rawUse * 0.5, (rawTarget - rawStock(w)) / 2);
  const rawPer = perWorker(sumKeys(ld, (g, s) => RAW_FOODS.includes(g as ResourceId) && RAW_MAKERS.some(r => s === `+${r}`)), 'raw', 7);
  const rawFood = Math.max(1, Math.ceil((rawUse + rawRefill) / rawPer));
  return { woodcutter, rawFood, why: `wood: use ${woodUse.toFixed(0)}/day, stock ${Math.floor(w.res.wood)} of ${Math.round(woodTarget)}, ${woodPer.toFixed(1)} per worker → ${woodcutter} · raw food: use ${rawUse.toFixed(0)}/day, stock ${Math.floor(rawStock(w))} of ${Math.round(rawTarget)}, ${rawPer.toFixed(1)} per worker → ${rawFood}` };
}

/** Disable new construction when a caller manages a bounded project budget; staffing and food rules still run. */
export function autoBuild(w: World, options: { construction?: boolean } = {}) {
  rememberEconomy(w);
  autoAbandon(w);
  // the caravan is in: send someone over (the trade card then comes when they get there)
  if (BOT.trade && w.caravan && !w.caravan.visited && w.caravan.leaves - w.hour > 3) apply(w, { type: 'visitCaravan' });
  if (BOT.recipes && !(w.foreman && FOREMAN_SCOPE.recipes)) manageRecipes(w);
  const kind = charterKind(w);
  // the Hall's timber stage: planks are saved until it has its 30, then the rest of the colony may spend them
  const hallSite = w.buildings.find(b => b.def === 'hall' && !b.built && (b.stage ?? 0) === 0 && ((remainingCost(b) as Record<string, number>).fine ?? 0) > 0);
  const saving: ResourceId[] = hallSite ? ['planks'] : w.charter === 'firstplanks' ? ['wood', 'planks'] : [];
  const pop = alive(w).length;
  const count = (id: string) => w.buildings.filter(b => b.def === id).length;
  const reserveChain = BOT.clothingReserve && winterClothingGoal(w) > 0 ? clothingChain(w) : [];
  w.constructionReserve = reserveChain.length ? {
    defs: reserveChain,
    fine: reserveChain.reduce((sum, id) => {
      if (built(w).some(b => b.def === id)) return sum;
      const site = sites(w).find(b => b.def === id);
      return sum + (site ? remainingCost(site).fine ?? 0 : BUILDING_BY_ID[id].cost.fine ?? 0);
    }, 0),
    until: w.hour + seasonOf(w).toWinter * 24 - hourOfDay(w),
  } : undefined;
  // running low on food opens an extra site, so a new forager never waits behind flowerbeds
  const maxSites = 2 + (foodTotal(w) < pop * 4 ? 1 : 0);
  if (options.construction !== false && sites(w).length < maxSites) {
    const want: string[] = [];
    // wood is the economy: keep about one woodcutter per three settlers, more while short

    const pendingBeds = sites(w).reduce((n, b) => n + (BUILDING_BY_ID[b.def].beds ?? 0), 0);
    // a research desk early, so the study of kitchens and dining halls can start
    if (w.research && w.owned.includes('desk') && count('desk') === 0 && researchLeft(w).length) want.push('desk');
    if (beds(w) + pendingBeds < pop + 1) want.push(w.owned.includes('cottage') && cottageOk(w) && !saving.includes('planks') ? 'cottage' : 'leanto');
    for (const id of clothingChain(w)) if (count(id) === 0) want.push(id);
    // what people are complaining about comes next, biggest complaint first
    for (const f of fixesOf(w)) if ('build' in f && f.build && w.owned.includes(f.build) && !want.includes(f.build)) want.push(f.build);
    // whatever the charter's supply chain is missing, gatherers first
    for (const id of [...charterChain(w)].reverse()) if (count(id) === 0) want.unshift(id);
    // a monument charter: lay the Hall out early so materials can trickle in
    for (const p of partsOf(w)) { const id = p.kind === 'monument' ? p.def : p.kind === 'longTable' ? 'pavilion' : null; if (id && w.owned.includes(id) && count(id) === 0) want.unshift(id); }
    // the Long Table needs a seat for everyone
    if (partsOf(w).some(p => p.kind === 'longTable') && count('dining') < Math.ceil((pop + 1) / 6)) want.push('dining');
    if (count('dining') < Math.ceil(pop / 6)) want.push('dining');
    if (count('kitchen') === 0) want.push('kitchen');
    if (count('clinic') === 0 && ((day(w) >= 4 && !(BOT.smallColony && pop < 6)) || alive(w).some(c => c.illness))) want.push('clinic');
    for (const id of charterHelpers(w.charter)) if (w.owned.includes(id) && count(id) === 0) want.push(id);
    // what settlers' wants call for: one of each, and a cottage for every homebody still in a shack
    for (const id of wantedBuildings(w)) if (w.owned.includes(id) && count(id) === 0 && !want.includes(id) && id !== 'cottage') want.push(id);
    if (BOT.wants && w.owned.includes('cottage') && (unmetWants(w).homebody ?? 0) > 0 && cottageOk(w, 4) && !saving.includes('planks')) want.push('cottage');
    // the frontier's wear (BOT.comfortBuild): the comforts that ease it, once the colony has the basics and some wood over
    if (BOT.comfortBuild && START.core.wear.on && count('kitchen') > 0 && count('dining') > 0) {
      const met = (key: string) => alive(w).filter(c => comfortsOf(w, c).some(k => k.key === key && k.met)).length / Math.max(1, pop);
      if (w.owned.includes('cottage') && met('home') < 0.9 && count('cottage') < Math.ceil(pop / 2) && cottageOk(w, 4) && !saving.includes('planks')) want.push('cottage');
      if (met('drink') < 0.6) for (const id of ['orchard', 'ciderpress', 'brewery', 'tavern']) if (w.owned.includes(id) && count(id) === 0 && usableHere(w, id) && (id !== 'tavern' || DRINK_MAKERS.some(d => count(d) > 0))) want.push(id);
    }
    for (const id of BLUEPRINT_PRIORITY.slice(0, 2)) if (w.owned.includes(id) && count(id) === 0) want.push(id);
    if (count('storehouse') === 0 && day(w) >= 3) want.push('storehouse');
    if (moodCharter(w) || ((!BOT.advisor || BOT.moodBlock) && avgMood(w) < BOT.moodAt)) {
      for (const id of MOOD_BUILDINGS) if (w.owned.includes(id) && count(id) === 0) want.push(id);
      const spare = w.res.wood > 45;
      if (count('flowerbed') < 6 && spare) want.push('flowerbed');
      if (count('statue') < 2 && !saving.includes('planks') && stockOf(w, 'fine') > 30) want.push('statue');
      if (count('lantern') < 3 && spare) want.push('lantern');
      // swap drafty shacks for cottages when planks allow
      if (w.owned.includes('cottage') && count('cottage') < Math.ceil(pop / 2) + (BOT.smallColony && (w.charterTier ?? 1) >= 2 ? 1 : 0) && cottageOk(w, 4)) want.unshift('cottage');
    }
    // one of everything owned, except site gatherers nothing is waiting on yet
    const waitedOn = staffWants(w).drinks > 0 || staffWants(w).sawmill > 0 ? neededGatherers(w) : [];
    // a small colony can't afford one of everything; only when wood is comfortable, and helpers first
    const spareWood = w.res.wood >= 60;
    for (const id of BLUEPRINT_PRIORITY.slice(2)) if (w.owned.includes(id) && count(id) === 0 && (!BUILDING_BY_ID[id].needs || id === 'dock' || waitedOn.includes(id)) && (spareWood || charterHelpers(w.charter).includes(id))) want.push(id);
    // only add producers when the colony wants more workers there than it has slots for
    const short = staffShortfall(w);
    if (short.includes('woodcutter')) want.unshift('woodcutter');
    if (short.includes('rawFood')) {
      const hut = w.owned.includes('dock') && count('dock') === 0 ? 'dock' : 'forager';
      if (foodTotal(w) < pop * 5) want.unshift(hut); else want.push(hut);
    }
    if (short.includes('kitchen')) want.push('kitchen');
    for (const k of ['sawmill', 'pieoven', 'kiln']) if (short.includes(k) && w.owned.includes(k)) want.push(k);
    if (short.includes('drinks')) { const d = DRINK_MAKERS.find(x => w.owned.includes(x) && count(x) === 0) ?? DRINK_MAKERS.find(x => w.owned.includes(x)); if (d) want.push(d); }
    // the orchard, field or apiary a built workshop's best recipe is waiting on
    const sw = staffWants(w);
    if (['drinks', 'kiln', 'sawmill', 'bakery', 'mill', 'apothecary'].some(k => (sw[k] ?? 0) > 0)) for (const g of neededGatherers(w)) if (w.owned.includes(g) && count(g) === 0) want.push(g);
    if (count('storehouse') === 0) want.push('storehouse');
    // winter stores need somewhere to go
    const ws = winterStores(w);
    const room = storageCap(w) - stored(w) - sites(w).reduce((n, b) => n + (bdef(b).storage ?? 0), 0);
    if (ws.food + ws.wood > 0 && room < Math.max(0, ws.food - foodTotal(w)) + Math.max(0, ws.wood - w.res.wood) + 20) want.unshift(w.owned.includes('storehouse') ? 'storehouse' : 'stockpile');
    // more room when one kind of good runs out of space
    if (storageFree(w, 'wood') < 30 && storages(w).length > 0) want.unshift('stockpile');
    if (count('storehouse') > 0 && storageFree(w, 'berries') < 30) want.unshift(count('storehouse') < 2 ? 'storehouse' : 'stockpile');
    // while the charter's chain is missing a building, wood goes to that chain and to beds and food first
    // (one that needs planks with no way to get them doesn't hold everything else up: nothing would ever be built)
    const noFine = (id: string) => (BUILDING_BY_ID[id].cost.fine ?? 0) > stockOf(w, 'fine') && !w.buildings.some(b => FINE_MAKERS.includes(b.def)) && !FINE_MAKERS.some(m => w.owned.includes(m));
    // a chain building with no room on the map (a field whose soil is all taken) can't hold the colony's wood for itself
    const roomFor = (id: string) => { if (!BOT.smallColony) return true; const near = storageSpot(w, id); return !!((BOT.layout && !BUILDING_BY_ID[id].decor && botSpot(w, id)) || findSpot(w, id, near.x, near.y, !BUILDING_BY_ID[id].decor)); };
    const missing = charterChain(w).filter(id => count(id) === 0 && !(BOT.unlockChain && noFine(id)) && roomFor(id));
    const fineChain = BOT.fineInputs && missing.some(id => (BUILDING_BY_ID[id].cost.fine ?? 0) > stockOf(w,'fine')) ? fineMaterialChain(w) : [];
    const firstNeeds = [...fineChain, 'leanto', 'woodcutter', 'forager', 'dock', ...(count('kitchen') ? [] : ['kitchen']), ...(count('dining') ? [] : ['dining'])];
    // a chain building that needs planks can't go up without something that makes them: that maker unlocks the chain
    const chainNeedsFine = missing.some(id => (BUILDING_BY_ID[id].cost.fine ?? 0) > stockOf(w, 'fine')) && !w.buildings.some(b => FINE_MAKERS.includes(b.def));
    if (BOT.unlockChain && chainNeedsFine) firstNeeds.push(...FINE_MAKERS);
    if (fineChain.length) {
      const basics=want.filter(id=>['leanto','woodcutter','forager','dock','stockpile','storehouse'].includes(id) || (['kitchen','dining','clinic'].includes(id)&&count(id)===0));
      want.unshift(...basics,...fineChain.filter(id=>count(id)===0));
    }
    const upgrade = BOT.roughPlanks && (w.flows['planks:+woodcutter'] ?? 0) >= BOT.roughPlankBudget && !built(w).some(b => FINE_MAKERS.includes(b.def) && !blockedReason(w,b));
    if (upgrade) {
      const candidates = FINE_MAKERS.filter(id => w.owned.includes(id) && usableHere(w,id) && count(id) === 0);
      firstNeeds.push(...candidates);
      const basics = want.filter(id => ['leanto','woodcutter','forager','dock','stockpile','storehouse'].includes(id) || (['kitchen','dining'].includes(id) && count(id) === 0));
      want.unshift(...basics,...candidates);
    }
    const deadlineChain = winterClothingGoal(w) > 0 ? clothingChain(w) : [];
    if (deadlineChain.length) {
      const urgent = want.filter(id => ['leanto', 'woodcutter', 'forager', 'dock', 'stockpile', 'storehouse'].includes(id) || (['kitchen', 'dining'].includes(id) && count(id) === 0));
      want.unshift(...urgent, ...deadlineChain.filter(id => count(id) === 0));
    }
    if(BOT.urgentClinic && count('clinic')===0 && w.owned.includes('clinic') && alive(w).some(bedridden)){
      firstNeeds.push('clinic');
      want.unshift('clinic');
    }
    const skipped: string[] = [];
    const skip = (id: string, why: string) => {
      if (TRACE.on && !skipped.some(x => x.startsWith(id + ':'))) {
        skipped.push(`${id}: ${why}`);
        note(w, { kind: 'build', title: `Construction blocked: ${id}`, lines: [why] });
      }
    };
    for (const id of want) {
      if (sites(w).some(b => b.def === id)) { skip(id, 'already under construction'); continue; }
      // blueprints still behind research (or never drafted) can't be placed
      if (!w.owned.includes(id)) { skip(id, 'not unlocked or drafted'); continue; }
      if (missing.length && !['hall', 'pavilion'].includes(id) && !deadlineChain.includes(id) && !missing.includes(id) && !firstNeeds.includes(id) && !(id === 'stockpile' && storageFree(w, 'wood') < 15)) { skip(id, `waiting: wood goes to the charter's chain first (${missing.join(', ')})`); continue; }
      const def = BUILDING_BY_ID[id];
      // the forager's mushrooms feed it too (claude/mumblewood-root-families.md)
      if (id === 'smokehouse' && !w.buildings.some(b => ['dock', 'cellar', 'forager'].includes(b.def))) { skip(id, 'no dock, cellar or forager to feed it'); continue; }
      if (def.recipes && !usableHere(w, id)) { skip(id, 'nothing owned can feed it'); continue; }
      if (id === 'pieoven' && !w.buildings.some(b => FINE_MAKERS.includes(b.def)) && stockOf(w, 'fine') < 8) { skip(id, 'no planks or plank maker'); continue; }
      // while saving a resource, only spend it on beds and on producers that make more of it
      // beds, food, the first kitchen, dining hall and clinic are never held back to save for a charter
      const essential = deadlineChain.includes(id) || id === 'leanto' || id === 'hall' || id === 'pavilion' || id === 'woodcutter' || id === 'forager' || (['kitchen', 'dining', 'clinic'].includes(id) && count(id) === 0) || (saving.includes('planks') && ['sawmill', 'kiln', 'claypit'].includes(id)) || (saving.length && FINE_MAKERS.includes(id) && !w.buildings.some(b => FINE_MAKERS.includes(b.def)));
      const short = !def.stages && Object.entries(def.cost).some(([r, n]) => stockOf(w, r as InputKey) < (n ?? 0) + (r === 'wood' ? (id==='clinic' && BOT.urgentClinic && alive(w).some(bedridden) ? BOT.clinicWoodBuffer : 10) : 0) || (saving.some(x => membersOf(r as InputKey).includes(x)) && !essential));
      if (short) { skip(id, `can\u2019t afford ${Object.entries(def.cost).map(([r, n]) => `${n} ${r}`).join(', ')}${saving.length ? ` while saving ${saving.join(' and ')}` : ''} (have ${Math.floor(w.res.wood)} wood, ${Math.floor(stockOf(w, 'fine'))} planks or bricks)`); continue; }
      // decorations go by the hearth; storage next to what it serves; everything else near the centre
      const near = storageSpot(w, id);
      const spot = (BOT.layout && !def.decor && botSpot(w, id)) || findSpot(w, id, near.x, near.y, !def.decor);
      if (!spot) { skip(id, 'no room on the map'); continue; }
      apply(w, { type: 'place', def: id, x: spot.x, y: spot.y, rot: 'rot' in spot ? (spot.rot as number) : 0 });
      if (TRACE.on) note(w, { kind: 'build', title: `Placed a ${BUILDING_BY_ID[id].name.toLowerCase()}`, lines: [`wanted, in order: ${[...new Set(want)].slice(0, 10).join(', ')}`, ...skipped.slice(0, 6).map(x => `skipped ${x}`)] });
      skipped.length = 0;
      break;
    }
    if (TRACE.on && skipped.length && Math.round(hourOfDay(w)) === 12) note(w, { kind: 'build', title: 'Nothing placed at noon', lines: [`wanted, in order: ${[...new Set(want)].slice(0, 10).join(', ')}`, ...skipped.slice(0, 8).map(x => `skipped ${x}`)] });
  }
  // lay paths from each doorway towards the hearth: right away for path charters, otherwise once wood is comfortable
  const planned = w.paths.filter(p => p === 1).length;
  if (options.construction !== false && w.res.wood > 60 && Math.round(w.hour) % 24 === 9) {
    for (const b of built(w)) {
      if (bdef(b).decor || bdef(b).walkable || b.def === 'hearth') continue;
      let { x, y } = doorTile(b.def, b.x, b.y, b.rot);
      for (let i = 0; i < 12 && Math.hypot(x - CENTER, y - CENTER) > 2.5; i++) {
        if (terrainAt(w, x, y) !== T_WATER && pathAt(w, x, y) === 0) apply(w, { type: 'path', x, y, on: true });
        if (Math.abs(x - CENTER) > Math.abs(y - CENTER)) x += Math.sign(CENTER - x); else y += Math.sign(CENTER - y);
      }
    }
  }
  // experiment: a small high-priority food pile between the kitchen and the dining hall
  if (options.construction !== false && BOT.foodDepot && !w.buildings.some(b => b.uid === depots.get(w)) && built(w).some(b => b.def === 'storehouse') && built(w).some(b => b.def === 'dining')) {
    const near = centroid(w, ['dining', 'kitchen']);
    const spot = findSpot(w, 'stockpile', near.x, near.y, true);
    if (spot && !apply(w, { type: 'place', def: 'stockpile', x: spot.x, y: spot.y })) depots.set(w, w.buildings[w.buildings.length - 1].uid);
  }
  // the Long Table: call the feast once everyone would come, sit and get something they like
  if (partsOf(w).some(p => p.kind === 'longTable') && !w.feast?.called && w.hour >= (w.feast?.readyAt ?? 0) && hourOfDay(w) < 17 && feastCheck(w).ok) apply(w, { type: 'callFeast' });
  if (BOT.storage) autoStorage(w);
  // with the game's foreman on, staffing is the foreman's (it is this same plan, run by the sim)
  if (BOT.staff && !w.foreman && Math.round(hourOfDay(w)) % 3 === 0) autoStaff(w);
  if (BOT.foodRules) autoFoodRules(w);
  void MAP_SIZE;
}


// ---------- Staffing ----------
/** What the colony wants, in workers per kind of building, before counting how many people it has. */
export function staffWants(w: World): Record<string, number> {
  const pop = alive(w).filter(c => !bedridden(c)).length;
  const ch = w.charter ?? '';
  const raw = rawStock(w);
  // stores for the coming winter
  const ws = winterStores(w);
  const need = BOT.rateStaffing ? staffByNeed(w) : null;
  // a second meal route once food and wood are comfortable: one cook on the first pie oven, smokehouse or bakery that can be fed
  const comfy = foodTotal(w) >= pop * 4 && w.res.wood >= 25;
  // daily fare: once meals are plentiful, a cook on the first kitchen that can make a quality meal for everyone
  const daily = BOT.dailyQuality && mealTotal(w) >= pop * 1.5 && !pushing(w) ? ['bakery', 'cookhouse', 'pieoven', 'supperhouse'].find(id => built(w).some(b => b.def === id && recipesOf(b).some(r => TIER[r.output] === 'good' && MEALS.includes(r.output) && Object.keys(r.inputs).every(k => membersOf(k as InputKey).some(m => suppliable(w, m, LADDER)))))) : undefined;
  const second = (BOT.variety && comfy ? ['bakery', 'cookhouse', 'pieoven', 'supperhouse'].find(id => built(w).some(b => b.def === id && plannedRecipe(w, b) && MEALS.includes(plannedRecipe(w, b)!.output))) : undefined) ?? daily;
  const hall = w.buildings.find(b => b.def === 'hall' && !b.built);
  const charterDrinks = (ch === 'roof' && drinkTotal(w) < 18) || (ch === 'taproom' && drinkTotal(w) < pop * 1.5) || ch === 'tasting' || ch === 'finecellar' || (hall && (hall.stage ?? 0) >= 1) || (ch === 'longtable' && drinkTotal(w) < pop * 1.5);
  // a finale that serves drinks needs them banked: the tavern shuts while they build up, and the brewers get more hands
  const bank = BOT.bankDrinks ? drinksToBank(w) : 0;
  const drinksWanted = bank > 0 ? 4 : charterDrinks ? 2 : drinkTotal(w) < 15 && built(w).some(b => b.def === 'tavern') ? 1 : 0;
  return {
    woodcutter: need ? need.woodcutter : 1 + Math.floor(pop / 5) + (moodCharter(w) || ch === 'firstplanks' ? 1 : 0) + (w.res.wood < 25 ? 1 : 0) + (w.res.wood < ws.wood ? 1 + Math.floor(pop / 6) : 0),
    rawFood: need ? need.rawFood : rawFoodWorkers(w, pop) + (raw < pop * 4 ? 1 : 0) + (['settled', 'hotpot', 'longtable'].includes(ch) ? 1 : 0) + (foodTotal(w) < ws.food ? 1 + Math.floor(pop / 6) : 0),
    kitchen: (BOT.dailyQuality ? Math.max(1, Math.ceil(pop / 8)) + (mealTotal(w) < pop ? 1 : 0) : Math.max(1, Math.ceil(pop / 9))) + (['settled', 'longtable'].includes(ch) || (hall?.stage ?? 0) === 1 ? 1 : 0),
    desk: w.research?.current && desks(w).length ? 1 : 0,
    sawmill: (stockOf(w, 'fine') < planksWanted(w) ? 2 : stockOf(w, 'fine') < 25 ? 1 : 0) + (['firstplanks', 'roof', 'hall'].includes(ch) ? 1 : 0),
    pieoven: ['menu', 'longtable'].includes(ch) || second === 'pieoven' ? 1 : 0,
    drinks: drinksWanted,
    // bricks: a kiln works while the colony is short of fine materials and can get clay
    kiln: stockOf(w, 'fine') < planksWanted(w) && plannedUses(w, 'clay') ? 2 : 0,
    claypit: stockOf(w, 'fine') < planksWanted(w) && plannedUses(w, 'clay') ? 2 : 0,
    // a varied table: bread from flour, remedies for the clinic
    bakery: built(w).some(b => b.def === 'bakery') && (mealTotal(w) < pop * 3 || ['menu', 'bread'].includes(ch) || second === 'bakery') ? 1 + (['menu', 'bread'].includes(ch) ? 1 : 0) : 0,
    mill: plannedUses(w, 'flour') ? 1 + (['bread'].includes(ch) ? 1 : 0) : 0,
    // the cookhouse simmers hotpot; the supper house makes quality meals from it
    cookhouse: built(w).some(b => b.def === 'cookhouse') && (plannedUses(w, 'hotpot') || mealTotal(w) < pop * 2 || second === 'cookhouse') ? 1 + (['goodtable', 'hotpot'].includes(ch) ? 1 : 0) : 0,
    supperhouse: built(w).some(b => b.def === 'supperhouse') && (['menu', 'longtable'].includes(ch) || second === 'supperhouse') ? 1 : 0,
    oakhut: plannedUses(w, 'acorns') ? 1 : 0,
    apothecary: built(w).some(b => b.def === 'apothecary') && (alive(w).some(c => c.illness) || stockOf(w, 'remedy') < 6 || ['tasting', 'hearty'].includes(ch)) ? 1 : 0,
    herbgarden: built(w).some(b => b.def === 'apothecary') || ch === 'menu' ? 1 : 0,
    // gatherers for a drink maker's best recipe work as long as the drink makers do
    field: plannedUses(w, 'grain') ? 2 : 0,
    apiary: (drinksWanted || ch === 'hearty') && plannedUses(w, 'honey') ? 1 : 0,
    smokehouse: w.res.fish > 20 || w.res.mushrooms > 20 || ['menu', 'hotpot', 'woodsmoke', 'hall', 'longtable'].includes(ch) || second === 'smokehouse' ? 1 + (ch === 'woodsmoke' ? 1 : 0) : 0,
    tavern: built(w).some(b => b.def === 'tavern') && (bank <= 0 || (BOT.summerService && seasonOf(w).season === 'summer')) ? 1 : 0,
    ...Object.fromEntries(clothingChain(w).map(id => [id, clothingJob(w) === id ? 1 : 0])),
    clinic: alive(w).some(c => bedridden(c)) ? 1 : 0,
  };
}
/** drinks still to put by for a finale that serves them (the Long Table, the Hall's topping-out); 0 when there's enough */
export function drinksToBank(w: World) {
  const pop = alive(w).length;
  // the finales take quality drinks: the tavern stays shut until they're put by
  const quality = stockOf(w, 'feastDrink');
  if (w.charter === 'longtable') { const pav = w.buildings.find(b => b.def === 'pavilion'); return pav?.built ? 0 : Math.max(0, pop + 4 - quality); }
  const hall = w.buildings.find(b => b.def === 'hall' && !b.built);
  if (w.charter === 'hall' && hall && (hall.stage ?? 0) >= 1) return Math.max(0, (remainingCost(hall).feastDrink ?? FINALE_COLONISTS) + 4 - quality);
  void pop;
  return 0;
}
/** fine materials (planks, bricks, wicker) the colony could spend right now: owned blueprints not yet built, plus what sites still need */
function planksWanted(w: World) {
  let n = 0;
  for (const id of w.owned) if (!w.buildings.some(b => b.def === id)) n += BUILDING_BY_ID[id].cost.fine ?? 0;
  for (const b of sites(w)) n += Math.max(0, (BUILDING_BY_ID[b.def].cost.fine ?? 0) - membersOf('fine').reduce((m, r) => m + (b.delivered[r] ?? 0), 0));
  return n;
}
/** foragers and fishers needed to feed everyone, from how productive the existing huts actually are */
function rawFoodWorkers(w: World, pop: number) {
  const huts = built(w).filter(b => ['forager', 'dock', 'cellar'].includes(b.def));
  const perWorker = 12 * (huts.length ? huts.reduce((n, b) => n + (recipeRate(currentRecipe(w, b) ?? bdef(b).recipes![0]) * b.eff), 0) / huts.length : 1.0);
  return Math.max(1, Math.ceil((pop * 2.6) / perWorker));
}

/** a kind of building whose switched-on goods are piling up in store: plenty made, waiting on the next step */
function pilingUp(w: World, kind: string) {
  const bs = built(w).filter(b => defsOf(kind).includes(b.def) && recipesOf(b).some(r => Object.keys(r.inputs).length));
  if (!bs.length) return false;
  const outs = new Set(bs.flatMap(b => enabledRecipes(b).map(r => r.output)));
  return outs.size > 0 && [...outs].every(r => w.res[r] >= Math.max(20, alive(w).length * 2));
}
/**
 * A gatherer on the charter's chain whose goods the chain's workshops take are already well stocked (49 herbs and no
 * cider pressed): it waits its turn, so the workshop downstream gets the hand (BOT.stockedGatherers)
 */
function stockedGatherer(w: World, kind: string, chainDefs: string[]) {
  if (!BOT.stockedGatherers) return false;
  const bs = built(w).filter(b => defsOf(kind).includes(b.def) && recipesOf(b).every(r => !Object.keys(r.inputs).length));
  if (!bs.length) return false;
  const taken = new Set(chainDefs.flatMap(id => (BUILDING_BY_ID[id]?.recipes ?? []).flatMap(r => Object.keys(r.inputs).flatMap(k => membersOf(k as InputKey)))));
  const outs = [...new Set(bs.flatMap(b => recipesOf(b).map(r => r.output)))].filter(r => taken.has(r));
  return outs.length > 0 && outs.every(r => w.res[r] >= Math.max(12, alive(w).length * 2));
}
/** How many workers the bot wants in each building right now: essentials first, then the charter, then extras. */
export function staffPlan(w: World, explain = false): Map<number, number> {
  const pop = alive(w).filter(c => !bedridden(c)).length;
  const ch = w.charter ?? '';
  const want = staffWants(w);
  // gatherers before the workshops they feed: a cider press with no one in the orchard presses nothing (BOT.smallColony)
  const gathers = (id: string) => (BUILDING_BY_ID[id]?.recipes ?? []).some(r => !Object.keys(r.inputs).length) ? 0 : 1;
  const chainDefs = charterChain(w);
  const chain = (BOT.smallColony ? [...chainDefs].sort((a, b) => gathers(a) - gathers(b)) : chainDefs).map(kindFor);
  for (const k of chain) want[k] = Math.max(want[k] ?? 0, 2);
  // a skeleton crew keeps its jobs going and builds with whoever is left
  const extraHands = fixesOf(w).reduce((n, f) => n + ('laborers' in f ? f.laborers : 0), 0);
  const slack = BOT.advisor && concernsOf(w).some(c => c.id === 'slack') ? 1 : 0;
  // a colony of eight keeps one laborer (two while building): the work grid sends idle hands to hauling anyway
  const keepFree = Math.max(1, (pop <= 5 ? 1 : BOT.smallColony && pop <= 8 ? 1 + (sites(w).length > 1 ? 1 : 0) : Math.max(2, Math.ceil(pop / BOT.laborersPer)) + (sites(w).length > 1 ? 1 : 0)) + Math.min(1, extraHands) - slack);
  // a gated finale site: as many free hands as there are people happy enough to work on it (up to 3)
  const gate = gateOf(w);
  const gatedHands = gate == null ? 0 : Math.max(0, Math.min(3, alive(w).filter(c => c.mood >= gate && !bedridden(c)).length) - keepFree);
  // nearly out of food: everyone who can forages first
  const famine = foodTotal(w) < pop * 2;
  let budget = Math.max(0, pop - (famine ? 1 : keepFree + gatedHands));
  const given: Record<string, number> = {};
  const plan = new Map<number, number>();
  const capacity = (kind: string) => built(w).filter(b => defsOf(kind).includes(b.def) && !blockedReason(w, b) && (!BOT.seasonalStaffing || seasonYield(w,b.def)>0)).reduce((n, b) => n + bdef(b).slots, 0);
  // for explaining: which step handed out each worker
  let stage = 'essentials'; const steps: string[] = [];
  const give = (kind: string, upTo: number) => {
    if (BOT.summerBank && kind==='tavern' && seasonOf(w).season==='summer') return;
    const before = given[kind] ?? 0;
    while (budget > 0 && (given[kind] ?? 0) < Math.min(upTo, want[kind] ?? 0, capacity(kind))) { given[kind] = (given[kind] ?? 0) + 1; budget--; }
    if (explain && (given[kind] ?? 0) > before) steps.push(`${stage}: ${kind} +${(given[kind] ?? 0) - before}`);
  };
  const budget0 = budget;
  if (BOT.advisor && BOT.ranked) {
    rankedStaffing(w, want, budget, given, capacity, ch, pop);
  } else {
  // 1. essentials, one each
  // food and wood first: everything else is built from them
  give('rawFood', famine ? 99 : 1);
  if(BOT.urgentClinic && alive(w).some(bedridden)){
    // Food and an almost empty fuel pile precede care; research waits.
    if(w.res.wood<10)give('woodcutter',1);
    stage='urgent care';give('clinic',1);stage='essentials';
  }
  // a small colony studies before it chops, while the woodpile lasts. With a charter under way (BOT.chainFirst), its
  // chain's first hands come before the scholar: a sawmill for First planks matters more than the next book
  const chainFirst = BOT.chainFirst && chain.length > 0;
  // a small colony whose charter waits on a building it can't yet afford in wood (the sawmill for First planks) chops
  // before it studies: research costs wood too, and a scholar would eat the sawmill's woodpile
  const waitingOnWood = BOT.smallColony && charterChain(w).some(id => w.owned.includes(id) && !built(w).some(b => b.def === id) && (BUILDING_BY_ID[id].cost.wood ?? 0) + 10 > w.res.wood);
  if (waitingOnWood) { stage = 'wood for the charter\u2019s chain'; want.woodcutter = Math.max(want.woodcutter ?? 0, 2); give('woodcutter', 2); stage = 'essentials'; want.desk = 0; }
  // the charter's next workshop waits on planks, with a plank maker standing: its sawyer comes before the books
  const waitingOnPlanks = !waitingOnWood && chainWaitsOnPlanks(w);
  if (waitingOnPlanks) { stage = 'planks for the charter’s chain'; give('sawmill', 1); stage = 'essentials'; want.desk = 0; }
  if (!chainFirst && !waitingOnPlanks && w.res.wood >= 30) give('desk', 1);
  // cooked meals before books: raw berries make people ill, and a kitchen standing idle while the scholar reads is the
  // first thing a player would fix (BOT.smallColony)
  // and the charter's own workshops before either: a built sawmill for First planks gets its sawyer before the cook
  if (BOT.smallColony) { give('woodcutter', 1); if (chainFirst) { stage = 'charter chain first'; for (const k of chain) if (!stockedGatherer(w, k, chainDefs)) give(k, 1); stage = 'essentials'; } give('kitchen', 1); if (!chainFirst && !waitingOnPlanks) give('desk', 1); }
  else { give('woodcutter', 1); if (!chainFirst) give('desk', 1); give('kitchen', 1); }
  if (chainFirst) { stage = 'charter chain first'; for (const k of chain) if (!stockedGatherer(w, k, chainDefs)) give(k, 1); stage = 'essentials'; give('desk', 1); }
  if (BOT.summerService && seasonOf(w).season === 'summer' && !famine && drinkTotal(w) >= 0.3) {
    stage='summer tavern service';give('tavern',1);
  }
  const clothing = clothingJob(w);
  if (clothing) { stage = 'winter clothing'; give(clothing, 1); }
  stage = 'food and wood top-ups';
  // then what the complaints call for, biggest first
  // (with staffing by need, food and wood already match the colony's use; the foreman's "more woodcutters" doesn't stack on top)
  const serveFixes = () => { for (const f of fixesOf(w)) if ('staff' in f && !(BOT.rateStaffing && ['rawFood', 'woodcutter'].includes(f.staff))) { want[f.staff] = Math.max(want[f.staff] ?? 0, f.n); give(f.staff, f.n); } };
  // comforts already built get a person before the food and wood top-ups take everyone (BOT.comfortsFirst), or after them
  const comforts = () => {
    const tavernUp = built(w).some(b => b.def === 'tavern');
    if (BOT.comforts && (tavernUp || (START.core.comforts.drinkAnywhere && built(w).some(b => DRINK_MAKERS.includes(b.def))))) {
      want.drinks = Math.max(want.drinks ?? 0, drinkTotal(w) < 25 ? 1 : 0); if (tavernUp) want.tavern = Math.max(want.tavern ?? 0, 1);
      give('drinks', 1);
      // the gatherer the drink maker's best recipe waits on (an orchard for cider, a field for ale)
      for (const g of neededGatherers(w)) if (['orchard', 'field', 'apiary'].includes(g)) { want[g] = Math.max(want[g] ?? 0, 1); give(g, 1); }
      if (tavernUp) give('tavern', 1);
    }
  };
  if (BOT.comfortsFirst) { stage = 'comforts'; comforts(); stage = 'food and wood top-ups'; }
  const ws = winterStores(w);
  if (BOT.rateStaffing) {
    // as many as the colony's actual use calls for (wanted counts already come from staffByNeed)
    give('rawFood', want.rawFood ?? 1); give('woodcutter', want.woodcutter ?? 1);
    if (explain) steps.push(`  need: ${staffByNeed(w).why}`);
  } else {
    if (rawStock(w) < pop * 4 || (!BOT.chainBeforeWinter && foodTotal(w) < ws.food)) give('rawFood', 99);
    if (w.res.wood < 30 || (!BOT.chainBeforeWinter && w.res.wood < ws.wood)) give('woodcutter', Math.max(2, Math.ceil(pop / 4)) + (w.res.wood < ws.wood ? 1 : 0));
  }
  give('clinic', 1);
  // winter drink stores: the brewer and the crop behind it keep a hand until the autumn store is full
  const wdr = winterDrinks(w);
  if (wdr && wdr.have < wdr.need + alive(w).length) { stage = 'drinks for winter'; for (const c of wdr.crops) give(kindFor(c), 1); for (const m of wdr.makers) give(kindFor(m), 1); stage = 'essentials'; }
  // the charter's chain gets its first hands before the winter stores take the rest
  if (BOT.chainBeforeWinter && !BOT.rateStaffing) {
    stage = 'charter chain';
    for (const k of chain) if (!stockedGatherer(w, k, chainDefs)) give(k, 1);
    stage = 'winter stores';
    if (foodTotal(w) < ws.food) give('rawFood', (given.rawFood ?? 0) + 2);
    if (w.res.wood < ws.wood) give('woodcutter', (given.woodcutter ?? 0) + 2);
    stage = 'food and wood top-ups';
  }
  serveFixes();
  // planks unlock every mood building, so the sawmill counts as an essential once there's something to spend them on
  give('sawmill', 1);
  stage = 'charter chain';
  // one worker along the charter's chain, then a second
  for (const k of chain) if (!stockedGatherer(w, k, chainDefs)) give(k, 1);
  // the second hands go downstream first, and not to a step whose goods are already piling up (a mill with a
  // hundred flour and no bread made from it)
  if (BOT.downstreamFirst) { for (const k of [...chain].reverse()) if (!pilingUp(w, k)) give(k, 2); }
  else for (const k of chain) give(k, 2);
  stage = 'comforts'; if (!BOT.comfortsFirst) comforts();
  // a second meal route, so the stew-haters have something: one cook on the best second kitchen that can be fed
  const second = (BOT.variety || BOT.comforts) ? ['bakery', 'cookhouse', 'pieoven', 'supperhouse'].find(id => built(w).some(b => b.def === id && plannedRecipe(w, b) && MEALS.includes(plannedRecipe(w, b)!.output))) : undefined;
  if (second) { want[second] = Math.max(want[second] ?? 0, 1); give(second, 1); }
  // 2. whatever the charter leans on
  stage = 'charter focus';

  for (const k of FOCUS[ch] ?? []) give(k, 99);
  stage = 'optional warm clothes';
  for (const k of clothingChain(w)) give(k, 1);
  // 3. everything else, round-robin so no one kind eats the budget
  stage = 'round-robin extras';
  for (let round = 2; round <= 6; round++) for (const k of ['woodcutter', 'rawFood', 'kitchen', 'sawmill', 'kiln', 'claypit', 'tavern', 'drinks', 'field', 'oakhut', 'apiary', 'pieoven', 'supperhouse', 'smokehouse', 'bakery', 'mill', 'cookhouse', 'apothecary', 'herbgarden']) give(k, round);
  }
  // spread each kind's workers over its buildings. Single kinds go first, then the groups (raw food, drinks, plank
  // makers) fill the slots left, best yield this season first, so a worker given to the orchard for cider isn't undone
  // by the foragers' share. Drinks go one to each maker before any gets a second, for a choice of drinks.
  const group = (k: string) => k in KIND_DEFS;
  const yieldOf = (b: Building) => b.eff * seasonYield(w, b.def);
  for (const kind of Object.keys(want).sort((a, z) => Number(group(a)) - Number(group(z)))) {
    let n = given[kind] ?? 0;
    const bs = built(w).filter(b => defsOf(kind).includes(b.def) && !blockedReason(w, b) && (!BOT.seasonalStaffing || seasonYield(w,b.def)>0)).sort((a, z) => yieldOf(z) - yieldOf(a));
    const put = (b: Building, upTo: number) => { const take = Math.min(n, upTo - (plan.get(b.uid) ?? 0)); if (take > 0) { plan.set(b.uid, (plan.get(b.uid) ?? 0) + take); n -= take; } };
    if (kind === 'drinks') for (const b of bs) put(b, 1);
    // Preserve the ingredient source selected for a charter instead of losing
    // its identity when dock/orchard/forager jobs are grouped as rawFood.
    // In famine the existing highest-yield allocation takes precedence.
    if (BOT.chainGatherers && kind === 'rawFood' && !famine)
      for (const b of bs.filter(b => charterChain(w).includes(b.def))) put(b, 1);
    // a finale route's own gatherer (the dock its fish pie starts from) keeps a hand even when foragers out-yield it
    if (BOT.routeGatherers && group(kind) && !famine) {
      const steps = new Set(finaleRoutes(w).flatMap(r => r.steps.map(x => x.def)));
      for (const b of bs.filter(b => steps.has(b.def))) put(b, 1);
    }
    for (const b of bs) put(b, bdef(b).slots);
  }
  for (const b of built(w)) if (bdef(b).slots && !plan.has(b.uid)) plan.set(b.uid, 0);
  if (explain) {
    const unmet = Object.entries(want).filter(([k, n]) => n > (given[k] ?? 0)).map(([k, n]) => `${k} wants ${n}, got ${given[k] ?? 0}${capacity(k) <= (given[k] ?? 0) ? (built(w).some(b => defsOf(k).includes(b.def)) ? ' (no free slot, or it can\u2019t run)' : ' (none built)') : budget <= 0 ? ' (no one left)' : ''}`);
    note(w, { kind: 'staff', title: `Staffing: ${pop} able-bodied, ${keepFree} kept as laborers, ${budget0} jobs to hand out`, lines: [...steps, ...(budget > 0 ? [`${budget} left unassigned`] : []), ...(unmet.length ? ['wanted but not staffed: ' + unmet.join('; ')] : [])] });
  }
  return plan;
}

/**
 * One ranked list of job slots instead of a fixed order: every possible worker in every kind of job gets a priority,
 * and the people available fill the highest ones. The notes raise the slots they ask for by how much they matter, so a
 * clinic full of patients can outrank a third woodcutter, but a couple of bored colonists can't take the only forager.
 */
function rankedStaffing(w: World, want: Record<string, number>, budget: number, given: Record<string, number>, capacity: (k: string) => number, ch: string, pop: number) {
  const slots: { kind: string; k: number; p: number }[] = [];
  const firstP: Record<string, number> = { rawFood: 200, woodcutter: 190, kitchen: 120, clinic: 150, sawmill: 80, desk: 170 };
  // nearly out of planks with wood in store: every workshop past the stew kitchen is waiting on the plank maker
  const short: Record<string, boolean> = { rawFood: rawStock(w) < pop * 4, woodcutter: w.res.wood < 30, sawmill: BOT.smallColony && stockOf(w, 'fine') < 12 && w.res.wood >= 20 };
  const asked = new Map<string, { n: number; p: number }>();
  for (const c of actedConcerns(w)) for (const f of c.fixes) if ('staff' in f) {
    const p = c.weight * 2 + (SURVIVAL.some(k => c.id.startsWith(k)) ? 40 : 0);
    const prev = asked.get(f.staff);
    asked.set(f.staff, { n: Math.max(prev?.n ?? 0, f.n), p: Math.max(prev?.p ?? 0, p) });
  }
  const kinds = new Set([...Object.keys(want), ...asked.keys()]);
  for (const kind of kinds) {
    const cap = capacity(kind);
    const wantN = Math.max(want[kind] ?? 0, asked.get(kind)?.n ?? 0);
    for (let k = 0; k < Math.min(cap, wantN); k++) {
      let p = k === 0 && (want[kind] ?? 0) > 0 ? (firstP[kind] ?? 55) : 60 - 8 * k;
      if (short[kind] && k < (want[kind] ?? 0)) p += 60;
      if ((FOCUS[ch] ?? []).includes(kind)) p += 25;
      const a = asked.get(kind);
      if (a && k < a.n) p = Math.max(p, a.p);
      slots.push({ kind, k, p });
    }
  }
  slots.sort((a, b) => b.p - a.p);
  for (const s of slots) { if (budget <= 0) break; given[s.kind] = (given[s.kind] ?? 0) + 1; budget--; }
}

/** Kinds of building where the colony wants more workers than it has slots, so another is worth building. */
export function staffShortfall(w: World): string[] {
  const want = staffWants(w);
  const out: string[] = [];
  for (const [kind, n] of Object.entries(want)) {
    const slots = built(w).filter(b => defsOf(kind).includes(b.def)).reduce((m, b) => m + bdef(b).slots, 0) + sites(w).filter(b => defsOf(kind).includes(b.def)).reduce((m, b) => m + bdef(b).slots, 0);
    if (n > slots) out.push(kind);
  }
  return out;
}

function fit(w: World, c: Colonist, b: Building) {
  const job = bdef(b).job!;
  const moodPush = moodCharter(w) || avgMood(w) < 40;
  let s = c.skills[job] + (c.likes === job ? (moodPush ? 8 : 3) : 0) - (c.dislikes === job ? (moodPush ? 12 : 4) : 0);
  for (const o of workersAt(w, b.uid)) if (o.id !== c.id && (opinion(w, c.id, o.id) < -30 || opinion(w, o.id, c.id) < -30)) s -= 4;
  if (bedridden(c)) s -= 50;
  return s;
}

/** how well someone suits a trade: skill, and whether they like or dislike it (more so when mood is the problem) */
function tradeFit(w: World, c: Colonist, job: JobKind) {
  const moodPush = moodCharter(w) || avgMood(w) < 40;
  let s = c.skills[job] + (c.likes === job ? (moodPush ? 8 : 3) : 0) - (c.dislikes === job ? (moodPush ? 12 : 4) : 0);
  if (bedridden(c)) s -= 50;
  return s;
}
/**
 * Match the staffing plan with trades, changing as few as possible. The plan's buildings go to high priority and the
 * rest to low, so each trade's workers go where the bot wants them and help elsewhere only when those run dry; the
 * number of people in each trade is the plan's total for that trade's buildings.
 */
/**
 * The finale's site only takes people at its mood gate (the Hall: 55+). While it's going up, the happy ones are its
 * only hands: they're left as laborers and the jobs go to everyone else first (BOT.smallColony).
 */
function gateOf(w: World): number | null {
  if (!BOT.smallColony) return null;
  const site = sites(w).find(b => bdef(b).moodGate);
  return site ? bdef(site).moodGate! : null;
}
/** the charter's next workshop is owned but not up for want of planks, with a plank maker standing (BOT.smallColony) */
function chainWaitsOnPlanks(w: World) {
  return BOT.smallColony && built(w).some(b => FINE_MAKERS.includes(b.def)) && charterChain(w).some(id => w.owned.includes(id) && !built(w).some(b => b.def === id) && (BUILDING_BY_ID[id].cost.fine ?? 0) > stockOf(w, 'fine'));
}
export function autoStaff(w: World) {
  const plan = staffPlan(w, TRACE.on && Math.round(hourOfDay(w)) === 9);
  // a mill shares the crafters' trade with the plank maker: while the charter's next workshop waits on planks, the
  // plank maker is filled first (a sawyer's priority outranks the miller's), or the flour has no bakery to go to
  const plankFirst = BOT.plankFirst && chainWaitsOnPlanks(w);
  const want: Partial<Record<JobKind, number>> = {};
  // as the foreman, whatever the player set by hand stays as they set it (they still count toward the plan)
  const foreman = FOREMAN.running;
  for (const [uid, n] of plan) {
    const b = buildingByUid(w, uid)!, job = bdef(b).job;
    const p = n > 0 ? (plankFirst && job === 'crafting' && !FINE_MAKERS.includes(b.def) ? 1 : 2) : 0;
    if (workPrio(b) !== p && !(foreman && b.handPrio)) apply(w, { type: 'workPriority', building: uid, prio: p });
    if (job && n > 0) want[job] = (want[job] ?? 0) + n;
  }
  const mine = (c: Colonist) => !(foreman && c.handSet);
  const able = (c: Colonist) => !bedridden(c) && c.errand == null;
  const setTrade = (c: Colonist, t: JobKind | null) => apply(w, { type: 'trade', colonist: c.id, trade: t });
  // the bot plans in trades: anyone on a full work grid (a new arrival) starts as a laborer, as before the grid
  for (const c of alive(w)) if (mine(c) && !isFocused(w, c)) setTrade(c, null);
  // the doctor: with someone laid up, a healthy medic, never one who's ill themselves
  const urgent = BOT.urgentClinic && alive(w).some(bedridden);
  const canDo = (c: Colonist, job: JobKind) => able(c) && !(urgent && job === 'medicine' && c.illness);
  // happy enough for the finale's site: kept for it, so the last to take a job and the first to leave one
  const gate = gateOf(w), keep = (c: Colonist) => (gate != null && c.mood >= gate ? 50 : 0);
  // first, release extras: the worst fits, and anyone who can't do it right now
  for (const job of JOB_KINDS) {
    const ts = alive(w).filter(c => tradeOf(w, c) === job && able(c));
    for (const c of ts.filter(c => mine(c) && !canDo(c, job))) setTrade(c, null);
    const ok = ts.filter(c => mine(c) && canDo(c, job)).sort((a, z) => (tradeFit(w, a, job) - keep(a)) - (tradeFit(w, z, job) - keep(z)));
    for (const c of ok.slice(0, Math.max(0, ok.length - (want[job] ?? 0)))) setTrade(c, null);
  }
  // nobody keeps a trade they hate while a laborer could take it instead
  for (const c of alive(w)) {
    const t = tradeOf(w, c); if (!mine(c) || !t || t !== c.dislikes || (urgent && t === 'medicine')) continue;
    const swap = alive(w).find(o => mine(o) && tradeOf(w, o) == null && canDo(o, t) && o.dislikes !== t);
    if (swap) { setTrade(c, null); setTrade(swap, t); }
  }
  // someone laid up: the best healthy medic doctors, even if it means leaving another trade
  if (urgent && (want.medicine ?? 0) > 0) {
    const best = alive(w).filter(c => mine(c) && canDo(c, 'medicine')).sort((a, z) => z.skills.medicine - a.skills.medicine || tradeFit(w, z, 'medicine') - tradeFit(w, a, 'medicine'))[0];
    if (best && tradeOf(w, best) !== 'medicine') {
      const doctors = alive(w).filter(c => tradeOf(w, c) === 'medicine' && able(c));
      const spare = doctors.filter(mine).sort((a, z) => a.skills.medicine - z.skills.medicine)[0];
      if (doctors.length >= (want.medicine ?? 0) && spare) setTrade(spare, null);
      setTrade(best, 'medicine');
    }
  }
  // then fill from laborers, best fit first, the biggest gaps first
  const have = (job: JobKind) => alive(w).filter(c => tradeOf(w, c) === job && able(c)).length;
  for (const job of (Object.keys(want) as JobKind[]).sort((a, z) => (want[z]! - have(z)) - (want[a]! - have(a)))) {
    while (have(job) < want[job]!) {
      const free = alive(w).filter(c => mine(c) && tradeOf(w, c) == null && canDo(c, job));
      if (!free.length) break;
      free.sort((a, z) => (tradeFit(w, z, job) - keep(z)) - (tradeFit(w, a, job) - keep(a)));
      setTrade(free[0], job);
    }
  }
}

/** the current charter's "N kinds of meal with M of each in store" condition, if it has one */
function varietyPart(w: World): { kinds: number; each: number } | null {
  const c = charterDef(w.charter); if (!c) return null;
  const parts = c.metric.kind === 'all' ? c.metric.parts : [c.metric];
  const v = parts.find(p => p.kind === 'variety' && p.category === 'meal') as { kinds: number; each: number } | undefined;
  return v ?? null;
}
/** Reserve existing charter stocks, then feasible meal routes; retain the old policy for comparisons. */
export function varietyTargets(w: World, kinds: number): ResourceId[] {
  const making = new Set(built(w).filter(b => workersAt(w, b.uid).length).map(b => currentRecipe(w, b)?.output).filter((x): x is ResourceId => !!x && MEALS.includes(x)));
  const feasible=(b:Building,r:Recipe)=>!BOT.feasibleVariety
    || Object.keys(r.inputs).every(k=>membersOf(k as InputKey).some(m=>suppliable(w,m,LADDER)))
    || !!workshopInputPlan(w,b,r,1,true);
  const canMake = new Set(built(w).flatMap(b => enabledRecipes(b).filter(r => MEALS.includes(r.output) && feasible(b,r)).map(r => r.output)));
  if(BOT.feasibleVariety){
    const each=varietyPart(w)?.each??1;
    const score=(m:ResourceId)=>(w.res[m]>=each?100000:0)+(canMake.has(m)?1000:0)+(canMake.has(m)&&making.has(m)?2000:0)+w.res[m]+(BOT.ruleGap&&w.forbidden.includes(m)?500:0);
    return [...MEALS].filter(m=>canMake.has(m)||w.res[m]>0).sort((a,b)=>score(b)-score(a)).slice(0,kinds);
  }
  // kinds already being saved stay chosen, so the choice doesn't swap back and forth
  const score = (m: ResourceId) => (Number(making.has(m)) * 2 + Number(canMake.has(m))) * 1000 + w.res[m] + (BOT.ruleGap && w.forbidden.includes(m) ? 500 : 0);
  return [...MEALS].sort((a, z) => score(z) - score(a)).slice(0, kinds);
}
/** Keep the food a stockpiling charter needs out of people's mouths, as long as nobody will go hungry. */
export function autoFoodRules(w: World) {
  const pop = alive(w).length;
  const raw = rawStock(w);
  const keep: ResourceId[] = [];
  const rawEaters = concernsOf(w).find(c => c.id === 'raw')?.people ?? 0;
  const close = (charterProgress(w)?.ratio ?? 0) >= 0.6;
  const relaxed = close || rawEaters < pop / 3 || !BOT.advisor || BOT.off.includes('relaxFoodRules');
  // start keeping meals back with a good pile of raw food, and only stop once it's really run down, so the rules don't
  // flip back and forth as the pile wobbles around one line
  const keeping = MEALS.some(m => w.forbidden.includes(m));
  const rawFor = (start: number, stop: number) => raw > pop * (BOT.ruleGap && keeping ? stop : start);
  // a varied table: keep back only the kinds being built up, and only until each has its share; the rest is eaten as usual
  const vpart = varietyPart(w);
  if (vpart && rawFor(2, 1.2) && (relaxed || !BOT.varietyRules)) {
    if (!BOT.varietyRules) keep.push(...MEALS);
    // each kind kept until it's comfortably over its share, and kept again only once it's eaten nearly down to it
    else for (const m of varietyTargets(w, vpart.kinds)) if (w.res[m] < vpart.each + (BOT.ruleGap ? (w.forbidden.includes(m) ? 6 : 2) : 3)) keep.push(m);
  }
  // a charter counting a meal eaten (fruit pie) keeps the meals it's made from (bread) for the ovens, the way a player
  // would: otherwise the bread is eaten as it comes out and the pie oven never gets any
  if (BOT.chainReserve && rawFor(2, 1.2)) {
    const m = charterDef(w.charter)?.metric, parts = !m ? [] : m.kind === 'all' ? m.parts : [m];
    for (const p of parts) if (p.kind === 'tally' && p.how === 'eaten') for (const b of built(w)) for (const r of enabledRecipes(b)) {
      if (!p.resources.includes(r.output)) continue;
      for (const k of Object.keys(r.inputs)) for (const x of membersOf(k as InputKey)) if (MEALS.includes(x) && !p.resources.includes(x) && !keep.includes(x)) keep.push(x);
    }
  }
  // a charter counting good meals eaten (A good table, Daily bread, Something hot): with a couple of days of them in store,
  // the stew and raw food wait, the way a player switches the stew off; the guard below releases them if stocks run low
  if (BOT.smallColony) {
    const m = charterDef(w.charter)?.metric, parts = !m ? [] : m.kind === 'all' ? m.parts : [m];
    for (const p of parts) if (p.kind === 'tally' && p.how === 'eaten' && p.resources.every(r => TIER[r] && TIER[r] !== 'plain') && tallyOf(w, 'eaten', p.resources) < p.amount) {
      const counted = p.resources.reduce((n, r) => n + w.res[r], 0);
      const plainKept = MEALS.some(r => TIER[r] === 'plain' && w.forbidden.includes(r));
      if (counted >= pop * (plainKept ? 1 : 2)) keep.push(...MEALS.filter(r => !p.resources.includes(r) && TIER[r] === 'plain'), ...RAW_FOODS);
    }
  }
  // Fed and rested: raw food stays in storage while there are meals enough, so every meal is a cooked one
  if (w.charter === 'rested' && mealTotal(w) >= pop * 1.5) keep.push(...RAW_FOODS);
  // the finales want quality meals: keep what they're made from (and the meals themselves) out of people's mouths,
  // so it reaches the ovens and the site, while there's other food enough (the starvation guard below still releases it)
  const site = w.buildings.find(b => (b.def === 'hall' || b.def === 'pavilion') && !b.built && 'feastMeal' in costOf(b));
  const feast0 = (w.charter === 'longtable' || w.charter === 'hall') && !!site && (remainingCost(site).feastMeal ?? 0) > stockOf(w, 'feastMeal');
  // a Hall still at its timber stage owes its meals later: the cakes made early are saved for it, not eaten as supper
  // and at the meals stage until they're carried in (only to there: deliveries start afresh each stage, so at the
  // drinks stage the meals are already paid and go back on the table)
  const hallAhead = BOT.smallColony && w.charter === 'hall' && !!w.buildings.find(b => b.def === 'hall' && !b.built && (b.stage ?? 0) <= 1 && ((b.delivered as Record<string, number> | undefined)?.feastMeal ?? 0) < Math.max(alive(w).length, FINALE_COLONISTS)) && stockOf(w, 'feastMeal') < Math.max(alive(w).length, FINALE_COLONISTS) + 2;
  const feast = feast0 || hallAhead;
  // or a stocked pavilion still short of a meal for someone: the meals for it are kept too
  const toppingUp = w.charter === 'longtable' && !!w.buildings.find(b => b.def === 'pavilion' && b.built) && !w.feast?.done && feastUnservedMeals(w).length > 0;
  const onRoutes = BOT.finaleRoutes && finaleRoutes(w).length > 0;
  // with a route, only its goods are kept (the reserve is path-specific); without one, the old blanket list
  // "other food enough" counts the stew too: in autumn the berries run down while the kitchen has a month of stew
  const otherFood = raw + MEALS.filter(m => !SLOTS.feastMeal.members.includes(m)).reduce((n, m) => n + w.res[m], 0);
  const plentyElse = BOT.smallColony ? otherFood > pop * (keeping ? 1.2 : 2) : rawFor(2, 1.2);
  if (BOT.supperRules && (feast || toppingUp) && plentyElse) keep.push(...(BOT.routeOnlyReserve && onRoutes ? SLOTS.feastMeal.members : ['bread', 'hotpot', 'pie', ...SLOTS.cured.members, ...SLOTS.feastMeal.members] as ResourceId[]));
  // the meals on a finale route are its ingredients, not supper
  // (and what each step takes: the hotpot for a honey cake, even when the stores already hold enough)
  const routeGoods = BOT.finaleRoutes ? finaleRoutes(w).flatMap(r => [r.good, ...r.steps.flatMap(x => [x.output, ...stepInputsOf(x)])]) : [];
  if ((feast || toppingUp) && plentyElse) keep.push(...routeGoods.filter(r => MEALS.includes(r)));
  // never let anyone starve for a charter: while what's left to eat is under 1.5 each, release the kept food with the
  // most in store (so a big pile of stew goes back on the menu before the pies anyone is saving)
  const open = () => [...MEALS, ...RAW_FOODS].filter(f => !keep.includes(f)).reduce((n, f) => n + w.res[f], 0);
  if (!BOT.varietyRules) { if (open() < pop * 1.5) keep.length = 0; }
  else while (keep.length && open() < pop * (BOT.ruleGap && keeping ? 1 : 1.5)) { keep.sort((a, z) => w.res[z] - w.res[a]); keep.shift(); }
  for (const f of [...MEALS, ...RAW_FOODS] as ResourceId[]) {
    const allowed = !keep.includes(f);
    if (allowed === w.forbidden.includes(f)) apply(w, { type: 'foodRule', food: f, allowed });
  }
  // drinks: while a finale owes quality drinks , the drinks on its routes stay
  // out of the tavern and weddings. Nobody goes hungry for want of a drink, so nothing forces them out.
  const owed = BOT.finaleRoutes ? finaleOwed(w) : {};
  const reserve = new Set<ResourceId>(Object.keys(owed).length ? [...routeGoods, ...(owed.feastDrink ? FEAST_DRINKS : [])].filter(r => CATEGORIES.drink.members.includes(r)) : []);
  const wd = winterDrinks(w);
  if (wd && wd.have < wd.need) for (const g of wd.goods) reserve.add(g);
  for (const d of CATEGORIES.drink.members) {
    const allowed = !reserve.has(d);
    if (allowed === w.forbidden.includes(d)) apply(w, { type: 'foodRule', food: d, allowed });
  }
}

// ---------- Storage ----------
const centroid = (w: World, ids: string[]) => {
  const bs = built(w).filter(b => ids.includes(b.def));
  if (!bs.length) return { x: CENTER, y: CENTER };
  const x = bs.reduce((n, b) => n + centerOf(b).x, 0) / bs.length, y = bs.reduce((n, b) => n + centerOf(b).y, 0) / bs.length;
  return { x: (x + CENTER) / 2, y: (y + CENTER) / 2 };
};
/** storehouses (food) go between the food producers and the kitchens; extra stockpiles (goods) by the woodcutters */
/**
 * Where the bot puts a building, laid out to keep walking short: the kitchens, the dining hall and the storehouse
 * make a core by the hearth; homes ring it a few steps out; gatherers weigh yield against the walk to the nearest
 * storage; workshops sit close to the core. Every doorway is turned to face the way people come from, and a gap
 * is left around each building for walking.
 */
const CORE = ['dining', 'kitchen', 'storehouse', 'pieoven', 'smokehouse', 'bakery', 'cookhouse', 'supperhouse', 'tavern'];
const HOMES = ['leanto', 'cottage'];
function botSpot(w: World, id: string): { x: number; y: number; rot: number } | null {
  const d = BUILDING_BY_ID[id];
  const g = blockedGrid(w);
  const stores = storages(w).map(spotOf);
  const toStore = (x: number, y: number) => Math.min(Math.hypot(x - CENTER, y - CENTER), ...stores.map(s => Math.hypot(x - s.x, y - s.y)));
  const pileAt = id === 'stockpile' ? storageSpot(w, id) : null;
  let best: { x: number; y: number; rot: number } | null = null, bestScore = -1e9;
  for (let rot = 0; rot < 4; rot++) {
    const f = footprint(id, rot);
    for (let x = BUILD_MIN; x <= BUILD_MAX - f.w + 1; x++) for (let y = BUILD_MIN; y <= BUILD_MAX - f.h + 1; y++) {
      const mid = { x: x + f.w / 2, y: y + f.h / 2 };
      const dK = Math.hypot(mid.x - CENTER, mid.y - CENTER);
      if (!d.needs && dK > 13) continue;
      // a walking gap all round
      let clear = true;
      for (let tx = x - 1; tx <= x + f.w && clear; tx++) for (let ty = y - 1; ty <= y + f.h && clear; ty++) {
        if (tx < 0 || ty < 0 || tx >= MAP_SIZE || ty >= MAP_SIZE) continue;
        if ((tx < x || tx >= x + f.w || ty < y || ty >= y + f.h) && g[ty * MAP_SIZE + tx] === 1 && terrainAt(w, tx, ty) !== T_WATER) clear = false;
      }
      if (!clear) continue;
      const door = d.walkable ? mid : doorTile(id, x, y, rot);
      const doorK = Math.hypot(door.x + 0.5 - CENTER, door.y + 0.5 - CENTER);
      let score: number;
      if (d.needs) {
        const e = efficiencyAt(w, id, x, y, rot).eff; if (e <= 0.2) continue;
        score = e * 10 - toStore(door.x + 0.5, door.y + 0.5) * BOT.hutPull;
      } else if (HOMES.includes(id)) {
        if (dK < 4) continue;
        score = -dK - (doorK > dK ? 0.5 : 0);
      } else if (pileAt) score = -Math.hypot(mid.x - pileAt.x, mid.y - pileAt.y) - doorK * 0.1;
      else if (CORE.includes(id)) score = -doorK * 1.2 - dK * 0.2;
      else score = BOT.shopsByStore ? -toStore(door.x + 0.5, door.y + 0.5) - doorK * 0.3 : -doorK - (doorK > dK ? 0.5 : 0);
      if (score <= bestScore) continue;
      if (!canPlace(w, id, x, y, rot).ok || coversPath(w, id, x, y, rot)) continue;
      bestScore = score; best = { x, y, rot };
    }
  }
  return best;
}
function storageSpot(w: World, id: string) {
  if (id === 'storehouse') return centroid(w, ['forager', 'dock', 'orchard', 'kitchen', 'pieoven', 'smokehouse', 'bakery', 'cookhouse', 'supperhouse']);
  if (id === 'stockpile' && w.buildings.some(b => b.def === 'stockpile')) return centroid(w, ['woodcutter', 'sawmill', 'brewery', 'ciderpress']);
  return { x: CENTER, y: CENTER };
}
/** keep food in storehouses, where it stays fresh, and goods on stockpiles */
export function autoStorage(w: World) {
  const depot = storages(w).find(b => b.uid === depots.get(w));
  if (depot) {
    if (storePrio(depot) < 2) apply(w, { type: 'storagePriority', building: depot.uid, prio: 2 });
    const allow = BOT.foodDepot === 'meals' ? MEALS : FOODS;
    if (!depot.allow || depot.allow.length !== allow.length) apply(w, { type: 'storageFilter', building: depot.uid, allow });
  }
  const piles = storages(w).filter(b => !bdef(b).keepsFresh && b !== depot);
  for (const b of storages(w)) {
    if (b === depot) continue;
    const want = bdef(b).keepsFresh && piles.length ? FOODS : null;
    const same = want === null ? b.allow === null : !!b.allow && b.allow.length === want.length;
    if (!same) apply(w, { type: 'storageFilter', building: b.uid, allow: want });
  }
  if (storages(w).some(b => bdef(b).keepsFresh)) for (const b of piles) {
    const same = !!b.allow && b.allow.length === GOODS.length;
    if (!same) apply(w, { type: 'storageFilter', building: b.uid, allow: GOODS });
  }
}

// ---------- The foreman ----------
/** the bot's switches as shipped: the foreman always plans with these, whatever an experiment has changed */
const SHIPPED_BOT = structuredClone(BOT);
/** the game's foreman (world.ts FOREMAN): the bot's staffing pass, as the game's own feature */
/**
 * what the foreman looks after besides staffing: which recipes each workshop makes (on by default: without it hardly any
 * colony finishes the finale), which goods are kept back from eating, and what each store takes (both off: they made
 * no clear difference, and keeping food back is the player's call). See docs/foreman.md.
 */
export const FOREMAN_SCOPE = { recipes: true, food: false, storage: false };
export function foremanPlan(w: World) {
  const saved = structuredClone(BOT);
  Object.assign(BOT, structuredClone(SHIPPED_BOT));
  try {
    autoStaff(w);
    if (FOREMAN_SCOPE.recipes) manageRecipes(w);
    if (FOREMAN_SCOPE.food) autoFoodRules(w);
    if (FOREMAN_SCOPE.storage) autoStorage(w);
  } finally { Object.assign(BOT, saved); }
}
FOREMAN.plan = foremanPlan;
