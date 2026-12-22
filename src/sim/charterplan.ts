// What a charter would take from where the colony stands: each condition, how close it is, and for goods the shortest
// chain of buildings still missing (build one you own, study it, or draft it). Read-only; used by the charter offer.
import { BUILDINGS, BUILDING_BY_ID, CATEGORIES, CharterMetric, MEALS, RESEARCH, RESOURCES, ResourceId, membersOf, InputKey, RENOWN, RENOWN_KIND_MIN, TIER, isGroup, inputName, renownFor, madeFrom } from './content';
import { World, alive, avgMood, beds, built, charterDef, hasPerk, siteOk, stockName, tallyOf, renownOf, FEAST_MEALS, FEAST_DRINKS, findSpot, CENTER } from './world';
import { START } from './scenario';

/** how a missing building would be got: placed (already known), studied at the desk, or drafted */
export type StepHow = 'build' | 'study' | 'draft';
export interface RouteStep { def: string; how: StepHow; research?: string }
/** ready: something built makes it; steps: buildings still needed, cheapest chain first; never: this map can't */
export interface Route { state: 'ready' | 'steps' | 'never'; steps: RouteStep[]; by?: string }
export interface ConditionPreview { text: string; have: string; met: boolean; route?: Route; routes?: { good: ResourceId; route: Route }[] }
/** readies: the finale stages its goods prepare (the Hall's materials, good meals, quality drinks), for charters below it */
export interface CharterPreview { id: string; conditions: ConditionPreview[]; rewards: string[]; readies: string[] }

const STEP_COST: Record<StepHow, number> = { build: 1, study: 2, draft: 3 };
const PLURAL: Partial<Record<ResourceId, string>> = { pie: 'fruit pies', fishpie: 'fish pies', tonic: 'tonics', poultice: 'poultices' };
const resName = (r: ResourceId) => PLURAL[r] ?? RESOURCES.find(x => x.id === r)!.name.toLowerCase();
const KIND: Record<string, string> = { meals: 'meal', drinks: 'drink' };

function howToGet(w: World, def: string): { how: StepHow | 'have'; research?: string } | null {
  const d = BUILDING_BY_ID[def];
  if (!d || !siteOk(w, d)) return null;
  if (built(w).some(b => b.def === def)) return { how: 'have' };
  if (w.owned.includes(def)) return { how: 'build' };
  const r = RESEARCH.find(x => x.unlocks.includes(def));
  if (r) return { how: 'study', research: r.id };
  if (d.draftable) return { how: 'draft' };
  return null;
}

/** the cheapest chain of buildings that would make a good, from what is built, owned, studyable or draftable */
type Found = { cost: number; steps: RouteStep[]; by: string };
export function routeFor(w: World, good: ResourceId, seen: ResourceId[] = []): Found | null {
  if (seen.includes(good) || seen.length > 5) return null;
  let best: Found | null = null;
  for (const d of BUILDINGS) for (const r of d.recipes ?? []) {
    if (r.output !== good) continue;
    const get = howToGet(w, d.id); if (!get) continue;
    let cost = get.how === 'have' ? 0 : STEP_COST[get.how];
    const steps: RouteStep[] = get.how === 'have' ? [] : [{ def: d.id, how: get.how, research: get.research }];
    let ok = true;
    for (const k of Object.keys(r.inputs) as InputKey[]) {
      // an input in stock in quantity is good enough to start; otherwise the cheapest member's chain
      const options = membersOf(k).map(m => routeFor(w, m, [...seen, good])).filter((x): x is NonNullable<typeof x> => !!x).sort((a, b) => a.cost - b.cost);
      if (!options.length) { ok = false; break; }
      cost += options[0].cost;
      for (const s of options[0].steps) if (!steps.some(x => x.def === s.def)) steps.push(s);
    }
    if (!ok) continue;
    // fewer steps first, then higher stars (the star order is already a tiebreak through BUILDINGS order)
    if (!best || cost < best.cost) best = { cost, steps, by: d.id };
  }
  return best;
}

const asRoute = (x: { cost: number; steps: RouteStep[]; by?: string } | null): Route => (!x ? { state: 'never', steps: [] } : x.steps.length ? { state: 'steps', steps: x.steps } : { state: 'ready', steps: [], by: x.by });
/** the cheapest route to any of a set of goods (any meal, any drink, any fine material) */
function routeAny(w: World, goods: ResourceId[]): Found | null {
  return goods.map(g => routeFor(w, g)).filter((x): x is NonNullable<typeof x> => !!x).sort((a, b) => a.cost - b.cost)[0] ?? null;
}
/** a building on the route: its own route to place it, plus what its fine-material cost needs */
function buildingRoute(w: World, def: string): { cost: number; steps: RouteStep[] } | null {
  const get = howToGet(w, def); if (!get) return null;
  if (get.how === 'have' && built(w).filter(b => b.def === def).length) return { cost: 0, steps: [] };
  const steps: RouteStep[] = get.how === 'have' ? [] : [{ def, how: get.how, research: get.research }];
  let cost = get.how === 'have' ? 0 : STEP_COST[get.how];
  if (BUILDING_BY_ID[def].cost.fine && !(['planks', 'bricks', 'wicker'] as ResourceId[]).some(r => w.res[r] >= (BUILDING_BY_ID[def].cost.fine ?? 0))) {
    const fine = routeAny(w, CATEGORIES.fine.members); if (!fine) return null;
    cost += fine.cost; steps.push(...fine.steps.filter(s => !steps.some(x => x.def === s.def)));
  }
  return { cost, steps };
}

const goodsName = (goods: ResourceId[]) => stockName(goods);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function preview(w: World, m: CharterMetric): ConditionPreview[] {
  const pop = alive(w).length;
  switch (m.kind) {
    case 'population': return [{ text: plural(m.amount, 'settler'), have: `${pop} now`, met: pop >= m.amount }];
    case 'avgMood': { const mood = Math.round(avgMood(w)); return [{ text: `mood ${m.amount}+ for a day`, have: `${mood} now`, met: mood >= m.amount }]; }
    case 'stock': {
      const have = Math.floor(m.resources.reduce((n, r) => n + w.res[r], 0));
      return [{ text: `${m.amount} ${goodsName(m.resources)}`, have: `${have} stored`, met: have >= m.amount, route: asRoute(routeAny(w, m.resources)) }];
    }
    case 'variety': {
      const members = CATEGORIES[m.category].members;
      const routes = members.map(good => ({ good, r: routeFor(w, good) })).filter(x => x.r).sort((a, b) => a.r!.cost - b.r!.cost);
      const ready = routes.filter(x => !x.r!.steps.length).length;
      const full = members.filter(r => w.res[r] >= m.each).length;
      return [{ text: `${m.kinds} kinds of ${KIND[CATEGORIES[m.category].name] ?? CATEGORIES[m.category].name}, ${m.each} each`, have: `${ready} made here`, met: full >= m.kinds,
        routes: routes.slice(0, m.kinds).map(x => ({ good: x.good, route: asRoute(x.r) })) }];
    }
    case 'tally': {
      const have = Math.floor(tallyOf(w, m.how, m.resources));
      // offered: counting starts when it's picked, so there's nothing to show yet; under way: the count so far
      // drinks count only when drunk at the tavern, so it's on the route (as the blueprint offers already have it)
      return [{ text: `${m.amount} ${goodsName(m.resources)} ${m.how}`, have: w.charter ? `${have} so far` : '', met: false, route: m.how === 'drunk' ? atTavern(w, routeAny(w, m.resources)) : asRoute(routeAny(w, m.resources)) }];
    }
    case 'renown': {
      const goods = (m.category === 'meal' ? MEALS : CATEGORIES.drink.members).filter(r => renownFor(r) > 0);
      const routes = separateKinds(goods.map(good => ({ good, r: routeFor(w, good) })).filter(x => x.r).sort((a, b) => a.r!.cost - b.r!.cost), [], m.kinds);
      const ready = routes.filter(x => !x.r!.steps.length).length;
      const atTable = m.how !== 'made' && m.category === 'drink';
      return [{ text: m.how === 'made' ? `${m.kinds} kinds of ${m.category} made here, ${m.min ?? RENOWN_KIND_MIN} of each` : `${m.amount} renown from ${m.kinds} kinds of ${m.category}${atTable ? ' at the tavern' : ''}`, have: `${ready} made here`, met: false,
        routes: routes.map(x => ({ good: x.good, route: atTable ? atTavern(w, x.r) : asRoute(x.r) })) }];
    }
    case 'built': {
      const n = built(w).filter(b => b.def === m.def).length;
      return [{ text: plural(m.amount, BUILDING_BY_ID[m.def].name.toLowerCase()), have: `${n} built`, met: n >= m.amount, route: n >= m.amount ? undefined : asRoute(buildingRoute(w, m.def)) }];
    }
    case 'everyoneBed': { const b = beds(w); return [{ text: 'a bed for everyone', have: `${b} beds`, met: b >= pop }]; }
    case 'allTable': {
      const table = buildingRoute(w, 'dining'), meal = routeAny(w, MEALS);
      const steps = [...(table?.steps ?? []), ...(meal?.steps ?? []).filter(s => !table?.steps.some(x => x.def === s.def))];
      return [{ text: `a day of ${m.cooked ? 'cooked ' : ''}meals at a table`, have: '', met: false, route: !table || !meal ? { state: 'never', steps: [] } : asRoute({ cost: 0, steps }) }];
    }
    case 'healthy': return [{ text: 'a day with nobody sick', have: '', met: false }];
    case 'monument': {
      const stages = BUILDING_BY_ID[m.def].stages ?? [];
      return stages.map(s => {
        const k = Object.keys(s.cost)[0] as InputKey, n = s.cost[k as keyof typeof s.cost] ?? 0;
        return { text: `${n} ${isGroup(k) ? inputName(k) : resName(k as ResourceId)}`, have: s.label.toLowerCase(), met: false, route: asRoute(routeAny(w, membersOf(k))) };
      });
    }
    case 'longTable': return [
      { text: plural(m.pop, 'settler') + ' at one feast', have: `${pop} now`, met: pop >= m.pop },
      { text: 'a good meal each', have: '', met: false, route: asRoute(routeAny(w, FEAST_MEALS)) },
      { text: 'a refined drink each', have: '', met: false, route: asRoute(routeAny(w, FEAST_DRINKS)) },
    ];
    case 'all': return m.parts.flatMap(p => preview(w, p));
  }
  return [];
}

export function charterPreview(w: World, id: string): CharterPreview {
  const def = charterDef(id)!;
  const conditions = preview(w, def.metric);
  const rewards: string[] = [];
  if (def.tier === 3) rewards.push('wins the run');
  else {
    const stipend = (START.trade.stipend[def.tier - 1] ?? 0) * (hasPerk(w, 'crownsFavour') ? 2 : 1);
    if (stipend) rewards.push(`${stipend} gold`);
    rewards.push(`strain −${Math.round(START.relief.charter * 100)}%`, 'a cornerstone');
    if (START.patience.on) rewards.push(START.patience.charter >= 100 ? 'the Crown\u2019s patience back to full' : `+${START.patience.charter} patience`);
  }
  return { id, conditions, rewards, readies: def.tier === 3 ? [] : readiesHall(def.metric) };
}
/**
 * The Hall's stages a charter's goods prepare: planks, bricks or wicker for its materials, good meals or better for the
 * meal each, quality drinks for the drink each. What a charter leaves behind is most of what it's worth (docs §11).
 */
export function readiesHall(m: CharterMetric): string[] {
  const goods = (m.kind === 'all' ? m.parts : [m]).flatMap(p => ('resources' in p ? p.resources : []) as ResourceId[]);
  const rank = (r: ResourceId) => ['plain', 'good', 'quality'].indexOf(TIER[r] ?? 'plain');
  const out: string[] = [];
  if (goods.some(r => CATEGORIES.fine.members.includes(r))) out.push('its materials');
  if (goods.some(r => MEALS.includes(r) && rank(r) >= 1) && !goods.some(r => MEALS.includes(r) && rank(r) < 1)) out.push('a good meal for each settler');
  if (goods.some(r => CATEGORIES.drink.members.includes(r) && rank(r) >= 2) && !goods.some(r => CATEGORIES.drink.members.includes(r) && rank(r) < 2)) out.push('a quality drink for each settler');
  return out;
}

/** routes for one condition while the charter is under way: the missing buildings for its goods (per kind for variety) */
/** drinks are drunk at the tavern: a charter that counts drinks drunk needs one on its route */
/**
 * The kinds to aim for, cheapest first, preferring ones not made from each other: hippocras is brewed from the ale, the
 * harvest supper from the hotpot, so serving one uses up the other. On a map with only one base drink (cider in a
 * grove) that's the only way to a second kind, so such a pair is still chosen when nothing independent is left.
 */
function separateKinds<T extends { good: ResourceId }>(sorted: T[], counting: ResourceId[], n: number): T[] {
  const out: T[] = [];
  const clashes = (x: T) => [...counting, ...out.map(o => o.good)].some(o => madeFrom(x.good, o) || madeFrom(o, x.good));
  for (const x of sorted) if (out.length < n && !clashes(x)) out.push(x);
  for (const x of sorted) if (out.length < n && !out.includes(x)) out.push(x);
  return out;
}
function atTavern(w: World, r: Found | null): Route {
  const tav = buildingRoute(w, 'tavern');
  if (!r || !tav) return asRoute(null);
  return asRoute({ ...r, cost: r.cost + tav.cost, steps: [...r.steps, ...tav.steps.filter(s => !r.steps.some(x => x.def === s.def))] });
}
export function metricRoutes(w: World, m: CharterMetric): { good?: InputKey; route: Route }[] {
  switch (m.kind) {
    case 'stock': return [{ route: asRoute(routeAny(w, m.resources)) }];
    case 'tally': return tallyOf(w, m.how, m.resources) >= m.amount ? [] : [{ route: m.how === 'drunk' ? atTavern(w, routeAny(w, m.resources)) : asRoute(routeAny(w, m.resources)) }];
    case 'renown': {
      const { points, kinds } = renownOf(w, m.category, m.min, m.how);
      if (points >= m.amount && kinds.length >= m.kinds) return [];
      // the kinds not yet counting, cheapest first, as many as are still needed (at least one, to raise the renown)
      const goods = (m.category === 'meal' ? MEALS : CATEGORIES.drink.members).filter(r => renownFor(r) > 0 && !kinds.includes(r));
      return separateKinds(goods.map(good => ({ good, r: routeFor(w, good) })).filter(x => x.r).sort((a, b) => a.r!.cost - b.r!.cost), kinds, Math.max(1, m.kinds - kinds.length))
        .map(x => ({ good: x.good, route: m.category === 'drink' && m.how !== 'made' ? atTavern(w, x.r) : asRoute(x.r) }));
    }
    case 'variety': {
      const members = CATEGORIES[m.category].members;
      const have = members.filter(r => w.res[r] >= m.each).length;
      if (have >= m.kinds) return [];
      // the kinds still short, cheapest first, as many as are still needed
      return members.filter(r => w.res[r] < m.each).map(good => ({ good, r: routeFor(w, good) })).filter(x => x.r)
        .sort((a, b) => a.r!.cost - b.r!.cost).slice(0, m.kinds - have).map(x => ({ good: x.good, route: asRoute(x.r) }));
    }
    case 'built': return [{ route: asRoute(buildingRoute(w, m.def)) }];
    case 'allTable': {
      const table = buildingRoute(w, 'dining'), meal = routeAny(w, MEALS);
      if (!table || !meal) return [{ route: { state: 'never', steps: [] } }];
      return [{ route: asRoute({ cost: 0, steps: [...table.steps, ...meal.steps.filter(s => !table.steps.some(x => x.def === s.def))] }) }];
    }
    case 'monument': {
      const b = w.buildings.find(x => x.def === m.def);
      const stage = BUILDING_BY_ID[m.def].stages?.[b?.stage ?? 0];
      if (!b) return [{ route: asRoute(buildingRoute(w, m.def)) }];
      if (b.built || !stage) return [];
      // this stage's goods, then the later stages': the Hall's topping-out drinks need planning (and maybe drafting)
      // while the masons are still being fed
      const stages = BUILDING_BY_ID[m.def].stages!.slice(b.stage ?? 0);
      const keys = [...new Set(stages.flatMap(st => Object.keys(st.cost) as InputKey[]))];
      return keys.map(k => ({ good: membersOf(k)[0], route: asRoute(routeAny(w, membersOf(k))) }));
    }
    case 'longTable': return [{ good: FEAST_MEALS[0], route: asRoute(routeAny(w, FEAST_MEALS)) }, { good: FEAST_DRINKS[0], route: asRoute(routeAny(w, FEAST_DRINKS)) }];
    default: return [];
  }
}

/**
 * The blueprints the current charter's cheapest routes are still waiting on a draft for (a mill for the dough), so
 * the next blueprint draft can offer one. Without this a charter whose only route runs through one blueprint can
 * wait on luck all game.
 */
export function draftLinks(w: World): string[] {
  const def = w.charter ? charterDef(w.charter) : undefined; if (!def) return [];
  const parts = def.metric.kind === 'all' ? def.metric.parts : [def.metric];
  return [...new Set(parts.flatMap(p => metricRoutes(w, p)).flatMap(x => x.route.steps.filter(s => s.how === 'draft').map(s => s.def)))];
}

/**
 * Drafts toward the finale (claude/mumblewood-root-families.md): the fewest blueprints still to draft to finish a
 * tier-2 charter (the one picked, or `charter` when weighing a pick) and then the finale's good meal and quality drink,
 * on this map. Each good's routes are the sets of drafted buildings that make it; the plan is the cheapest union of a
 * tier-2 route, a meal route and a drink route, counting what's owned as free. The blueprint card shows it ("Toward the
 * finale") and the bot drafts toward it, so the charter's buildings are the ones the finale reuses. `room`: a building
 * tied to a site (soil, a grove) needs room left on it; `avoid`: workshops the balance tools rule out.
 */
export function finalePlan(w: World, charter = w.charter, opts: { avoid?: string[]; room?: boolean } = {}): { need: string[]; meal?: ResourceId; drink?: ResourceId } {
  const avoid = opts.avoid ?? [], room = opts.room ?? true;
  const key = `${w.version}:${w.owned.length}:${charter}:${w.charterTier}:${room}:${avoid.join()}`;
  const cached = FINALE_PLAN.get(w);
  if (cached?.key === key) return cached.plan;
  const memo = new Map<string, Set<string>[]>();
  const roomFor = (d: typeof BUILDINGS[number]) => !room || !d.needs || built(w).some(b => b.def === d.id) || !!findSpot(w, d.id, CENTER, CENTER, true);
  const usable = BUILDINGS.filter(d => siteOk(w, d) && !avoid.includes(d.id) && roomFor(d));
  const routes = (good: ResourceId, depth = 6): Set<string>[] => {
    const k = good + depth; if (memo.has(k)) return memo.get(k)!;
    memo.set(k, []);
    let out: Set<string>[] = [];
    if (depth >= 0) for (const d of usable) for (const rec of d.recipes ?? []) {
      if (rec.output !== good) continue;
      let combos: Set<string>[] = [new Set(d.draftable && !w.owned.includes(d.id) ? [d.id] : [])];
      for (const k2 of Object.keys(rec.inputs) as InputKey[]) {
        const opts2 = membersOf(k2).flatMap(m => routes(m, depth - 1));
        if (!opts2.length) { combos = []; break; }
        combos = combos.flatMap(c => opts2.map(o => new Set([...c, ...o])));
        combos = pruneSets(combos);
      }
      out.push(...combos);
    }
    out = pruneSets(out); memo.set(k, out); return out;
  };
  const goodsOf = (id: string | null | undefined): ResourceId[] => {
    const def = id ? charterDef(id) : undefined; if (!def || def.tier !== 2) return [];
    const parts = def.metric.kind === 'all' ? def.metric.parts : [def.metric];
    return parts.flatMap(p => (p.kind === 'tally' ? p.resources : []));
  };
  const t2goods = w.charterTier <= 2 ? goodsOf(charter) : [];
  const t2 = t2goods.length ? t2goods.flatMap(g => routes(g)) : [new Set<string>()];
  let best: { need: string[]; meal?: ResourceId; drink?: ResourceId } = { need: [] };
  let bestN = Infinity;
  for (const meal of FEAST_MEALS) for (const mr of routes(meal)) for (const drink of FEAST_DRINKS) for (const dr of routes(drink)) for (const tr of t2) {
    const u = new Set([...mr, ...dr, ...tr]);
    if (u.size < bestN) { bestN = u.size; best = { need: [...u], meal, drink }; }
  }
  FINALE_PLAN.set(w, { key, plan: best });
  return best;
}
const FINALE_PLAN = new WeakMap<World, { key: string; plan: { need: string[]; meal?: ResourceId; drink?: ResourceId } }>();
/** keep only the smallest sets: drop any set that contains another */
function pruneSets(xs: Set<string>[]): Set<string>[] {
  const uniq = new Map<string, Set<string>>();
  for (const x of xs) uniq.set([...x].sort().join('+'), x);
  const all = [...uniq.values()].sort((a, b) => a.size - b.size);
  const out: Set<string>[] = [];
  for (const x of all) if (!out.some(o => [...o].every(id => x.has(id)))) out.push(x);
  return out.slice(0, 24);
}

/** the open charter's goals whose cheapest route waits on drafting this blueprint, as the charter states them */
export function draftLeadsTo(w: World, id: string): string[] {
  if (!w.charter || !charterDef(w.charter)) return [];
  return charterPreview(w, w.charter).conditions
    .filter(c => !c.met && [...(c.route ? [c.route] : []), ...(c.routes ?? []).map(r => r.route)].some(r => r.steps.some(s => s.def === id && s.how === 'draft')))
    .map(c => c.text);
}
