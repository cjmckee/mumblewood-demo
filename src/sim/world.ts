// Deterministic colony simulation. No DOM, no rendering: runs in the browser and in Node.
import {
  CLOTHING, BUILDING_BY_ID, BuildingDef, CHARTERS, CharterDef, EVENTS, FIRST_NAMES, JOB_NAMES, JobKind, JOB_KINDS, WorkKind, WORK_KINDS,
  MEALS, PERKS, RAW_FOODS, ResourceId, SHIRTS, SKINS, SURNAMES, TRAITS, TRAIT_BY_ID, BUILDINGS, buildWork,
  JOB_EVENTS, JobEventDef, ILLNESSES, RESOURCES, Recipe, InputKey, CATEGORIES, isGroup, membersOf, inputName, recipeRate, batchHours, SITES, SiteId, MEAL_MOOD, DRINK_MOOD, TIER, TIER_RANK, GoodTier, tradeable, TallyHow, RENOWN, RENOWN_KIND_MIN, atLeast,
  CharterMetric, RESEARCH, RESEARCH_BY_ID, BRANCHES_AFTER, PRICE, TRADERS, TRADER_BY_ID, LORE_BOOST, GUILD_BOOST, Tier, EventDef,
  FINALE_COLONISTS, WANTS, WANT_BY_ID, WantId, renownFor } from './content';
import { planInputBatch } from './batching';
import { draftLinks } from './charterplan';
import { START, Season, SEASONS } from './scenario';
import { seasonOf, seasonOn, rule, SEASON_NAMES } from './seasons';

// ---------- RNG ----------
export function nextRand(w: { rngState: number }): number {
  let t = (w.rngState = (w.rngState + 0x6d2b79f5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const rint = (w: World, lo: number, hi: number) => lo + Math.floor(nextRand(w) * (hi - lo + 1));
const pick = <T>(w: World, arr: T[]): T => arr[Math.floor(nextRand(w) * arr.length)];
function shuffle<T>(w: World, arr: T[]): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(nextRand(w) * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// ---------- Types ----------
export interface Memory { key: string; label: string; value: number; until: number }
export interface Thought { label: string; value: number }
export type Activity = 'working' | 'idle' | 'leisure' | 'sleeping' | 'sulking' | 'eating' | 'hauling' | 'building' | 'cleaning' | 'sick' | 'errand' | 'dressing';
export interface Illness { id: string; name: string; severity: number; worsen: number; contagious: boolean; botched?: boolean }
/** a short job created by an event; someone has to be sent to do it */
export interface Errand {
  id: number; def: string; title: string; text: string;
  hours: number; done: number; deadline: number;
  skill?: JobKind; x: number; y: number;
  assignee: number | null; pair?: [number, number];
}
export type Task =
  | { kind: 'deliver'; site: number; res: ResourceId; amount: number; via?: number }
  | { kind: 'haul'; from: number; res: ResourceId; amount: number; via?: number; /** moving it out of storage that no longer takes it */ restock?: boolean; fromInbox?: boolean }
  | { kind: 'supply'; to: number; res: ResourceId; amount: number; via?: number }
  | { kind: 'build'; site: number }
  | { kind: 'pave'; x: number; y: number; progress: number }
  | { kind: 'clean'; building: number };
export interface Carry { res: ResourceId; amount: number }

export interface Colonist {
  /** the player set their work by hand: the foreman leaves them alone until they're handed back */
  handSet?: boolean;
  id: number; name: string; traits: string[]; likes: JobKind; dislikes: JobKind;
  /** complex goods they love or dislike: a small bonus or penalty on top of the usual boost */
  tastes: { loves: ResourceId[]; dislikes: ResourceId[] };
  shirt: number; skin: number;
  x: number; y: number; px: number; py: number; jitter: number;
  path: { x: number; y: number }[]; goalKey: string; goalReached: boolean;
  hunger: number; fun: number; mood: number; moodTarget: number;
  sulking: boolean; lowMoodHours: number; left: boolean;
  /** the mood ladder: their last break (kind, when, until), and their last spell of inspiration */
  brokeAt?: number; breakKind?: BreakKind; breakUntil?: number;
  inspiredAt?: number; inspiredUntil?: number; inspiration?: 'speed' | 'output';
  /** where they're working right now: a building of their trade, picked hourly (see tradeHour). Null: laboring */
  job: number | null; bed: number | null; partner: number | null;
  /**
   * their trade: the kind of work they do (cooking, crafting...). They work whichever building of it has work, highest
   * priority first, and labor (haul, build) when none does. Null: a laborer. Missing in older saves: read from job.
   */
  trade?: JobKind | null;
  /**
   * the work grid: each kind of work at priority 1 (first) to 4 (last), or 0 (never). Every hour they take the most
   * important work that has something to do, and haul when nothing does. Missing in older saves: read from trade.
   */
  prios?: Partial<Record<WorkKind, number>>;
  /** just arrived: the player hasn't looked over their work yet (the arrival card) */
  settling?: boolean;
  /** what they did each working hour lately, for the work wants: a trade, building or hauling (last 72 hours) */
  worked?: { h: number; k: JobKind | 'building' | 'hauling' }[];
  /** the last hour they worked beside a friend */
  withFriendAt?: number;
  /** personal wants, from arrival (missing in older saves: none) */
  wants?: WantId[];
  /** the days they had a drink at the tavern, lately (for the tippler want) */
  drankOn?: number[];
  /** hour of the last good or quality meal (a comfort that eases strain for a day) */
  goodMealAt?: number;
  task: Task | null; carrying: Carry | null;
  /** eating: fetch food from storage `from`, then eat at `at`; until = 0 while walking */
  meal: { at: number | null; until: number; from: number | null; got: ResourceId | null } | null;
  activity: Activity; place: number | null; inside: number | null;
  memories: Memory[]; thoughts: Thought[];
  hadCompany: boolean; hadCompanyLastNight: boolean; drankTonight: boolean;
  joinedDay: number;
  /** smoothed beauty of where they've been lately */
  beauty: number;
  /** 1 to 10 per kind of work; 5 is average */
  skills: Record<JobKind, number>;
  illness: Illness | null;
  /** id of the errand they've been sent on */
  errand: number | null;
  died: boolean;
  starvingHours: number;
  /** a skilled settler at the edge of camp asks this much gold to join */
  fee?: number;
  /** the last thing they ate, for comfort: a cooked meal or raw food, at a table, something they love */
  lastMeal?: { cooked: boolean; table: boolean; loved: boolean; tier?: GoodTier };
  /** the last few things they ate and when (for meal variety and fresh food) */
  ate?: { r: ResourceId; h: number }[];
  /** First request for a clinic bed; retained while a displaced patient waits. */
  clinicRequestedAt?: number;
  /** the hour of their last drink */
  lastDrink?: number;
  /** cold this winter: no bed, or a home with no fuel */
  cold?: boolean;
  /** Remaining coat life in hours; absent means no personal coat. */
  coatHours?: number;
  coatFrom?: number;
  /** Personal coat hung at a storage, separate from unclaimed/tradeable stock. */
  coatStoredAt?: number;
  coatAction?: 'store' | 'collect';
}
/** what a settler does when their mood breaks; their traits pick it */
export type BreakKind = 'sulk' | 'binge' | 'bender' | 'wander' | 'brawl' | 'smash';
export interface Building {
  /** the player set its work priority, or what it makes (recipes on and off, their order, stock targets), by hand: the
   *  foreman leaves that alone until it's handed back */
  handPrio?: boolean; handRecipes?: boolean;
  uid: number; def: string; x: number; y: number;
  built: boolean; progress: number;
  delivered: Partial<Record<ResourceId, number>>;
  outbox: Partial<Record<ResourceId, number>>;
  /** ingredients carried in, waiting to be used */
  inbox: Partial<Record<ResourceId, number>>;
  clean: number;
  /** output multiplier from what's nearby (trees, bushes, water) */
  eff: number;
  /** storage buildings: what's sitting in this one */
  stock: Partial<Record<ResourceId, number>>;
  /** storage buildings: which goods it takes; null means everything */
  allow: ResourceId[] | null;
  /** storage buildings: high-priority storage fills first and is topped up from low */
  /** storage priority: 2 high, 1 medium (the default), 0 low; `high` is kept for older saves and tools. Workshops use
   *  the same levels: their trade's workers go to higher ones first */
  prio?: 0 | 1 | 2;
  high: boolean;
  /** paused by the player: nobody works here until it's resumed */
  paused?: boolean;
  /** workshops: indices of recipes the player has switched off */
  off?: number[];
  /** workshops: single options of a category or slot input the player has switched off, as "slot:good" */
  skip?: string[];
  recipeOrder?: number[];
  productionLimits?: Partial<Record<ResourceId, number>>;
  /** a workshop's batch under way: its ingredients are already used, and it makes `make` whole units once `done` reaches `make` */
  batch?: { output: ResourceId; make: number; done: number; rate: number; indoor: boolean };
  /** Earned double output waits here if the workshop shelf cannot hold it yet. */
  /** buildings built in stages (the Crown's Hall): which stage is under way */
  stage?: number;
  /** finales: how many colonists the bill is for (a good meal and a quality drink each), kept up to date while it's unbuilt */
  headcount?: number;
  /** quarter-turns from the blueprint's facing: 0 doorway towards +y, 1 towards +x, 2 towards -y, 3 towards -x. Missing means 0 */
  rot?: number;
}

/** the caravan at the hearth: what it sells (and for how much), the blueprints it carries, and what it has bought this visit */
export interface Caravan {
  arrived: number; leaves: number;
  /** who drives it (TRADERS) */
  trader: string;
  /** where it parks: two free tiles near the hearth, the cart along x */
  x: number; y: number;
  stock: Partial<Record<ResourceId, { n: number; price: number }>>;
  blueprints: { id: string; price: number }[];
  sold: Partial<Record<ResourceId, number>>;
  /** someone has been to trade this visit */
  visited: boolean;
}

export type Decision =
  | { kind: 'charter-complete'; charter: string; tier: 1 | 2; gold: number; strainBefore: number; strainAfter: number }
  | { kind: 'charter'; tier: 1 | 2 | 3; options: string[]; /** offered after abandoning one: no fresh drafts */ swap?: boolean }
  | { kind: 'blueprint'; options: string[] }
  | { kind: 'recruit'; options: Colonist[] }
  | { kind: 'perk'; options: string[]; why?: 'season' | 'charter' }
  | { kind: 'trade' }
  | { kind: 'event'; eventId: string }
  | { kind: 'errand'; errandId: number }
  | { kind: 'research'; options: string[] };

export interface LogEntry { day: number; hour: number; text: string; tone: 'good' | 'bad' | 'neutral' | 'love' }

export interface World {
  recipeBatching?: boolean;
  startDate?: { season: Season; day: number };
  seed: number; rngState: number;
  hour: number; // absolute hours since start (day 1, 06:00 = hour 6)
  colonists: Colonist[]; buildings: Building[];
  /** per tile: 0 grass, 1 tree, 2 berry bush, 3 water */
  terrain: number[];
  /** per tile: 0 none, 1 planned path, 2 laid path */
  paths: number[];
  res: Record<ResourceId, number>;
  owned: string[]; perks: string[];
  /** gold: from rent, the Crown's stipend, events and selling to the caravan */
  gold: number;
  caravan: Caravan | null;
  /** the colony's name: the player's, once chosen (named); before that colonyName() makes one from the seed */
  name?: string;
  named?: boolean;
  /** the trader due with the next caravan, announced when the last one leaves */
  nextTrader?: string;
  /** the storyteller: threat built up and not yet spent, when the last major event came, and how many of each tier */
  story?: { threat: number; lastMajor: number; counts: Record<Tier, number>; last?: Record<string, number> };
  /** passing effects from events: these buildings work at `mult` until the hour `until` */
  effects?: { id: string; label: string; defs: string[]; mult: number; until: number }[];
  /** the hour someone last died or left */
  lastLoss?: number;
  charterTier: number; charter: string | null; charterHours: number; chartersDone: string[];
  /** the foreman staffs the colony for the charter (FOREMAN below); due: something changed, so it looks again next hour */
  foreman?: boolean; foremanDue?: boolean;
  decisions: Decision[]; log: LogEntry[];
  /** goods opened for use a little at a time (a cask at the tavern, a remedy at the clinic, a log on the fire): what's left of each. Storage only ever holds whole goods */
  open?: Partial<Record<ResourceId, number>>;
  /** food going off a little each hour, out of storage that doesn't keep it fresh: a whole one is thrown out at 1 */
  rot?: Partial<Record<ResourceId, number>>;
  opinions: Record<string, number>;
  status: 'playing' | 'won' | 'lost';
  /** how the run ended, when it ended in a loss: too many gone, or the Crown's patience ran out */
  lostTo?: 'collapse' | 'patience';
  /** the Crown's patience (START.patience), 0 to 100; missing in saves from before the clock, which then has none */
  patience?: number;
  /** thirds of the open charter's progress already rewarded with patience */
  patienceThirds?: number;
  /** where the Crown's patience went and came from this run, for the end-of-run account (runAccount) */
  patienceLedger?: Partial<Record<PatienceCause, number>>;
  /** each charter closed this run: how many days it was open and how it ended */
  charterLog?: { id: string; days: number; outcome: 'done' | 'abandoned' }[];
  /** charters abandoned this run; an abandoned charter isn't offered again */
  abandoned?: string[];
  strain: number; nextEventHour: number;
  errands: Errand[]; nextErrandId: number;
  /** hourly average mood since the charter began (last 24 kept), for the mood charters */
  moodLog: number[];
  /** someone ate without a table this hour */
  ateOffTable: boolean;
  /** someone ate raw food this hour */
  ateRaw?: boolean;
  /** foods colonists are not allowed to eat (kept for charters, feasts and trade) */
  forbidden: ResourceId[];
  /** the resource sites this map has (an apple grove, a meadow, good soil) */
  sites: SiteId[];
  /** blueprint rerolls used this run; each one costs more */
  rerolls: number;
  nextUid: number; nextColonistId: number;
  autoAssignNew: boolean;
  /** Optional bot construction plan; expires at its seasonal deadline. */
  constructionReserve?: { defs: string[]; fine: number; until: number };
  /** Last routine recruitment offer, used only by the optional population taper. */
  lastRecruitDay?: number;
  /** diagnostics: running totals of where goods came from and went, e.g. 'wood:hearth' */
  flows: Record<string, number>;
  /** goods enjoyed and made since the current charter was picked, for its tally conditions */
  tally?: Record<TallyHow, Partial<Record<ResourceId, number>>>;
  /** hourly snapshots of flows, the last 24 */
  flowLog: Record<string, number>[];
  stats: { peakPop: number; couples: number; breakups: number; departures: number; mealsEaten: number; built: number; cured: number; errands: number; deaths: number };
  version: number; // bumps when buildings change shape or state, for the renderer
  /** research: projects finished, the one under way and its progress in work-hours */
  /** partial: hours already put into projects the scholar switched away from, kept for when they come back */
  research: { done: string[]; current: string | null; progress: number; partial?: Record<string, number> };
  /** the first charter has been offered */
  charterOffered?: boolean;
  /** the day blueprint drafts started: they wait for the first charter */
  draftsFrom?: number | null;
  /** the day the last blueprint draft came, the charter's thirds already rewarded, and renown enjoyed all run */
  lastDraftDay?: number;
  draftMarks?: number;
  standing?: number;
  standingDrafts?: number;
  draftsOffered?: number;
  /** hours each hold-type condition of an all-at-once charter has held */
  charterHolds?: number[];
  /** the founders' feast for the Long Table: called for tonight, when it can next be called, and whether it worked */
  feast?: { called: boolean; readyAt: number; done: boolean; last?: string };
  /** the hearth ran out of wood tonight */
  hearthCold?: boolean;
}

export const TICKS_PER_HOUR = 6;
export const MAP_SIZE = 32;
export const CENTER = 16;
/** buildings must sit inside [BUILD_MIN, BUILD_MAX] */
export const BUILD_MIN = 2, BUILD_MAX = MAP_SIZE - 3;
/** The colony collapses when this many settlers have left. */
export const MAX_DEPARTURES = 6;
/** Workshops won't burn the last of the wood. */
/** wood left in storage for the hearth: workshops and the research desk won't take it */
export const woodReserve = (_w: World) => START.woodReserve;
export const CARRY = 15;
/** recruits come this many days apart (blueprint drafts follow START.draftEvery) */
export const DRAFT_EVERY = 2;
/** a workshop's shelf for what it makes: work stops when it's full, and haulers come once HAUL_AT is ready */
export const OUTBOX_CAP = 15;
export const HAUL_AT = 4;
export const PATH_SPEED = 1.25;
export const INBOX_TARGET = 12; // Legacy comparison mode only.
export const INPUT_CAPACITY = 24;
export const INPUT_BATCH_OUTPUTS = 12;
export const INPUT_REFILL_AT = 2;
export const T_GRASS = 0, T_TREE = 1, T_BUSH = 2, T_WATER = 3, T_APPLE = 4, T_FLOWERS = 5, T_SOIL = 6, T_CLAY = 7, T_OAK = 8;

// ---------- Helpers ----------
export const day = (w: World) => Math.floor(w.hour / 24) + 1;
export const hourOfDay = (w: World) => w.hour % 24;
export const alive = (w: World) => w.colonists.filter(c => !c.left);
const has = (c: Colonist, t: string) => c.traits.includes(t);
export const hasPerk = (w: World, p: string) => w.perks.includes(p);
export const bdef = (b: Building): BuildingDef => BUILDING_BY_ID[b.def];
export const buildingByUid = (w: World, uid: number | null) => (uid == null ? undefined : w.buildings.find(b => b.uid === uid));
export const colonistById = (w: World, id: number | null) => (id == null ? undefined : w.colonists.find(c => c.id === id));
const okey = (a: number, b: number) => `${a}>${b}`;
export const opinion = (w: World, from: number, to: number) => w.opinions[okey(from, to)] ?? 0;
export const first = (c: Colonist) => c.name.split(' ')[0];
export const built = (w: World) => w.buildings.filter(b => b.built);
const sum = (o: Partial<Record<string, number>>) => Object.values(o).reduce<number>((n, v) => n + (v ?? 0), 0);

function changeOpinion(w: World, from: Colonist, to: Colonist, delta: number) {
  if (has(to, 'drama') || has(from, 'drama')) delta *= 2;
  const k = okey(from.id, to.id);
  w.opinions[k] = Math.max(-100, Math.min(100, (w.opinions[k] ?? 0) + delta));
}
function addLog(w: World, text: string, tone: LogEntry['tone'] = 'neutral') {
  w.log.push({ day: day(w), hour: Math.floor(hourOfDay(w)), text, tone });
  if (w.log.length > 200) w.log.shift();
}
function addMemory(w: World, c: Colonist, key: string, label: string, value: number, hours: number) {
  const until = w.hour + hours;
  const existing = c.memories.find(m => m.key === key);
  if (existing) { existing.until = until; existing.value = value; existing.label = label; }
  else c.memories.push({ key, label, value, until });
}
export function workersAt(w: World, uid: number) { return alive(w).filter(c => c.job === uid); }
export function beds(w: World) { return built(w).reduce((n, b) => n + (bdef(b).beds ?? 0), 0); }
export function foodTotal(w: World) { return [...RAW_FOODS, ...MEALS].reduce((n, r) => n + w.res[r], 0); }
export function mealTotal(w: World) { return MEALS.reduce((n, r) => n + w.res[r], 0); }
export function avgMood(w: World) { const a = alive(w); return a.length ? a.reduce((s, c) => s + c.mood, 0) / a.length : 0; }
export function couples(w: World) { return alive(w).filter(c => c.partner != null && c.id < c.partner).length; }
function hasBuilt(w: World, def: string) { return w.buildings.some(b => b.def === def && b.built); }

// ---------- Recipes ----------
export const recipesOf = (b: Building): Recipe[] => bdef(b).recipes ?? [];
export const recipeOn = (b: Building, i: number) => !b.off?.includes(i);
/** is this good allowed to fill this category or slot input here? */
export const optionOn = (b: Building, key: InputKey, r: ResourceId) => !b.skip?.includes(`${key}:${r}`);
/** the goods that may fill an input at this building: every member of a category or slot the player hasn't switched off */
export function optionsOf(b: Building, key: InputKey): ResourceId[] {
  return isGroup(key) ? (b.skip?.length ? membersOf(key).filter(r => optionOn(b, key, r)) : membersOf(key)) : [key as ResourceId];
}
/** switched-on recipes, best first (most stars, then the order the building lists them) */
export function orderedRecipes(b: Building): { r: Recipe; i: number }[] {
  const order=b.recipeOrder;
  return recipesOf(b).map((r,i)=>({r,i})).sort((a,z)=>order ? (order.indexOf(a.i)<0?1e6:order.indexOf(a.i))-(order.indexOf(z.i)<0?1e6:order.indexOf(z.i)) || z.r.stars-a.r.stars || a.i-z.i : z.r.stars-a.r.stars || a.i-z.i);
}
export function productionAllowed(w: World, b: Building, r: Recipe) {
  const limit=b.productionLimits?.[r.output];
  return limit==null || w.res[r.output]<limit;
}
export function enabledRecipes(b: Building, w?: World): Recipe[] {
  return orderedRecipes(b).filter(x=>recipeOn(b,x.i)&&(!w||productionAllowed(w,b,x.r))).map(x=>x.r);
}
/** how much of an input (one good, or any good in a category) sits in a workshop's inbox */
export function inInbox(b: Building, key: InputKey) { return isGroup(key) ? optionsOf(b, key).reduce((n, x) => n + (b.inbox[x] ?? 0), 0) : (b.inbox[key] ?? 0); }
/** how much of an input a workshop could get: its inbox plus storage, keeping the wood reserve */
function obtainable(w: World, b: Building, key: InputKey) {
  const ms = optionsOf(b, key);
  return ms.reduce((n, x) => n + w.res[x] + (b.inbox[x] ?? 0), 0) - (ms.includes('wood') ? woodReserve(w) : 0);
}
const recipeReady = (w: World, b: Building, r: Recipe) => w.recipeBatching !== false ? !Object.keys(r.inputs).length || !!workshopInputPlan(w,b,r,1,true) : Object.keys(r.inputs).every(k => obtainable(w, b, k as InputKey) >= 1);
/** The recipe a workshop is working toward: the best switched-on one whose ingredients can be had, else the best switched-on one. */
export function currentRecipe(w: World, b: Building): Recipe | undefined {
  const on = enabledRecipes(b,w);
  return on.length > 1 ? (on.find(r => recipeReady(w, b, r)) ?? on[0]) : on[0];
}
/** how much of a good, or of any good in a category, sits in storage */
export function stockOf(w: World, key: InputKey) { return membersOf(key).reduce((n, r) => n + w.res[r], 0); }
/** total drinks in storage (ale, and later cider, mead…) */
export function drinkTotal(w: World) { return CATEGORIES.drink.members.reduce((n, r) => n + w.res[r], 0); }
/** drinks the tavern, bards and weddings may pour: storage less the ones reserved by the drink rules */
export function drinkableTotal(w: World) { return CATEGORIES.drink.members.filter(r => !w.forbidden.includes(r)).reduce((n, r) => n + onHand(w, r), 0); }
/** take drinks out of storage, the most plentiful first; returns what was taken */
function takeDrink(w: World, n: number, why: string, c?: Colonist): ResourceId | null {
  let left = n, main: ResourceId | null = null;
  // a drinker reaches for the one they love and leaves the one they dislike; otherwise the highest tier, then the most plentiful
  // reserved drinks (the drink rules) aren't served. A serving comes from an opened cask; whole ones leave storage.
  const order = CATEGORIES.drink.members.filter(r => !w.forbidden.includes(r)).sort((p, q) => (c ? taste(c, q) - taste(c, p) : 0) || TIER_RANK[TIER[q] ?? 'plain'] - TIER_RANK[TIER[p] ?? 'plain'] || onHand(w, q) - onHand(w, p));
  for (const r of order) {
    if (onHand(w, r) <= 1e-9) continue;
    const t = useUp(w, r, left, why); if (t <= 0) continue;
    left -= t; main ??= r;
    if (left <= 1e-9) break;
  }
  if (c && main) c.lastDrink = w.hour;
  return main;
}
/** what's left of an opened good plus what's whole in storage */
export const onHand = (w: World, r: ResourceId) => w.res[r] + (w.open?.[r] ?? 0);
/**
 * use part of a good: from one already opened, opening whole ones from storage as needed. Storage loses whole goods
 * only; what's left of an opened one waits for next time. Returns how much was used.
 */
export function useUp(w: World, r: ResourceId, n: number, why: string): number {
  const open = (w.open ??= {});
  let used = 0;
  while (n - used > 1e-9) {
    if ((open[r] ?? 0) <= 1e-9) {
      if (w.res[r] < 1 - 1e-9) break;
      w.res[r] -= 1; flow(w, `${r}:-${why}`, 1); open[r] = (open[r] ?? 0) + 1; reconcileStock(w);
    }
    const t = Math.min(open[r]!, n - used); open[r]! -= t; used += t;
  }
  return used;
}
/** mood from the first drink of the evening, by kind */
export function flow(w: World, key: string, n: number) {
  if (w.flows) w.flows[key] = (w.flows[key] ?? 0) + n;
  if (w.tally) tallyFlow(w.tally, key, n);
  const i = key.indexOf(':');
  if (ENJOYED_AT.has(key.slice(i + 1)) && n > 0) {
    const r = key.slice(0, i) as ResourceId;
    if (MEALS.includes(r) || CATEGORIES.drink.members.includes(r)) w.standing = (w.standing ?? 0) + renownFor(r) * n;
  }
}
/** a blueprint draft, and when it came (START.drafts) */
export function offerDraft(w: World) { w.lastDraftDay = day(w); w.draftsOffered = (w.draftsOffered ?? 0) + 1; w.decisions.push(blueprintDecision(w)); }
/** where settlers enjoy food and drink: their own meals, the tavern, the founders' feast, weddings */
const ENJOYED_AT = new Set(['-eaten', '-drunk', '-feast', '-wedding']);
/** count a flow toward the charter's tallies: meals eaten, drinks drunk, remedies the doctor used, goods a workshop made */
function tallyFlow(t: NonNullable<World['tally']>, key: string, n: number) {
  const i = key.indexOf(':'), r = key.slice(0, i) as ResourceId, src = key.slice(i + 1);
  const how: TallyHow | null = ENJOYED_AT.has(src) ? (MEALS.includes(r) ? 'eaten' : CATEGORIES.drink.members.includes(r) ? 'drunk' : null)
    : src === '-clinic' ? 'used' : src.startsWith('+') && BUILDING_BY_ID[src.slice(1)] ? 'made' : null;
  if (how) t[how][r] = (t[how][r] ?? 0) + n;
}
const freshTally = (): NonNullable<World['tally']> => ({ eaten: {}, drunk: {}, made: {}, used: {} });
/** a tally condition's count so far */
export const tallyOf = (w: World, how: TallyHow, goods: ResourceId[]) => goods.reduce((n, r) => n + (w.tally?.[how][r] ?? 0), 0);
/** renown so far for a renown condition: points by tier for everything enjoyed, and the kinds that count toward variety */
export function renownOf(w: World, category: 'meal' | 'drink', min = RENOWN_KIND_MIN, counted?: 'made') {
  const how: TallyHow = counted ?? (category === 'meal' ? 'eaten' : 'drunk');
  const goods = category === 'meal' ? MEALS : CATEGORIES.drink.members;
  let points = 0; const kinds: ResourceId[] = [];
  for (const r of goods) {
    const per = renownFor(r), n = w.tally?.[how][r] ?? 0;
    points += per * n;
    if (per > 0 && n >= min) kinds.push(r);
  }
  return { points, kinds };
}
export function storageCap(w: World) { return built(w).reduce((n, b) => n + (bdef(b).storage ?? 0), 0); }
export function stored(w: World) { return sum(w.res); }
export const FOODS: ResourceId[] = RESOURCES.filter(r => r.kind === 'raw' || r.kind === 'meal').map(r => r.id);
export const GOODS: ResourceId[] = RESOURCES.filter(r => r.kind !== 'raw' && r.kind !== 'meal').map(r => r.id);
export function storages(w: World) { return built(w).filter(b => bdef(b).storage); }
export function accepts(b: Building, r: ResourceId) { return !!bdef(b).storage && (!b.allow || b.allow.includes(r)); }
export function roomIn(b: Building) { return (bdef(b).storage ?? 0) - sum(b.stock); }
/** free space for one kind of good (only storage that accepts it), or overall */
export function storageFree(w: World, r?: ResourceId) {
  if (!r) return Math.max(0, storageCap(w) - stored(w));
  return storages(w).filter(b => accepts(b, r)).reduce((n, b) => n + Math.max(0, roomIn(b)), 0);
}
export function keepsFresh(w: World) { return built(w).some(b => bdef(b).keepsFresh); }
/** food sitting somewhere it slowly goes off */
export function spoilingFood(w: World) {
  const fresh = storages(w).filter(b => bdef(b).keepsFresh).reduce((n, b) => n + FOODS.reduce((m, r) => m + (b.stock[r] ?? 0), 0), 0);
  return Math.max(0, FOODS.reduce((n, r) => n + w.res[r], 0) - fresh);
}
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
/** a storage's priority: haulers fill higher first; saves from before the three levels read high as 2 and the rest as medium */
export const storePrio = (b: Building): number => b.prio ?? (b.high ? 2 : 1);
/** where to put down a load of r: the nearest highest-priority storage that takes it and has room */
function storeTarget(w: World, r: ResourceId, from: { x: number; y: number }): Building | undefined {
  const all = storages(w);
  const pick = (xs: Building[]) => xs.sort((a, b) => storePrio(b) - storePrio(a) || dist(spotOf(a), from) - dist(spotOf(b), from))[0];
  return pick(all.filter(b => accepts(b, r) && roomIn(b) >= 1)) ?? pick(all.filter(b => accepts(b, r))) ?? pick(all);
}
/** where to fetch r on the way from `from` to `to`: the storage holding it with the shortest trip */
function fetchSource(w: World, r: ResourceId, from: { x: number; y: number }, to?: { x: number; y: number }): Building | undefined {
  const all = storages(w);
  const trip = (b: Building) => dist(spotOf(b), from) + (to ? dist(spotOf(b), to) : 0);
  const pick = (xs: Building[]) => xs.sort((a, b) => trip(a) - trip(b))[0];
  return pick(all.filter(b => (b.stock[r] ?? 0) >= 1)) ?? pick(all.filter(b => (b.stock[r] ?? 0) > 0)) ?? pick(all);
}
function putIn(w: World, b: Building | undefined, r: ResourceId, n: number) {
  w.res[r] += n;
  if (b && bdef(b).storage) b.stock[r] = (b.stock[r] ?? 0) + n;
}
function takeOut(w: World, b: Building | undefined, r: ResourceId, n: number) {
  const amt = Math.min(n, w.res[r]);
  w.res[r] -= amt;
  if (b && bdef(b).storage) b.stock[r] = Math.max(0, (b.stock[r] ?? 0) - amt);
  return amt;
}
/**
 * saves from before whole goods: what's fractional in storage becomes an opened good, and part-goods on workshop
 * shelves are dropped, so storage only ever holds whole ones
 */
export function wholeGoods(w: World) {
  const open = (w.open ??= {});
  for (const { id: r } of RESOURCES) {
    const whole = Math.floor(w.res[r] + 1e-9), part = w.res[r] - whole;
    if (part > 1e-9) { open[r] = (open[r] ?? 0) + part; w.res[r] = whole; }
  }
  for (const b of w.buildings) {
    for (const k of Object.keys(b.stock) as ResourceId[]) b.stock[k] = Math.floor((b.stock[k] ?? 0) + 1e-9);
    for (const box of [b.inbox, b.outbox]) for (const k of Object.keys(box) as ResourceId[]) box[k] = Math.floor((box[k] ?? 0) + 1e-9);
  }
  for (const c of w.colonists) if (c.carrying) { c.carrying.amount = Math.floor(c.carrying.amount + 1e-9); if (c.carrying.amount <= 0) { c.carrying = null; c.task = null; } }
  reconcileStock(w);
}
/**
 * w.res is the colony's total in storage; each storage building's stock says where it sits.
 * Anything that changed w.res directly (eating, events, rewards) is settled here: losses come out of the
 * fullest piles, gains go to storage nearest the hearth that accepts them.
 */
export function reconcileStock(w: World) {
  const all = storages(w);
  if (!all.length) return;
  const ctr = { x: CENTER, y: CENTER };
  for (const { id: r } of RESOURCES) {
    let diff = w.res[r] - all.reduce((n, b) => n + (b.stock[r] ?? 0), 0);
    if (Math.abs(diff) < 1e-6) continue;
    if (diff < 0) {
      for (const b of all.slice().sort((a, b2) => (b2.stock[r] ?? 0) - (a.stock[r] ?? 0))) {
        const t = Math.min(b.stock[r] ?? 0, -diff); b.stock[r] = (b.stock[r] ?? 0) - t; diff += t;
        if (diff > -1e-6) break;
      }
    } else {
      const order = all.slice().sort((a, b) => storePrio(b) - storePrio(a) || dist(spotOf(a), ctr) - dist(spotOf(b), ctr));
      for (const b of order.filter(b => accepts(b, r))) {
        const t = Math.min(Math.max(0, roomIn(b)), diff); if (t <= 0) continue;
        b.stock[r] = (b.stock[r] ?? 0) + t; diff -= t; if (diff < 1e-6) break;
      }
      if (diff > 1e-6) { const b = order.find(b => accepts(b, r)) ?? order[0]; b.stock[r] = (b.stock[r] ?? 0) + diff; }
    }
  }
}
/** settlers lost to leaving or dying; the colony collapses at MAX_DEPARTURES */
export function lost(w: World) { return w.stats.departures + w.stats.deaths; }
export function laborers(w: World) { return alive(w).filter(c => tradeOf(w, c) == null); }

// ---------- Terrain ----------
const inMap = (x: number, y: number) => x >= 0 && y >= 0 && x < MAP_SIZE && y < MAP_SIZE;
/** what's on a tile; everything past the map edge is forest */
export function terrainAt(w: World, x: number, y: number) { return inMap(x, y) ? w.terrain[y * MAP_SIZE + x] : T_TREE; }
export function pathAt(w: World, x: number, y: number) { return inMap(x, y) ? w.paths[y * MAP_SIZE + x] : 0; }

function genTerrain(w: World) {
  const t = new Array(MAP_SIZE * MAP_SIZE).fill(T_GRASS);
  const set = (x: number, y: number, v: number) => { if (inMap(x, y) && Math.hypot(x + 0.5 - CENTER, y + 0.5 - CENTER) > 4.5) t[y * MAP_SIZE + x] = v; };
  for (let x = 0; x < MAP_SIZE; x++) for (let y = 0; y < MAP_SIZE; y++) if (x < BUILD_MIN || y < BUILD_MIN || x > BUILD_MAX || y > BUILD_MAX) t[y * MAP_SIZE + x] = T_TREE;
  const blob = (cx: number, cy: number, r: number, v: number, density: number) => {
    for (let x = Math.floor(cx - r - 1); x <= cx + r + 1; x++) for (let y = Math.floor(cy - r - 1); y <= cy + r + 1; y++) {
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / r;
      if (d < 1 && nextRand(w) < density * (1.15 - d * 0.6)) set(x, y, v);
    }
  };
  const around = (minR: number, maxR: number) => { const a = nextRand(w) * Math.PI * 2, r = minR + nextRand(w) * (maxR - minR); return { x: CENTER + Math.cos(a) * r, y: CENTER + Math.sin(a) * r }; };
  // a pond, three groves, three berry patches, scattered at different angles from the hearth
  const pond = around(8, 10.5);
  for (let x = Math.floor(pond.x - 4); x <= pond.x + 4; x++) for (let y = Math.floor(pond.y - 4); y <= pond.y + 4; y++) {
    const d = Math.hypot((x + 0.5 - pond.x) / 2.8, (y + 0.5 - pond.y) / 2.1);
    if (d < 1 + (nextRand(w) - 0.5) * 0.25 && x >= BUILD_MIN && y >= BUILD_MIN && x <= BUILD_MAX && y <= BUILD_MAX) set(x, y, T_WATER);
  }
  // every colony starts on wood and berries, so one grove and one thick berry patch are always close by
  for (let i = 0; i < 3; i++) { const g = i === 0 ? around(7, 8.5) : around(7, 11); blob(g.x, g.y, 2.6 + nextRand(w), T_TREE, 0.75); }
  for (let i = 0; i < 3; i++) { const g = i === 0 ? around(5.5, 6.5) : around(5.5, 10); blob(g.x, g.y, i === 0 ? 2.1 : 1.7, T_BUSH, i === 0 ? 1 : 0.8); }
  // two of the five resource sites, each on open grass: a site makes one slot's ingredient quicker to gather, and every
  // slot has a way to fill it on any map, drinks included (below)
  const order = SITES.map(s => ({ s, k: nextRand(w) })).sort((a, b) => a.k - b.k).map(x => x.s.id).slice(0, 2);
  // every map has a drink: ale needs soil, cider a grove, mead a meadow, so a clay bank and oaks get one of those instead
  if (!order.some(id => DRINK_SITES.includes(id))) order[1] = DRINK_SITES[Math.floor(nextRand(w) * DRINK_SITES.length)];
  const onGrass = (cx: number, cy: number, r: number, v: number, density: number) => {
    for (let x = Math.floor(cx - r - 1); x <= cx + r + 1; x++) for (let y = Math.floor(cy - r - 1); y <= cy + r + 1; y++) {
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / r;
      if (d < 1 && x >= BUILD_MIN && y >= BUILD_MIN && x <= BUILD_MAX && y <= BUILD_MAX && t[y * MAP_SIZE + x] === T_GRASS && nextRand(w) < density * (1.15 - d * 0.6)) set(x, y, v);
    }
  };
  // a site that lands mostly on trees or water is too small to farm: try again elsewhere until it has room (a field's
  // soil can be just two tiles otherwise, and a map's only drink with it). Maps whose first try is big enough are unchanged.
  const SITE_TILE: Partial<Record<SiteId, number>> = { grove: T_APPLE, meadow: T_FLOWERS, soil: T_SOIL, oaks: T_OAK };
  const SITE_MIN: Partial<Record<SiteId, number>> = { soil: 14, grove: 8, meadow: 8 };
  for (const id of order) {
    let g = around(7.5, 10.5);
    for (let tries = 0; tries < 6 && SITE_TILE[id] != null; tries++) {
      // (drink sites only: oaks are a bonus, not a map's only way to something)
      if (id === 'grove') onGrass(g.x, g.y, 2.2, T_APPLE, 0.75);
      if (id === 'meadow') onGrass(g.x, g.y, 2.6, T_FLOWERS, 0.9);
      if (id === 'soil') onGrass(g.x, g.y, 2.8, T_SOIL, 1);
      if (id === 'oaks') onGrass(g.x, g.y, 2.3, T_OAK, 0.7);
      if (!DRINK_SITES.includes(id) || t.filter(v => v === SITE_TILE[id]).length >= (SITE_MIN[id] ?? 0)) break;
      g = around(7.5, 10.5);
    }
    if (id === 'clay') {
      // clay lines a stretch of the pond's shore: grass tiles next to water, around one point on the bank
      const shore: { x: number; y: number }[] = [];
      for (let x = BUILD_MIN; x <= BUILD_MAX; x++) for (let y = BUILD_MIN; y <= BUILD_MAX; y++)
        if (t[y * MAP_SIZE + x] === T_GRASS && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => t[(y + dy) * MAP_SIZE + x + dx] === T_WATER)) shore.push({ x, y });
      // try a few stretches of shore until one takes a decent bank (a pond hemmed in by trees may not)
      for (let tries = 0; tries < 4; tries++) {
        const at = shore.length ? shore[Math.floor(nextRand(w) * shore.length)] : g;
        for (const p of shore) if (Math.hypot(p.x - at.x, p.y - at.y) <= 3.5 && nextRand(w) < 0.9) set(p.x, p.y, T_CLAY);
        onGrass(at.x + 0.5, at.y + 0.5, 2.3, T_CLAY, 0.8);
        if (t.filter(v => v === T_CLAY).length >= 10) break;
      }
    }
  }
  w.sites = SITES.filter(s => order.includes(s.id)).map(s => s.id);
  w.terrain = t;
  w.paths = new Array(MAP_SIZE * MAP_SIZE).fill(0);
}

// ---------- Rotation ----------
// A blueprint is drawn facing +y: its doorway is in the middle of its +y edge. Each quarter-turn swings the doorway
// round to the next side (+x, then -y, then -x), and odd turns swap its width and depth.
/** the tiles a building covers when turned `rot` quarter-turns */
export function footprint(defId: string, rot = 0): { w: number; h: number } {
  const d = BUILDING_BY_ID[defId];
  return rot % 2 ? { w: d.h, h: d.w } : { w: d.w, h: d.h };
}
export const dims = (b: Building) => footprint(b.def, b.rot ?? 0);
/** a point in the blueprint's own unturned footprint (u across 0..w, v front-to-back 0..h, the doorway past v = h)
 *  to an offset from the building's corner tile once turned */
export function turnPoint(defId: string, rot: number, u: number, v: number): { x: number; y: number } {
  const d = BUILDING_BY_ID[defId];
  switch (((rot % 4) + 4) % 4) {
    case 1: return { x: v, y: d.w - u };
    case 2: return { x: d.w - u, y: d.h - v };
    case 3: return { x: d.h - v, y: u };
    default: return { x: u, y: v };
  }
}
/** the tile just outside the doorway, for a building at (x, y) turned `rot` */
export function doorTile(defId: string, x: number, y: number, rot = 0): { x: number; y: number } {
  const d = BUILDING_BY_ID[defId];
  const p = turnPoint(defId, rot, Math.floor(d.w / 2) + 0.5, d.h + 0.5);
  return { x: Math.floor(x + p.x), y: Math.floor(y + p.y) };
}

/** would a building here sit on top of a laid path? */
export function coversPath(w: World, defId: string, x: number, y: number, rot = 0) {
  const d = footprint(defId, rot);
  for (let tx = x; tx < x + d.w; tx++) for (let ty = y; ty < y + d.h; ty++) if (pathAt(w, tx, ty) === 2) return true;
  return false;
}

/** how well a building would work at (x, y), from 0.15 to 1 */
export function efficiencyAt(w: World, defId: string, x: number, y: number, rot = 0): { eff: number; count: number; label: string } {
  const d = { ...BUILDING_BY_ID[defId], ...footprint(defId, rot) };
  const cx = x + d.w / 2, cy = y + d.h / 2;
  const count = (kind: number, r: number) => {
    let n = 0;
    for (let tx = Math.floor(cx - r); tx <= cx + r; tx++) for (let ty = Math.floor(cy - r); ty <= cy + r; ty++)
      if (Math.hypot(tx + 0.5 - cx, ty + 0.5 - cy) <= r && terrainAt(w, tx, ty) === kind) n++;
    return n;
  };
  if (d.needs === 'trees') { const n = count(T_TREE, 4); return { eff: Math.max(0.15, Math.min(1, n / 14)), count: n, label: `${n} trees nearby` }; }
  if (d.needs === 'bushes') { const n = count(T_BUSH, 2.6); return { eff: Math.max(0.15, Math.min(1, n / 6)), count: n, label: `${n} berry bushes nearby` }; }
  if (d.needs === 'apples') { const n = count(T_APPLE, 2.6); return { eff: Math.max(0.15, Math.min(1, n / 6)), count: n, label: `${n} apple trees nearby` }; }
  if (d.needs === 'oaks') { const n = count(T_OAK, 2.6); return { eff: Math.max(0.15, Math.min(1, n / 6)), count: n, label: `${n} oaks nearby` }; }
  if (d.needs === 'flowers') {
    // flower beds count as two tiles of meadow each, so a player can plant a meadow where there isn't one
    const beds = w.buildings.filter(b => b.built && b.def === 'flowerbed' && Math.hypot(b.x + 0.5 - cx, b.y + 0.5 - cy) <= 3).length;
    const n = count(T_FLOWERS, 3) + beds * 2;
    return { eff: Math.max(0.15, Math.min(1, n / 10)), count: n, label: `${count(T_FLOWERS, 3)} meadow tiles${beds ? ` and ${beds} flower bed${beds > 1 ? 's' : ''}` : ''} nearby` };
  }
  if (d.needs === 'clay') { const n = count(T_CLAY, 2.2); return { eff: Math.max(0.15, Math.min(1, n / 4)), count: n, label: `${n} tiles of clay bank nearby` }; }
  if (d.needs === 'soil') {
    let n = 0;
    for (let tx = x; tx < x + d.w; tx++) for (let ty = y; ty < y + d.h; ty++) if (terrainAt(w, tx, ty) === T_SOIL) n++;
    return { eff: n ? Math.max(0.15, n / (d.w * d.h)) : 0, count: n, label: `${n} of ${d.w * d.h} tiles on good soil` };
  }
  if (d.needs === 'water') return { eff: touchesWater(w, defId, x, y, rot) ? 1 : 0, count: 0, label: touchesWater(w, defId, x, y, rot) ? 'On the water' : 'Must touch water' };
  return { eff: 1, count: 0, label: '' };
}
function touchesWater(w: World, defId: string, x: number, y: number, rot = 0) {
  const d = footprint(defId, rot);
  for (let tx = x - 1; tx <= x + d.w; tx++) for (let ty = y - 1; ty <= y + d.h; ty++) if (terrainAt(w, tx, ty) === T_WATER) return true;
  return false;
}

/** beauty of a spot: decorations nearby, laid paths, bushes and water; mess makes it worse */
export function beautyAt(w: World, x: number, y: number): number {
  let b = 0;
  for (const bd of w.buildings) {
    const d = bdef(bd), f = dims(bd);
    const cx = bd.x + f.w / 2, cy = bd.y + f.h / 2;
    const dist = Math.hypot(cx - x, cy - y);
    if (bd.built && d.beauty && dist < 3.5) b += d.beauty * (1 - dist / 4);
    if (!bd.built && dist < 2.5) b -= 1.5;
    if (bd.built && d.walkable && d.storage && dist < 2.5) b -= 1;
  }
  const tx = Math.floor(x), ty = Math.floor(y);
  if (pathAt(w, tx, ty) === 2) b += 1;
  for (let ax = tx - 1; ax <= tx + 1; ax++) for (let ay = ty - 1; ay <= ty + 1; ay++) {
    const t = terrainAt(w, ax, ay);
    if (t === T_BUSH || t === T_WATER) b += 0.3;
  }
  return b;
}

// ---------- Geometry ----------
/** the tile people stand on to use a building: just in front of its lower edge */
export function spotOf(b: Building): { x: number; y: number } {
  const d = bdef(b), f = dims(b);
  if (d.walkable) return { x: b.x + f.w / 2, y: b.y + f.h / 2 };
  const p = turnPoint(b.def, b.rot ?? 0, d.decor ? 0.5 : Math.floor(d.w / 2) + 0.5, d.decor ? 1.5 : d.h + 0.5);
  return { x: b.x + p.x, y: b.y + p.y };
}
export const centerOf = (b: Building) => ({ x: b.x + dims(b).w / 2, y: b.y + dims(b).h / 2 });

export function blockedGrid(w: World, ignore?: number): Uint8Array {
  const g = new Uint8Array(MAP_SIZE * MAP_SIZE);
  for (let i = 0; i < g.length; i++) if (w.terrain[i] === T_WATER) g[i] = 1;
  for (const b of w.buildings) {
    if (b.uid === ignore) continue;
    const d = bdef(b), f = dims(b);
    for (let x = b.x; x < b.x + f.w; x++) for (let y = b.y; y < b.y + f.h; y++) g[y * MAP_SIZE + x] = d.walkable ? 2 : 1;
  }
  return g;
}

export type PlaceCheck = { ok: true } | { ok: false; reason: string };
export function canPlace(w: World, defId: string, x: number, y: number, rot = 0): PlaceCheck {
  if (!BUILDING_BY_ID[defId]) return { ok: false, reason: 'Unknown building.' };
  const d = { ...BUILDING_BY_ID[defId], ...footprint(defId, rot) };
  if (x < BUILD_MIN || y < BUILD_MIN || x + d.w - 1 > BUILD_MAX || y + d.h - 1 > BUILD_MAX) return { ok: false, reason: 'Too close to the forest.' };
  const g = blockedGrid(w);
  for (let tx = x; tx < x + d.w; tx++) for (let ty = y; ty < y + d.h; ty++) {
    if (g[ty * MAP_SIZE + tx] && terrainAt(w, tx, ty) !== T_WATER) return { ok: false, reason: 'Something is already there.' };
    const t = terrainAt(w, tx, ty);
    if (t === T_WATER) return { ok: false, reason: 'You can\u2019t build on water.' };
    if (t === T_TREE) return { ok: false, reason: 'There are trees in the way.' };
    if (t === T_BUSH) return { ok: false, reason: 'There are berry bushes in the way.' };
    if (t === T_APPLE) return { ok: false, reason: 'There are apple trees in the way.' };
    if (t === T_OAK) return { ok: false, reason: 'There are oaks in the way.' };
    if (t === T_FLOWERS) return { ok: false, reason: 'The wildflower meadow is in the way.' };
    if (t === T_CLAY) return { ok: false, reason: 'The clay bank is in the way.' };
  }
  if (!d.walkable && !d.decor) {
    const { x: sx, y: sy } = doorTile(defId, x, y, rot);
    if (sx < BUILD_MIN - 1 || sy < BUILD_MIN - 1 || sx > BUILD_MAX + 1 || sy > BUILD_MAX + 1 || g[sy * MAP_SIZE + sx] === 1) return { ok: false, reason: 'The doorway is blocked.' };
  }
  if (d.needs === 'water' && !touchesWater(w, defId, x, y, rot)) return { ok: false, reason: 'A dock has to touch the water.' };
  if (d.needs === 'soil' && efficiencyAt(w, defId, x, y, rot).count < 2) return { ok: false, reason: 'A field has to sit on good soil.' };
  for (const b of w.buildings) {
    if (bdef(b).walkable || bdef(b).decor) continue;
    const s = spotOf(b), sx = Math.floor(s.x), sy = Math.floor(s.y);
    if (sx >= x && sx < x + d.w && sy >= y && sy < y + d.h) return { ok: false, reason: `That would block the ${bdef(b).name.toLowerCase()} door.` };
  }
  return { ok: true };
}

/** Find a free spot for a building, spiralling out from a point. Leaves a 1-tile path around it. */
export function findSpot(w: World, defId: string, nearX = CENTER, nearY = CENTER, margin = true): { x: number; y: number } | null {
  if (BUILDING_BY_ID[defId].needs) {
    // try the closest 300 candidates and keep the best output, nudged towards the centre
    let best: { x: number; y: number } | null = null, bestScore = -1e9;
    const d = BUILDING_BY_ID[defId];
    for (let x = BUILD_MIN; x <= BUILD_MAX - d.w + 1; x++) for (let y = BUILD_MIN; y <= BUILD_MAX - d.h + 1; y++) {
      const dist = Math.hypot(x + d.w / 2 - nearX, y + d.h / 2 - nearY);
      if (dist > 12) continue;
      const e = efficiencyAt(w, defId, x, y).eff;
      if (e <= 0.2) continue;
      if (!canPlace(w, defId, x, y).ok) continue;
      const score = e * 10 - dist * 0.35;
      if (score > bestScore) { bestScore = score; best = { x, y }; }
    }
    if (best) return best;
  }
  const d = BUILDING_BY_ID[defId];
  const g = blockedGrid(w);
  const cands: { x: number; y: number; dist: number }[] = [];
  for (let x = BUILD_MIN; x <= BUILD_MAX - d.w + 1; x++) for (let y = BUILD_MIN; y <= BUILD_MAX - d.h + 1; y++) {
    cands.push({ x, y, dist: Math.hypot(x + d.w / 2 - nearX, y + d.h / 2 - nearY) });
  }
  cands.sort((a, b) => a.dist - b.dist || a.x - b.x || a.y - b.y);
  for (const c of cands) {
    if (!canPlace(w, defId, c.x, c.y).ok) continue;
    if (coversPath(w, defId, c.x, c.y)) continue;
    if (margin) {
      let clear = true;
      for (let tx = c.x - 1; tx <= c.x + d.w && clear; tx++) for (let ty = c.y - 1; ty <= c.y + d.h + 1 && clear; ty++) {
        if (tx < 0 || ty < 0 || tx >= MAP_SIZE || ty >= MAP_SIZE) continue;
        if (g[ty * MAP_SIZE + tx] === 1) clear = false;
      }
      if (!clear) continue;
    }
    return { x: c.x, y: c.y };
  }
  return null;
}

// A* on the tile grid, 8 directions, no corner cutting. Returns waypoints at tile centres.
function findPath(w: World, grid: Uint8Array, fx: number, fy: number, tx: number, ty: number): { x: number; y: number }[] | null {
  const sx = Math.floor(fx), sy = Math.floor(fy), gx = Math.floor(tx), gy = Math.floor(ty);
  const N = MAP_SIZE, idx = (x: number, y: number) => y * N + x;
  const inb = (x: number, y: number) => x >= 0 && y >= 0 && x < N && y < N;
  if (!inb(sx, sy) || !inb(gx, gy)) return null;
  const pass = (x: number, y: number) => inb(x, y) && (grid[idx(x, y)] !== 1 || (x === gx && y === gy) || (x === sx && y === sy));
  const gS = new Float32Array(N * N).fill(Infinity), from = new Int32Array(N * N).fill(-1), closed = new Uint8Array(N * N);
  const open: number[] = [idx(sx, sy)]; gS[idx(sx, sy)] = 0;
  const h = (i: number) => { const x = i % N, y = (i / N) | 0; const dx = Math.abs(x - gx), dy = Math.abs(y - gy); return Math.max(dx, dy) + 0.414 * Math.min(dx, dy); };
  let found = false, guard = 0;
  while (open.length && guard++ < 4000) {
    let bi = 0; for (let i = 1; i < open.length; i++) if (gS[open[i]] + h(open[i]) < gS[open[bi]] + h(open[bi])) bi = i;
    const cur = open.splice(bi, 1)[0];
    if (cur === idx(gx, gy)) { found = true; break; }
    closed[cur] = 1;
    const cx = cur % N, cy = (cur / N) | 0;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      if (!dx && !dy) continue;
      const nx = cx + dx, ny = cy + dy;
      if (!pass(nx, ny)) continue;
      if (dx && dy && (!pass(cx + dx, cy) || !pass(cx, cy + dy))) continue;
      const ni = idx(nx, ny); if (closed[ni]) continue;
      const ng = gS[cur] + (dx && dy ? 1.414 : 1) * (w.paths[ni] === 2 ? 0.8 : 1);
      if (ng < gS[ni]) { gS[ni] = ng; from[ni] = cur; if (!open.includes(ni)) open.push(ni); }
    }
  }
  if (!found) return null;
  const pts: { x: number; y: number }[] = [];
  for (let i = idx(gx, gy); i !== idx(sx, sy) && i >= 0; i = from[i]) pts.push({ x: (i % N) + 0.5, y: ((i / N) | 0) + 0.5 });
  pts.reverse();
  if (pts.length) pts.pop(); // last waypoint replaced by the exact goal
  return pts;
}

// ---------- Creation ----------
/** A stable random number from the seed and a colonist id. Tastes use this instead of the world RNG so adding them shifts no other draw. */
function idRoll(seed: number, id: number, salt: number) {
  let h = (seed ^ Math.imul(id + 1, 0x9e3779b1) ^ Math.imul(salt + 7, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d); h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** one loved and one disliked good from a category, when it has at least two kinds. Nobody dislikes a quality
 *  meal: the founders' feast serves them, and a settler who'd refuse one would sink the finale on a dice roll. */
function tastesFor(w: World, id: number): Colonist['tastes'] {
  const t: Colonist['tastes'] = { loves: [], dislikes: [] };
  [CATEGORIES.meal.members, CATEGORIES.drink.members].forEach((goods, k) => {
    if (goods.length < 2) return;
    const love = goods[Math.floor(idRoll(w.seed, id, k * 2) * goods.length)];
    const rest = goods.filter(g => g !== love && TIER[g] !== 'quality');
    t.loves.push(love); t.dislikes.push(rest[Math.floor(idRoll(w.seed, id, k * 2 + 1) * rest.length)]);
  });
  return t;
}
const TASTE_BONUS = 3;
/** meals in the order a colonist reaches for them: loved, then the rest, disliked last */
/**
 * what someone reaches for in the larder: favourites first, then what their wants ask for (something sweet for a sweet
 * tooth; something they haven't had lately for a gourmand), then the usual order
 */
function mealOrder(c: Colonist) {
  const recent = new Set((c.ate ?? []).slice(-3).map(a => a.r));
  const sweet = c.wants?.includes('sweetTooth'), gourmand = c.wants?.includes('gourmand');
  const want = (r: ResourceId) => (sweet && SWEET.includes(r) ? 1 : 0) + (gourmand && !recent.has(r) ? 1 : 0);
  return [...MEALS].sort((a, b) => taste(c, b) - taste(c, a) || want(b) - want(a));
}
const taste = (c: Colonist, r: ResourceId) => (c.tastes.loves.includes(r) ? 1 : c.tastes.dislikes.includes(r) ? -1 : 0);
const goodName = (r: ResourceId) => RESOURCES.find(x => x.id === r)!.name.toLowerCase();
function tasteMemory(w: World, c: Colonist, r: ResourceId, key = 'taste') {
  c.memories = c.memories.filter(m => m.key !== key);
  if (taste(c, r) > 0) addMemory(w, c, key, `Favourite: ${goodName(r)}`, TASTE_BONUS, 14);
  else if (taste(c, r) < 0) addMemory(w, c, key, `Doesn’t care for ${goodName(r)}`, -TASTE_BONUS, 14);
}

function makeColonist(w: World, usedNames: Set<string>): Colonist {
  let name = '';
  for (let i = 0; i < 50; i++) { name = `${pick(w, FIRST_NAMES)} ${pick(w, SURNAMES)}`; if (!usedNames.has(name.split(' ')[0])) break; }
  usedNames.add(name.split(' ')[0]);
  const traits: string[] = [];
  for (const t of shuffle(w, TRAITS)) {
    if (traits.length >= 2) break;
    if (t.id === 'tippler') continue; // a want now
    if (t.group && traits.some(x => TRAIT_BY_ID[x].group === t.group)) continue;
    traits.push(t.id);
  }
  const jobs = JOB_KINDS;
  const likes = pick(w, jobs);
  let dislikes = pick(w, jobs);
  while (dislikes === likes) dislikes = pick(w, jobs);
  const skills = Object.fromEntries(jobs.map(j => [j, 2 + Math.floor(nextRand(w) * 4)])) as Record<JobKind, number>;
  skills[likes] = Math.min(10, skills[likes] + 3);
  skills[dislikes] = Math.max(1, skills[dislikes] - 1);
  const talent = pick(w, jobs); skills[talent] = Math.min(10, skills[talent] + 4);
  // only wants this game can meet: a want for a building that's left out (START.core.off) is never rolled
  const meetable = WANTS.filter(x => x.work || !x.buildings.length || x.buildings.some(id => !START.core.off.buildings.includes(id)));
  const wants = shuffle(w, meetable).slice(0, START.wants.per).map(x => x.id);
  return {
    wants,
    id: w.nextColonistId, tastes: tastesFor(w, w.nextColonistId++), name, traits, likes, dislikes,
    shirt: pick(w, SHIRTS), skin: pick(w, SKINS),
    x: CENTER + nextRand(w) * 2 - 1, y: CENTER + 2.5 + nextRand(w), px: 0, py: 0, jitter: nextRand(w),
    path: [], goalKey: '', goalReached: false,
    hunger: 70 + nextRand(w) * 30, fun: 60, mood: 55, moodTarget: 55,
    sulking: false, lowMoodHours: 0, left: false,
    job: null, bed: null, partner: null, task: null, carrying: null, meal: null,
    activity: 'idle', place: null, inside: null,
    memories: [], thoughts: [], hadCompany: true, hadCompanyLastNight: true, drankTonight: false,
    joinedDay: 1, beauty: 0, skills, illness: null, errand: null, died: false, starvingHours: 0,
    prios: defaultPrios({ likes, dislikes, skills }),
  };
}

/** make a settler a skilled hand: their two best kinds of work at expert level, a good trait, no bad one, and a fee */
function skilled(w: World, c: Colonist) {
  const t = START.trade;
  c.skills[c.likes] = Math.max(c.skills[c.likes], 8 + Math.floor(nextRand(w) * 3));
  const second = pick(w, JOB_KINDS.filter(j => j !== c.likes && j !== c.dislikes));
  c.skills[second] = Math.max(c.skills[second], 7 + Math.floor(nextRand(w) * 3));
  const bad = ['grumbler', 'lazy', 'drama', 'hummer', 'vain', 'picky', 'glutton'];
  c.traits = c.traits.filter(x => !bad.includes(x));
  const good = pick(w, ['diligent', 'sunny', 'stoic'].filter(x => TRAIT_BY_ID[x] && !c.traits.includes(x)));
  if (good && !(TRAIT_BY_ID[good].group && c.traits.some(x => TRAIT_BY_ID[x].group === TRAIT_BY_ID[good].group))) c.traits = [good, ...c.traits].slice(0, 2);
  c.fee = t.skilledFee[0] + Math.floor(nextRand(w) * (t.skilledFee[1] - t.skilledFee[0] + 1));
}

function newBuilding(w: World, def: string, x: number, y: number, isBuilt: boolean, rot = 0): Building {
  const b: Building = { uid: w.nextUid++, def, x, y, built: isBuilt, progress: 0, delivered: {}, outbox: {}, inbox: {}, clean: 100, eff: efficiencyAt(w, def, x, y, rot).eff || 1, stock: {}, allow: null, high: false };
  if (rot % 4) b.rot = rot % 4;
  w.buildings.push(b); w.version++;
  return b;
}

/** the cottage as content.ts has it, so a scenario's cheaper cottage (START.core.comforts.cottage) can be undone */
const COTTAGE_COST = { ...BUILDING_BY_ID.cottage.cost };
/** the cottage's cost as the scenario has it: set at load (a saved game never passes through createWorld) and again for each new world */
export function applyComfortCosts(sc: typeof START = START) { BUILDING_BY_ID.cottage.cost = { ...(sc.core.comforts.cottage ?? COTTAGE_COST) } as BuildingDef['cost']; }
applyComfortCosts();
export function createWorld(seed: number, options: { colonists?: number; startDate?: { season: Season; day: number } } = {}): World {
  const sc = { ...START, colonists: options.colonists ?? START.colonists };
  applyComfortCosts(sc);
  const startDate = { ...(options.startDate ?? START.seasons.start) };
  if (!Number.isInteger(sc.colonists) || sc.colonists < 1) throw new Error('Starting settlers must be a positive integer.');
  if (!SEASONS.includes(startDate.season) || !Number.isInteger(startDate.day) || startDate.day < 1 || startDate.day > START.seasons.days) throw new Error('Invalid starting season or day.');
  const w: World = {
    recipeBatching: true, startDate, seed, rngState: seed >>> 0, hour: 6,
    colonists: [], buildings: [], terrain: [], paths: [],
    res: { flax: 0, cloth: 0, hides: 0, leather: 0, coats: 0, wood: 0, berries: 0, fish: 0, mushrooms: 0, stew: 0, pie: 0, smokedFish: 0, planks: 0, ale: 0, apples: 0, grain: 0, honey: 0, cider: 0, mead: 0, clay: 0, reeds: 0, bricks: 0, wicker: 0, herbs: 0, flour: 0, bread: 0, poultice: 0, tonic: 0, acorns: 0, driedMushrooms: 0, hotpot: 0, cordial: 0, hippocras: 0, supper: 0, fishpie: 0, honeycake: 0, harvest: 0, ...sc.res },
    // without research its basic buildings (a kitchen, a mess hall, a clinic...) are known from the start, and there's no desk
    owned: [...new Set([...(sc.core.research ? sc.unlocked : [...sc.unlocked.filter(id => id !== 'desk'), ...RESEARCH.filter(r => !r.branch).flatMap(r => r.unlocks)]), ...sc.core.comforts.known])].filter(id => !sc.core.off.buildings.includes(id)), perks: [], gold: sc.trade.gold, caravan: null,
    charterTier: 1, charter: null, charterHours: 0, chartersDone: [],
    decisions: [], log: [], opinions: {}, status: 'playing', strain: 0, patience: sc.patience.on ? sc.patience.start : undefined, nextEventHour: 24 * 1.6, sites: [], rerolls: 0,
    errands: [], nextErrandId: 1, moodLog: [], ateOffTable: false, forbidden: [],
    nextUid: 1, nextColonistId: 1, autoAssignNew: false, open: {}, rot: {},
    flows: {}, flowLog: [],
    stats: { peakPop: sc.colonists, couples: 0, breakups: 0, departures: 0, mealsEaten: 0, built: 0, cured: 0, errands: 0, deaths: 0 },
    version: 0, research: { done: [], current: null, progress: 0 },
  };
  // the map has its own seed when the game is played on one map (START.core.mapSeed); the run's seed then rolls
  // only the dice: settlers, events, offers
  const mapSeed = sc.core.mapSeed;
  if (mapSeed != null) w.rngState = mapSeed >>> 0;
  for (let i = 0; i < 20; i++) nextRand(w);
  genTerrain(w);
  if (mapSeed != null) { w.rngState = (seed ^ 0x2545f491) >>> 0; for (let i = 0; i < 20; i++) nextRand(w); }
  addLog(w, `Scouts report ${w.sites.map(id => SITES.find(x => x.id === id)!.name).join(' and ')} nearby.`, 'good');
  newBuilding(w, 'hearth', CENTER - 1, CENTER - 1, true);
  for (const id of sc.place) {
    const s = findSpot(w, id, CENTER, CENTER, true);
    if (s) newBuilding(w, id, s.x, s.y, true);
  }
  // a little ring of path around the hearth
  for (let x = CENTER - 2; x <= CENTER + 1; x++) for (let y = CENTER - 2; y <= CENTER + 1; y++) {
    const edge = x === CENTER - 2 || x === CENTER + 1 || y === CENTER - 2 || y === CENTER + 1;
    if (edge && !blockedGrid(w)[y * MAP_SIZE + x]) w.paths[y * MAP_SIZE + x] = 2;
  }
  const names = new Set<string>();
  for (let i = 0; i < sc.colonists; i++) w.colonists.push(makeColonist(w, names));
  for (const c of w.colonists) { c.px = c.x; c.py = c.y; }
  assignBeds(w);
  autoAssign(w);
  addLog(w, sc.intro[0], 'good');
  for (const line of sc.intro.slice(1)) addLog(w, line, 'neutral');
  return w;
}

function assignBeds(w: World) {
  const slots: { uid: number }[] = [];
  const order = { cozy: 0, basic: 1, rough: 2 } as Record<string, number>;
  for (const b of built(w).sort((a, b2) => order[bdef(a).bedQuality ?? 'rough'] - order[bdef(b2).bedQuality ?? 'rough'])) {
    for (let i = 0; i < (bdef(b).beds ?? 0); i++) slots.push({ uid: b.uid });
  }
  // the best beds go first to those who care most: the vain, and homebodies
  const keen = (c: Colonist) => Number(has(c, 'vain')) + Number(!!c.wants?.includes('homebody'));
  const people = alive(w).sort((a, b) => keen(b) - keen(a));
  for (const c of people) c.bed = null;
  for (const c of people) {
    if (c.bed != null) continue;
    const s = slots.shift();
    if (!s) break;
    c.bed = s.uid;
    const p = colonistById(w, c.partner);
    if (p && !p.left && p.bed == null) {
      const i = slots.findIndex(x => x.uid === s.uid);
      if (i >= 0) { p.bed = s.uid; slots.splice(i, 1); }
    }
  }
}

/** blueprints that help a charter; a draft always offers one while the colony owns fewer than two */
export const charterHelpers = (id: string | null) => (id ? CHARTERS.find(c => c.id === id)?.helpers ?? [] : []);
export const charterDef = (id: string | null) => (id ? CHARTERS.find(c => c.id === id) : undefined);
/** a charter offer: charters of the tier, on maps that have the sites they need, leaving out any abandoned this run */
function charterPool(w: World, tier: 1 | 2 | 3): CharterDef[] {
  const fits = (c: CharterDef) => c.tier === tier && !START.core.off.charters.includes(c.id) && (!c.sites || c.sites.every(x => w.sites.includes(x)));
  const pool = CHARTERS.filter(c => fits(c) && !w.abandoned?.includes(c.id));
  return pool.length ? pool : CHARTERS.filter(fits);
}
function charterDecision(w: World, tier: 1 | 2 | 3, swap = false): Decision {
  const pool = charterPool(w, tier);
  const d: Decision = { kind: 'charter', tier, options: shuffle(w, pool).slice(0, 3).map(c => c.id) };
  if (swap) d.swap = true;
  return d;
}
/** the Crown's patience a game day costs now: START.patience.drain, rising by its ramp as the run goes on (if it has one) */
export function patiencePerDay(w: World) {
  const p = START.patience;
  return p.drain * (p.ramp > 0 ? 1 + Math.max(0, w.hour / 24 - 1) / p.ramp : 1) * (p.byTier?.[Math.min(3, Math.max(1, w.charterTier)) - 1] ?? 1);
}
/** days until the Crown's patience runs out at the coming days' rate, with nothing refilling it (null with no clock) */
export function patienceDaysLeft(w: World): number | null {
  if (w.patience == null) return null;
  let left = w.patience, h = 0;
  const p = START.patience;
  const tier = p.byTier?.[Math.min(3, Math.max(1, w.charterTier)) - 1] ?? 1;
  for (; left > 0 && h < 24 * 99; h++) left -= p.drain * tier * (p.ramp > 0 ? 1 + Math.max(0, (w.hour + h) / 24 - 1) / p.ramp : 1) / 24;
  return h / 24;
}
export type PatienceCause = 'waiting' | 'death' | 'left' | 'abandon' | 'third' | 'charter' | 'event';
/** change the Crown's patience (kept within 0–100) and note what moved it */
function movePatience(w: World, n: number, cause: PatienceCause) {
  if (w.patience == null) return;
  const before = w.patience;
  w.patience = Math.max(0, Math.min(100, w.patience + n));
  const l = (w.patienceLedger ??= {});
  l[cause] = (l[cause] ?? 0) + (w.patience - before);
}
function spendPatience(w: World, n: number, cause: PatienceCause) { if (n > 0) movePatience(w, -n, cause); }
/** a charter closes: note how long it was open */
function logCharter(w: World, id: string, outcome: 'done' | 'abandoned') { (w.charterLog ??= []).push({ id, days: +(w.charterHours / 24).toFixed(1), outcome }); }

/**
 * The end-of-run account: where the Crown's patience went and came from, how long each charter took (the open one
 * too), and the charter that took longest. Shown when a run ends and in the patience panel, so a lost run says why.
 */
export function runAccount(w: World) {
  const l = w.patienceLedger ?? {};
  const flows = (Object.entries(l) as [PatienceCause, number][]).filter(([, v]) => Math.abs(v) >= 0.5).map(([cause, v]) => ({ cause, value: Math.round(v) }));
  const charters = [...(w.charterLog ?? []), ...(w.charter ? [{ id: w.charter, days: +(w.charterHours / 24).toFixed(1), outcome: 'open' as const }] : [])];
  const longest = charters.length ? charters.reduce((a, b) => (b.days > a.days ? b : a)) : null;
  return { flows, charters, longest };
}
/** whether the open charter can be abandoned now: one is open, and the Crown would still be patient afterwards */
export function canAbandon(w: World): string | null {
  if (w.status !== 'playing') return 'The run is over.';
  if (!w.charter) return 'No charter to abandon.';
  if (w.decisions.some(d => d.kind === 'charter')) return 'A charter is already being chosen.';
  if (w.patience != null && w.patience <= START.patience.abandon) return 'The Crown wouldn\u2019t stand for it.';
  if (charterPool(w, w.charterTier as 1 | 2 | 3).every(c => c.id === w.charter)) return 'The Crown has no other charter to offer.';
  return null;
}

// ---------- Research ----------
export const desks = (w: World) => built(w).filter(b => b.def === 'desk');
/** projects not yet done */
export const researchLeft = (w: World) => RESEARCH.filter(r => !w.research.done.includes(r.id));
/** basics the scholar has learned; the specialization branches open after BRANCHES_AFTER of them */
export const basicsDone = (w: World) => RESEARCH.filter(r => !r.branch && w.research.done.includes(r.id)).length;
/** what can be studied now: any basic left, and in each branch the next project once the branches are open */
export const researchOpen = (w: World) => researchLeft(w).filter(r => !r.branch || (basicsDone(w) >= BRANCHES_AFTER && (!r.after || w.research.done.includes(r.after))));
function researchDecision(w: World, fixed?: string[]): Decision {
  // basics first, then the branches
  const open = researchOpen(w).sort((a, b) => Number(!!a.branch) - Number(!!b.branch)).map(r => r.id);
  const options = fixed?.length ? fixed.filter(id => open.includes(id)) : open;
  return { kind: 'research', options };
}
// ---------- Colony names ----------
const NAME_FRONT = ['Mumble', 'Thistle', 'Muddle', 'Puddle', 'Bramble', 'Gristle', 'Wobble', 'Fiddle', 'Grumble', 'Nettle', 'Soggy', 'Mossy', 'Crumb', 'Dither', 'Turnip', 'Goose', 'Badger', 'Wimble', 'Dimp', 'Frog', 'Hob', 'Muck', 'Pickle', 'Squelch'];
const NAME_BACK = ['wood', 'bottom', 'ford', 'hollow', 'by', 'ton', 'wick', 'stead', 'combe', 'mere', 'end', 'holt', 'thorpe', 'dale', 'well', 'brook', 'ham', 'field'];
const NAME_TAIL = ['-on-the-Bog', '-under-Hill', ' Parva', ' Magna', '-in-the-Mud', ' Market', '-le-Puddle', ' St. Pomfrey'];
export const NAME_MAX = 28;
/** a colony name from a number: a front and a back, now and then a tail */
export function nameFrom(n: number) {
  let h = (n ^ 0x9e3779b9) >>> 0; const next = () => { h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0; h = Math.imul(h ^ (h >>> 13), 3266489917) >>> 0; return (h ^= h >>> 16) >>> 0; };
  const front = NAME_FRONT[next() % NAME_FRONT.length], back = NAME_BACK[next() % NAME_BACK.length];
  return front + back + (next() % 4 === 0 ? NAME_TAIL[next() % NAME_TAIL.length] : '');
}
/** the colony's name: the player's, or one made from the seed */
export const colonyName = (w: World) => w.name || nameFrom(w.seed);

/** start (or go back to) a project, keeping the hours put into the one being left */
function startStudy(w: World, id: string) {
  const r = w.research, partial = (r.partial ??= {});
  if (r.current && r.current !== id && r.progress > 0) partial[r.current] = r.progress;
  r.current = id; r.progress = partial[id] ?? 0; delete partial[id];
}
/** goods the current project still needs at the desks, by cost key */
export function researchStillNeeds(w: World): Partial<Record<InputKey, number>> {
  const cur = w.research?.current ? RESEARCH_BY_ID[w.research.current] : undefined;
  const out: Partial<Record<InputKey, number>> = {};
  if (!cur) return out;
  for (const [k, n] of Object.entries(cur.cost) as [InputKey, number][]) {
    const have = desks(w).reduce((m, b) => m + inInbox(b, k), 0);
    if (n - have > 0.001) out[k] = n - have;
  }
  return out;
}
/** deliveries a desk wants for the current project */
function researchSupply(w: World, b: Building): SupplyTask[] {
  const out: SupplyTask[] = [];
  for (const [key, n] of Object.entries(researchStillNeeds(w)) as [InputKey, number][]) {
    const members = membersOf(key);
    const r = isGroup(key) ? [...members].sort((p, q) => w.res[q] - w.res[p])[0] : key;
    const coming = alive(w).reduce((m, c) => m + (c.task?.kind === 'supply' && c.task.to === b.uid && members.includes(c.task.res) ? c.task.amount : 0), 0);
    const avail = r === 'wood' ? Math.max(0, w.res.wood - woodReserve(w)) : w.res[r];
    const want = n - coming;
    if (want > 0.001 && avail >= Math.min(1, want)) out.push({ kind: 'supply', to: b.uid, res: r, amount: Math.min(CARRY, want, avail) });
  }
  return out;
}
function researchHourly(w: World, b: Building, c: Colonist, dt: number) {
  const r = w.research; const cur = r?.current ? RESEARCH_BY_ID[r.current] : undefined;
  if (!r || !cur || Object.keys(researchStillNeeds(w)).length) return;
  r.progress += workSpeed(w, c, 'studying') * dt * rule(START.seasons.indoor, seasonOf(w).season, 1);
  practice(c, 'studying', dt);
  if (r.progress < cur.hours) return;
  // spend the goods from the desks and unlock the buildings
  for (const [k, n] of Object.entries(cur.cost) as [InputKey, number][]) {
    let need = n;
    for (const d of desks(w)) for (const x of membersOf(k)) { const t = Math.min(d.inbox[x] ?? 0, need); if (t > 0) { d.inbox[x] = (d.inbox[x] ?? 0) - t; need -= t; flow(w, `${x}:-research`, t); } }
  }
  r.done.push(cur.id); r.current = null; r.progress = 0;
  for (const id of cur.unlocks) if (!w.owned.includes(id)) w.owned.push(id);
  addLog(w, cur.unlocks.length ? `${first(c)} finished studying ${cur.name}. You can now build: ${cur.unlocks.map(id => BUILDING_BY_ID[id].name.toLowerCase()).join(' and ')}.` : `${first(c)} finished studying ${cur.name}. ${cur.effect ?? ''}`, 'good');
  if (basicsDone(w) === BRANCHES_AFTER && !cur.branch) addLog(w, 'The scholar has the basics down. Specializations are open: fishing, farming, brewing, building, foraging and healing.', 'good');
  if (researchOpen(w).length) w.decisions.push(researchDecision(w));
  else addLog(w, 'The scholar has read every book in the colony twice and is now reading the labels on jars.');
  void b;
}

/** the site a gatherer needs on the map, if any */
/** the sites a plain drink comes from: soil (ale), a grove (cider), a meadow (mead) */
export const DRINK_SITES: SiteId[] = ['soil', 'grove', 'meadow'];
const SITE_FOR: Partial<Record<NonNullable<BuildingDef['needs']>, SiteId>> = { apples: 'grove', flowers: 'meadow', soil: 'soil', clay: 'clay', oaks: 'oaks' };
/** this map has what the building gathers from (every map has trees, bushes and water) */
/** a building is available on this map: its site is here, and it isn't left out of the game (START.core.off) */
export function siteOk(w: World, d: BuildingDef) { const s = d.needs && SITE_FOR[d.needs]; return !START.core.off.buildings.includes(d.id) && (!s || w.sites.includes(s)); }
/** a building the colony owns, or could own, gathers this good on this map */
export function canSupply(w: World, r: ResourceId, owned = w.owned) {
  return BUILDINGS.some(d => owned.includes(d.id) && siteOk(w, d) && (d.recipes ?? []).some(rec => rec.output === r && !Object.keys(rec.inputs).length));
}
/** at least one recipe in the building can be fed from what the colony owns */
export function usableHere(w: World, id: string, owned = w.owned) {
  const recs = BUILDING_BY_ID[id].recipes;
  if (!recs) return true;
  const crafted = (r: ResourceId) => BUILDINGS.some(d => owned.includes(d.id) && (d.recipes ?? []).some(x => x.output === r && Object.keys(x.inputs).length));
  return recs.some(rec => Object.keys(rec.inputs).every(k => membersOf(k as InputKey).some(r => canSupply(w, r, owned) || crafted(r))));
}
/**
 * Can this recipe be fed? "ready": every input is made by something the colony owns. "draft": an input needs a building
 * not owned yet (named in `via`, preferring one that gathers it). "never": nothing on this map could ever make an input.
 */
export function recipeReach(w: World, r: Recipe): { state: 'ready' | 'draft' | 'never'; input?: InputKey; via?: string } {
  const makers = (m: ResourceId) => BUILDINGS.filter(d => siteOk(w, d) && (d.recipes ?? []).some(x => x.output === m));
  for (const k of Object.keys(r.inputs) as InputKey[]) {
    const ms = membersOf(k);
    if (ms.some(m => makers(m).some(d => w.owned.includes(d.id)))) continue;
    const options = ms.flatMap(makers).filter(d => d.draftable);
    if (!options.length) return { state: 'never', input: k };
    const via = options.find(d => (d.recipes ?? []).some(x => ms.includes(x.output) && !Object.keys(x.inputs).length)) ?? options[0];
    return { state: 'draft', input: k, via: via.id };
  }
  return { state: 'ready' };
}
/** some recipe here could be fed on this map once the right blueprints are drafted */
export const usableEver = (w: World, id: string) => usableHere(w, id, BUILDINGS.map(d => d.id));
/** wood for the next blueprint reroll: 10, then 20, then 30… across the whole run */
export const REROLL_STEP = 10;
export const rerollCost = (w: World) => REROLL_STEP * ((w.rerolls ?? 0) + 1);
function blueprintDecision(w: World, avoid: string[] = []): Decision {
  // gatherers for a site this map doesn't have are never offered
  // nor a workshop nothing on this map could ever feed (a kiln without a clay bank)
  const all = BUILDINGS.filter(b => b.draftable && !w.owned.includes(b.id) && siteOk(w, b) && usableEver(w, b.id)).map(b => b.id);
  // a reroll shows three new blueprints when the pool has them, topping up with old ones only if it runs short
  const fresh = all.filter(id => !avoid.includes(id));
  const pool = fresh.length >= 3 ? fresh : all;
  const options = [...shuffle(w, fresh), ...shuffle(w, all.filter(id => avoid.includes(id)))].slice(0, 3);
  const usable = (id: string) => usableHere(w, id);
  const helpers = charterHelpers(w.charter).filter(id => pool.includes(id) && usable(id));
  // a charter's route usually takes two of its helpers (a dock and a smokehouse), so the guarantee holds until two are owned
  const ownedHelpers = charterHelpers(w.charter).filter(id => w.owned.includes(id) && usable(id)).length;
  const ownsHelper = ownedHelpers >= Math.min(2, charterHelpers(w.charter).length);
  let slot = options.length - 1;
  if (helpers.length && !ownsHelper && !options.some(o => helpers.includes(o))) { options[slot] = pick(w, helpers); slot--; }
  // the missing link: when the charter's cheapest route waits on one blueprint (a mill for the dough), the draft offers it
  const links = draftLinks(w).filter(id => pool.includes(id));
  if (links.length && slot >= 0 && !options.some(o => links.includes(o))) options[slot] = pick(w, links);
  return { kind: 'blueprint', options };
}

// ---------- Commands (the only way the UI changes the world) ----------
export type Command =
  | { type: 'assign'; colonist: number; building: number | null }
  | { type: 'trade'; colonist: number; trade: JobKind | null }
  | { type: 'prio'; colonist: number; work: WorkKind; level: number }
  | { type: 'prios'; colonist: number; prios: Partial<Record<WorkKind, number>> }
  | { type: 'settle'; colonist: number }
  | { type: 'workPriority'; building: number; prio: 0 | 1 | 2 }
  | { type: 'pause'; building: number; paused: boolean }
  | { type: 'place'; def: string; x: number; y: number; rot?: number }
  | { type: 'cancel'; building: number }
  | { type: 'path'; x: number; y: number; on: boolean }
  | { type: 'sendOnErrand'; errand: number; colonist: number | null }
  | { type: 'foodRule'; food: ResourceId; allowed: boolean }
  | { type: 'resolve'; option: number }
  | { type: 'study'; id: string }
  | { type: 'name'; name: string }
  | { type: 'autoAssign' }
  | { type: 'foreman'; on: boolean }
  /** give up the open charter for another of its tier, at a cost in the Crown's patience */
  | { type: 'abandonCharter' }
  | { type: 'handBack'; colonist?: number; building?: number }
  | { type: 'setAutoAssignNew'; value: boolean }
  | { type: 'storageFilter'; building: number; allow: ResourceId[] | null }
  | { type: 'storagePriority'; building: number; high?: boolean; prio?: 0 | 1 | 2 }
  | { type: 'productionLimit'; building: number; output: ResourceId; limit: number | null }
  | { type: 'recipePriority'; building: number; recipe: number; delta: -1 | 1 }
  | { type: 'toggleRecipe'; building: number; recipe: number; on: boolean }
  | { type: 'toggleOption'; building: number; key: InputKey; good: ResourceId; on: boolean }
  | { type: 'releaseStash'; building: number }
  | { type: 'buy'; res: ResourceId; n: number }
  | { type: 'sell'; res: ResourceId; n: number }
  | { type: 'buyBlueprint'; id: string }
  | { type: 'visitCaravan' }
  | { type: 'reroll' }
  | { type: 'callFeast' };

/** what a site still needs, by cost key; a category key counts every good of that kind already delivered */
export function remainingCost(b: Building): Partial<Record<InputKey, number>> {
  const out: Partial<Record<InputKey, number>> = {};
  for (const [k, n] of Object.entries(costOf(b)) as [InputKey, number][]) {
    const left = (n ?? 0) - membersOf(k).reduce((m, r) => m + (b.delivered[r] ?? 0), 0);
    if (left > 0.001) out[k] = left;
  }
  return out;
}
export function siteWork(b: Building) { const st = bdef(b).stages; return st ? st[b.stage ?? 0].work : bdef(b).walkable ? 3 : buildWork(bdef(b)); }
/** what this site needs delivered: its cost, or the current stage's for a building built in stages */
export function costOf(b: Building): Partial<Record<InputKey, number>> {
  const st = bdef(b).stages;
  const cost = st ? st[Math.min(st.length - 1, b.stage ?? 0)].cost : bdef(b).cost;
  // a finale's meals and drinks follow the colony: one each for every colonist, never fewer than the finale asks for
  if (b.headcount == null || (cost.feastMeal == null && cost.feastDrink == null)) return cost;
  const n = Math.max(FINALE_COLONISTS, b.headcount);
  return { ...cost, ...(cost.feastMeal != null ? { feastMeal: n } : {}), ...(cost.feastDrink != null ? { feastDrink: n } : {}) };
}
/** how many colonists a finale is feeding: everyone, and at least the number it asks for */
export const finaleHeadcount = (w: World) => Math.max(FINALE_COLONISTS, alive(w).length);
export const sites = (w: World) => w.buildings.filter(b => !b.built);

/**
 * Commands that took effect, counted for the persona harness (tools/personas.ts): how many actions a player or bot
 * takes. A trade command that leaves the settler's trade as it was isn't counted. Nothing in the game reads this.
 */
/**
 * The foreman: staffing and production for the charter, done by the game (docs/foreman.md). With `w.foreman` on, every 3
 * hours, and at the next hour after a building opens, a charter is picked or someone joins, it puts settlers where the
 * charter's chain needs them, sets workshop priorities, and sets what each workshop makes. Settlers and buildings the player set by hand are left alone. The plan
 * itself lives with the bot (autoplayer.ts registers `plan`); the sim only knows when to call it. Its commands aren't
 * the player's: they aren't counted, tapped or logged, and replaying a log runs the foreman again.
 */
export const FOREMAN = { plan: null as null | ((w: World) => void), running: false, every: 3 };
function runForeman(w: World) {
  if (!FOREMAN.plan) throw new Error('The foreman is on but its plan isn\u2019t loaded: import src/sim/autoplayer.');
  FOREMAN.running = true;
  try { FOREMAN.plan(w); } finally { FOREMAN.running = false; }
  w.foremanDue = false;
}
const handSet = (c: Colonist) => { if (!FOREMAN.running) c.handSet = true; };
/** commands that change what a workshop makes */
const RECIPE_COMMANDS = new Set<Command['type']>(['productionLimit', 'recipePriority', 'toggleRecipe', 'toggleOption']);
/** the foreman never changes what the player set by hand, whichever part of its plan asks */
function handGuard(w: World, cmd: Command): string | null {
  const b = 'building' in cmd && typeof cmd.building === 'number' ? buildingByUid(w, cmd.building) : undefined;
  const c = 'colonist' in cmd && typeof cmd.colonist === 'number' ? colonistById(w, cmd.colonist) : undefined;
  if (b && RECIPE_COMMANDS.has(cmd.type) && b.handRecipes) return 'Set by hand.';
  if (b && cmd.type === 'workPriority' && b.handPrio) return 'Set by hand.';
  if (c && ['assign', 'trade', 'prio', 'prios'].includes(cmd.type) && c.handSet) return 'Set by hand.';
  return null;
}

export const COMMANDS = { n: 0, byType: {} as Record<string, number>, /** sees every command sent, with the hour before it and whether it was accepted */ tap: null as null | ((c: Command, hour: number, ok: boolean) => void) };
export function apply(w: World, cmd: Command): string | null {
  const before = cmd.type === 'trade' ? (() => { const c = colonistById(w, cmd.colonist); return c ? `${tradeOf(w, c)}|${isFocused(w, c)}` : ''; })() : '';
  const hour = w.hour;
  if (FOREMAN.running) return handGuard(w, cmd) ?? applyCommand(w, cmd);
  const r = applyCommand(w, cmd);
  if (r === null && RECIPE_COMMANDS.has(cmd.type) && 'building' in cmd) { const b = typeof cmd.building === 'number' ? buildingByUid(w, cmd.building) : undefined; if (b) b.handRecipes = true; }
  COMMANDS.tap?.(cmd, hour, r === null);
  if (r === null && !(cmd.type === 'trade' && (() => { const c = colonistById(w, cmd.colonist); return c ? `${tradeOf(w, c)}|${isFocused(w, c)}` : ''; })() === before)) {
    COMMANDS.n++; COMMANDS.byType[cmd.type] = (COMMANDS.byType[cmd.type] ?? 0) + 1;
  }
  return r;
}
function applyCommand(w: World, cmd: Command): string | null {
  switch (cmd.type) {
    case 'assign': {
      const c = colonistById(w, cmd.colonist); if (!c || c.left) return 'No such settler.';
      handSet(c);
      if (cmd.building == null) { c.job = null; c.trade = null; c.prios = focusedPrios(null); return null; }
      const b = buildingByUid(w, cmd.building); if (!b) return 'No such building.';
      if (!b.built) return `${bdef(b).name} isn’t built yet.`;
      const others = workersAt(w, b.uid).filter(o => o.id !== c.id);
      if (others.length >= bdef(b).slots) return `${bdef(b).name} is full.`;
      // assigning to a building takes up its trade, starting there
      dropTask(w, c);
      c.job = b.uid; c.trade = bdef(b).job ?? null; c.prios = focusedPrios(c.trade); return null;
    }
    // one trade and building, nothing else: the old way of working, which the bot still uses
    case 'trade': {
      const c = colonistById(w, cmd.colonist); if (!c || c.left) return 'No such settler.';
      if (cmd.trade != null && !TRADE_DEFS[cmd.trade]?.length) return 'No such trade.';
      handSet(c);
      if (isFocused(w, c) && tradeOf(w, c) === cmd.trade) return null;
      dropTask(w, c); c.trade = cmd.trade; c.prios = focusedPrios(cmd.trade); c.job = null; pickWork(w, c); w.version++;
      return null;
    }
    case 'prio': {
      const c = colonistById(w, cmd.colonist); if (!c || c.left) return 'No such settler.';
      if (!WORK_KINDS.includes(cmd.work)) return 'No such work.';
      handSet(c);
      const level = Math.max(0, Math.min(4, Math.round(cmd.level)));
      prioOf(w, c, cmd.work);
      c.prios![cmd.work] = level; c.trade = tradeOf(w, c); pickWork(w, c); w.version++;
      return null;
    }
    case 'prios': {
      const c = colonistById(w, cmd.colonist); if (!c || c.left) return 'No such settler.';
      handSet(c);
      c.prios = {}; for (const k of WORK_KINDS) c.prios[k] = Math.max(0, Math.min(4, Math.round(cmd.prios[k] ?? 0)));
      c.trade = tradeOf(w, c); pickWork(w, c); w.version++;
      return null;
    }
    case 'settle': {
      const c = colonistById(w, cmd.colonist); if (c) { delete c.settling; w.version++; w.foremanDue = true; }
      return null;
    }
    case 'pause': {
      const b = buildingByUid(w, cmd.building); if (!b) return 'No such building.';
      if (cmd.paused) b.paused = true; else delete b.paused;
      for (const c of alive(w)) pickWork(w, c);
      w.version++;
      return null;
    }
    case 'workPriority': {
      const b = buildingByUid(w, cmd.building);
      if (!b || !bdef(b).slots) return 'Only a building with workers has a work priority.';
      if (!FOREMAN.running) b.handPrio = true;
      b.prio = cmd.prio; w.version++;
      for (const c of alive(w)) pickWork(w, c);
      return null;
    }
    case 'place': {
      const def = BUILDING_BY_ID[cmd.def];
      if (!def || !w.owned.includes(def.id)) return 'You don’t have that blueprint.';
      const rot = (((cmd.rot ?? 0) % 4) + 4) % 4;
      const chk = canPlace(w, cmd.def, cmd.x, cmd.y, rot);
      if (!chk.ok) return chk.reason;
      newBuilding(w, def.id, cmd.x, cmd.y, false, rot);
      for (const c of alive(w)) c.goalKey = ''; // paths may be blocked now
      addLog(w, `Blueprint laid out for a ${def.name.toLowerCase()}.`, 'neutral');
      return null;
    }
    case 'storageFilter': {
      const b = buildingByUid(w, cmd.building);
      if (!b || !bdef(b).storage) return 'Only storage can be filtered.';
      b.allow = cmd.allow && cmd.allow.length < RESOURCES.length ? [...cmd.allow] : null; w.version++;
      for (const c of alive(w)) if (c.task && 'via' in c.task && c.task.via === b.uid && !c.carrying) c.task.via = undefined;
      return null;
    }
    case 'storagePriority': {
      const b = buildingByUid(w, cmd.building);
      if (!b || !bdef(b).storage) return 'Only storage has a priority.';
      b.prio = cmd.prio ?? (cmd.high ? 2 : 1); b.high = b.prio === 2; w.version++;
      return null;
    }
    case 'reroll': {
      const d = w.decisions[0];
      if (d?.kind !== 'blueprint') return 'Only a blueprint can be rerolled.';
      const cost = rerollCost(w);
      if (!spend(w, cost, 'reroll')) return `A reroll costs ${cost} gold.`;
      w.rerolls = (w.rerolls ?? 0) + 1;
      w.decisions[0] = blueprintDecision(w, d.options);
      addLog(w, `New blueprints sent for, at a cost of ${cost} gold.`);
      return null;
    }
    case 'buy': return buy(w, cmd.res, cmd.n);
    case 'sell': return sell(w, cmd.res, cmd.n);
    case 'buyBlueprint': return buyBlueprint(w, cmd.id);
    case 'visitCaravan': {
      if (!w.caravan) return 'There is no caravan here.';
      if (w.errands.some(e => e.def === 'caravan') || w.decisions.some(d => d.kind === 'trade')) return 'Someone is already on the way.';
      caravanErrand(w);
      return null;
    }
    case 'productionLimit': {
      const b=buildingByUid(w,cmd.building);
      if(!b || !recipesOf(b).some(r=>r.output===cmd.output))return 'No such workshop output.';
      if(cmd.limit!=null&&(!Number.isInteger(cmd.limit)||cmd.limit<0))return 'Use a nonnegative whole-number stock target.';
      b.productionLimits??={};if(cmd.limit==null)delete b.productionLimits[cmd.output];else b.productionLimits[cmd.output]=cmd.limit;
      w.version++;return null;
    }
    case 'recipePriority': {
      const b=buildingByUid(w,cmd.building);if(!b||!recipesOf(b)[cmd.recipe])return 'No such recipe.';
      if(cmd.delta!==-1&&cmd.delta!==1)return 'Invalid priority move.';
      const order=orderedRecipes(b).map(x=>x.i),pos=order.indexOf(cmd.recipe),next=pos+cmd.delta;
      if(next>=0&&next<order.length)[order[pos],order[next]]=[order[next],order[pos]];
      b.recipeOrder=order;w.version++;return null;
    }
    case 'toggleRecipe': {
      const b = buildingByUid(w, cmd.building);
      if (!b || !recipesOf(b)[cmd.recipe]) return 'No such recipe.';
      const off = (b.off ?? []).filter(i => i !== cmd.recipe);
      if (!cmd.on) off.push(cmd.recipe);
      b.off = off.sort((x, y) => x - y); w.version++;
      // anyone fetching ingredients for a recipe that's now off will notice when they arrive
      return null;
    }
    case 'releaseStash': {
      // the larder goes back to storage (in a famine, say); the marquee stays up and can be stocked again
      const b = buildingByUid(w, cmd.building);
      if (!b || b.def !== 'pavilion' || (!b.built && (b.stage ?? 0) < 1)) return 'Nothing is stashed there.';
      for (const [r, n] of Object.entries(b.delivered)) w.res[r as ResourceId] += n ?? 0;
      for (const c of alive(w)) if (c.task && 'site' in c.task && c.task.site === b.uid) dropTask(w, c);
      b.delivered = {}; b.built = false; b.stage = 1; b.progress = 0; w.version++;
      reconcileStock(w);
      addLog(w, 'The pavilion\u2019s larder is opened and everything goes back to storage. The bunting stays up.');
      return null;
    }
    case 'toggleOption': {
      const b = buildingByUid(w, cmd.building);
      if (!b || !isGroup(cmd.key) || !membersOf(cmd.key).includes(cmd.good) || !recipesOf(b).some(r => cmd.key in r.inputs)) return 'No such ingredient option.';
      const id = `${cmd.key}:${cmd.good}`, skip = (b.skip ?? []).filter(x => x !== id);
      if (!cmd.on) skip.push(id);
      if (skip.length) b.skip = skip.sort(); else delete b.skip;
      w.version++;
      // goods already in the inbox for a switched-off option are hauled back to storage
      return null;
    }
    case 'cancel': {
      const b = buildingByUid(w, cmd.building);
      if (!b || b.built) return 'Only unfinished buildings can be cancelled.';
      for (const [r, n] of Object.entries(b.delivered)) w.res[r as ResourceId] += n ?? 0;
      for (const c of alive(w)) if (c.task && (('site' in c.task && c.task.site === b.uid) || ('to' in c.task && c.task.to === b.uid))) dropTask(w, c);
      w.buildings = w.buildings.filter(x => x !== b); w.version++;
      for (const c of alive(w)) c.goalKey = '';
      addLog(w, `Plans for the ${bdef(b).name.toLowerCase()} are scrapped. Materials go back to storage.`);
      return null;
    }
    case 'path': {
      const { x, y } = cmd;
      if (x < BUILD_MIN || y < BUILD_MIN || x > BUILD_MAX || y > BUILD_MAX) return 'Too close to the forest.';
      const i = y * MAP_SIZE + x;
      if (!cmd.on) { if (w.paths[i] === 1) w.paths[i] = 0; return null; }
      if (w.terrain[i] === T_WATER) return 'Paths can\u2019t go on water.';
      if (blockedGrid(w)[i] === 1) return 'A building is in the way.';
      if (w.paths[i] === 0) w.paths[i] = 1;
      w.version++;
      return null;
    }
    case 'sendOnErrand': {
      const e = w.errands.find(x => x.id === cmd.errand); if (!e) return 'That job is already over.';
      const prev = colonistById(w, e.assignee); if (prev) prev.errand = null;
      if (cmd.colonist == null) { e.assignee = null; return null; }
      const c = colonistById(w, cmd.colonist); if (!c || c.left) return 'No such settler.';
      if (bedridden(c)) return `${first(c)} is too sick.`;
      const other = w.errands.find(x => x.assignee === c.id); if (other) other.assignee = null;
      dropTask(w, c);
      e.assignee = c.id; c.errand = e.id; c.goalKey = '';
      return null;
    }
    case 'foodRule': {
      w.forbidden = w.forbidden.filter(f => f !== cmd.food);
      if (!cmd.allowed) w.forbidden.push(cmd.food);
      return null;
    }
    case 'callFeast': {
      if (charterDef(w.charter)?.metric.kind !== 'longTable') return 'Only the Long Table charter has a founders\u2019 feast.';
      const f = (w.feast ??= { called: false, readyAt: 0, done: false });
      if (f.called) return 'The feast is already called for tonight.';
      if (w.hour < f.readyAt) return `Everyone is still full from the last one. Try again in ${Math.ceil(f.readyAt - w.hour)} hours.`;
      if (!pavilionOf(w)?.built) return 'Stock the feast pavilion\u2019s larder first.';
      f.called = true;
      addLog(w, hourOfDay(w) < 18 ? 'The founders\u2019 feast is called for tonight at dusk. Someone irons a tablecloth.' : 'The founders\u2019 feast is called for tomorrow at dusk. Someone irons a tablecloth.', 'good');
      return null;
    }
    // reset work: everyone back on the default grid, and back in the foreman's hands
    case 'autoAssign': autoAssign(w); for (const c of alive(w)) delete c.handSet; w.foremanDue = true; return null;
    case 'abandonCharter': {
      const why = canAbandon(w); if (why) return why;
      const c = charterDef(w.charter)!;
      (w.abandoned ??= []).push(c.id);
      spendPatience(w, START.patience.abandon, 'abandon');
      logCharter(w, c.id, 'abandoned');
      w.charter = null; w.tally = freshTally(); w.moodLog = []; w.charterHolds = [];
      if (w.feast) w.feast = undefined;
      addLog(w, `The colony gives up on ${c.name}. The Crown sends a sigh by return of post, and another list.`, 'bad');
      w.decisions.unshift(charterDecision(w, c.tier, true));
      w.version++; w.foremanDue = true;
      return null;
    }
    case 'foreman': w.foreman = cmd.on; if (cmd.on) w.foremanDue = true; w.version++; return null;
    case 'handBack': {
      if (cmd.colonist != null) { const c = colonistById(w, cmd.colonist); if (!c || c.left) return 'No such settler.'; delete c.handSet; }
      if (cmd.building != null) { const b = buildingByUid(w, cmd.building); if (!b) return 'No such building.'; delete b.handPrio; delete b.handRecipes; }
      w.foremanDue = true; w.version++; return null;
    }
    case 'setAutoAssignNew': w.autoAssignNew = cmd.value; return null;
    case 'resolve': return resolveDecision(w, cmd.option);
    case 'name': {
      const name = cmd.name.replace(/\s+/g, ' ').trim().slice(0, NAME_MAX);
      w.name = name || colonyName(w); w.named = true;
      return null;
    }
    case 'study': {
      // switch the scholar to another open project now; hours already spent on any project are kept
      if (!w.research) return 'There is no research yet.';
      if (w.research.current === cmd.id) return null;
      if (!researchOpen(w).some(r => r.id === cmd.id)) return 'That can\u2019t be studied yet.';
      startStudy(w, cmd.id);
      // choosing from the tree answers a waiting "what next?" offer
      w.decisions = w.decisions.filter(d => d.kind !== 'research');
      addLog(w, `The scholar turns to ${RESEARCH_BY_ID[cmd.id].name.toLowerCase()}.`);
      return null;
    }
  }
}

function resolveDecision(w: World, option: number): string | null {
  const d = w.decisions[0];
  if (!d) return 'Nothing to decide.';
  if (d.kind === 'recruit' && (d.options[option]?.fee ?? 0) > w.gold) return `${first(d.options[option])} wants ${d.options[option].fee} gold to join.`;
  w.decisions.shift();
  switch (d.kind) {
    // Rewards and standing already changed at completion; Continue only acknowledges the news.
    case 'charter-complete': break;
    case 'charter': {
      const id = d.options[option] ?? d.options[0];
      w.charter = id; w.charterHours = 0; w.tally = freshTally(); w.foremanDue = true; w.patienceThirds = 0;
      w.moodLog = []; w.charterHolds = [];
      const next = w.decisions[0];
      if (next?.kind === 'blueprint') w.decisions[0] = blueprintDecision(w);
      const def = charterDef(id)!;
      addLog(w, `New charter from the Crown: ${def.name}.`);
      // a monument charter hands over its blueprint
      for (const m of def.metric.kind === 'all' ? def.metric.parts : [def.metric]) if ((m.kind === 'monument' || m.kind === 'longTable') && !w.owned.includes(m.kind === 'monument' ? m.def : 'pavilion')) { const id = m.kind === 'monument' ? m.def : 'pavilion'; w.owned.push(id); addLog(w, `The Crown sends plans for ${m.kind === 'monument' ? BUILDING_BY_ID[id].name : 'a feast pavilion'}. Find it a good spot.`, 'good'); }
      // a charter swapped in for an abandoned one keeps the thirds already paid and brings no drafts of its own
      if (d.swap) break;
      // drafts that wait for the first charter start now, with an offer that knows what the charter needs
      w.draftMarks = 0;
      // outside the day timer, every charter brings drafts to start its route (START.drafts.onPick)
      const first = w.draftsFrom == null;
      if (first) w.draftsFrom = day(w);
      if (first || START.drafts.mode !== 'days') for (let k = 0; k < (START.drafts.mode === 'days' ? 1 : START.drafts.onPick); k++) offerDraft(w);
      break;
    }
    case 'research': {
      const id = d.options[option] ?? d.options[0];
      if (!id || !w.research) break;
      startStudy(w, id);
      const def = RESEARCH_BY_ID[id];
      addLog(w, `The scholar opens a book on ${def.name.toLowerCase()}. ${desks(w).some(b => workersAt(w, b.uid).length) ? '' : 'Someone needs to sit at the research desk.'}`.trim());
      break;
    }
    case 'blueprint': {
      const id = d.options[option];
      if (id) { w.owned.push(id); addLog(w, `Blueprint acquired: ${BUILDING_BY_ID[id].name}.`, 'good'); }
      break;
    }
    case 'recruit': {
      const c = d.options[option];
      if (c) {
        if (c.fee) { spend(w, c.fee, 'settler'); addLog(w, `${first(c)} counts the ${c.fee} gold twice and unpacks a very good set of tools.`, 'good'); delete c.fee; }
        welcome(w, c, true);
      } else addLog(w, 'The recruits are sent on their way. One of them waves sadly.');
      break;
    }
    case 'perk': {
      const id = d.options[option] ?? d.options[0];
      w.perks.push(id);
      addLog(w, `A new cornerstone: ${PERKS.find(p => p.id === id)!.name}.`, 'good');
      if (id === 'crownsFavour') { earn(w, 60, 'favour'); addLog(w, 'The Crown sends 60 gold and a portrait of itself.', 'good'); }
      break;
    }
    case 'trade': {
      const t = w.caravan;
      if (t) addLog(w, `Trading done. The colony has ${Math.floor(w.gold)} gold.`);
      break;
    }
    case 'event': {
      const ev = EVENTS.find(e => e.id === d.eventId)!;
      applyEventEffect(w, ev.options[option]?.effect ?? ev.options[0].effect);
      break;
    }
    case 'errand': {
      // option is the colonist to send; anything else leaves it for later
      if (colonistById(w, option)) apply(w, { type: 'sendOnErrand', errand: d.errandId, colonist: option });
      break;
    }
  }
  return null;
}

// ---------- Errands (event jobs) ----------
function spawnErrand(w: World, def: JobEventDef): boolean {
  let x = CENTER + 0.5, y = CENTER + 2.5, text = def.text, pair: [number, number] | undefined;
  if (def.at === 'storage') { const st = nearestStorage(w, CENTER, CENTER); if (st) { const s2 = spotOf(st); x = s2.x; y = s2.y; } }
  if (def.at === 'clinic') { const cl = built(w).find(b => b.def === 'clinic'); const s2 = cl ? spotOf(cl) : { x: CENTER + 2.5, y: CENTER + 0.5 }; x = s2.x; y = s2.y; }
  if (def.at === 'edge') { const a = nextRand(w) * Math.PI * 2; x = CENTER + Math.cos(a) * 12; y = CENTER + Math.sin(a) * 12; x = Math.max(BUILD_MIN, Math.min(BUILD_MAX, x)); y = Math.max(BUILD_MIN, Math.min(BUILD_MAX, y)); }
  if (def.at === 'pair') {
    const people = alive(w);
    let found: [Colonist, Colonist] | null = null;
    for (const a of people) for (const b of people) if (a.id < b.id && opinion(w, a.id, b.id) < -25 && opinion(w, b.id, a.id) < -25) found = [a, b];
    if (!found) return false;
    pair = [found[0].id, found[1].id];
    text = text.replace('{a}', first(found[0])).replace('{b}', first(found[1]));
  }
  const e: Errand = { id: w.nextErrandId++, def: def.id, title: def.title, text, hours: def.hours, done: 0, deadline: w.hour + def.deadline, skill: def.skill, x, y, assignee: null, pair };
  w.errands.push(e);
  if (START.errands === 'ask') { w.decisions.push({ kind: 'errand', errandId: e.id }); return true; }
  // the best person for it goes at once: the most skilled if it takes a skill, else someone without a trade to leave
  const pool = alive(w).filter(c => !bedridden(c) && !c.illness && c.errand == null && !c.settling);
  const best = pool.sort((a, b) => (e.skill ? b.skills[e.skill] - a.skills[e.skill] : 0) + (Number(tradeOf(w, a) != null) - Number(tradeOf(w, b) != null)) * 2)[0];
  if (best) { dropTask(w, best); e.assignee = best.id; best.errand = e.id; best.goalKey = ''; addLog(w, `${first(best)} goes to see to it: ${e.title}.`); }
  return true;
}

/** an event wrecks a building: it goes back to being a site, half its materials still there and part of the work done */
function wreck(w: World, b: Building) {
  for (const c of alive(w)) if (c.job === b.uid) c.job = null;
  b.built = false; b.progress = siteWork(b) * 0.4; b.delivered = {};
  for (const [k, n] of Object.entries(costOf(b)) as [InputKey, number][]) b.delivered[membersOf(k)[0]] = Math.floor((n ?? 0) / 2);
  b.outbox = {}; b.inbox = {}; w.version++;
}
/** a workshop or gatherer's hut an event can wreck (never homes, storage, the hearth or the Hall), preferring these kinds */
function wreckable(w: World, prefer: string[] = []) {
  const ok = built(w).filter(b => bdef(b).slots && !bdef(b).storage && !bdef(b).beds && !['hearth', 'hall', 'desk', 'clinic'].includes(b.def));
  const first = ok.filter(b => prefer.includes(b.def));
  return first.length ? pick(w, first) : ok.length ? pick(w, ok) : undefined;
}
const GATHERERS = ['forager', 'field', 'orchard', 'herbgarden', 'cellar', 'apiary'];
const COOKS = ['kitchen', 'smokehouse', 'bakery', 'cookhouse', 'pieoven', 'supperhouse'];

function finishErrand(w: World, e: Errand, success: boolean) {
  w.errands = w.errands.filter(x => x !== e);
  const c = colonistById(w, e.assignee); if (c) { c.errand = null; c.goalKey = ''; }
  const who = c ? first(c) : 'Somebody';
  if (success) w.stats.errands++;
  switch (e.def) {
    case 'flood': {
      if (success) { addLog(w, `${who} dug a ditch in the nick of time. The water goes round, grumbling.`, 'good'); break; }
      const b = wreckable(w, ['dock', 'smokehouse', 'sawmill']);
      for (const r of RAW_FOODS) w.res[r] = Math.ceil(w.res[r] * 0.8 - 1e-9);
      reconcileStock(w);
      addLog(w, `The river comes through${b ? ` and wrecks the ${bdef(b).name.toLowerCase()}` : ''}. A fifth of the raw food floats away.`, 'bad');
      if (b) wreck(w, b);
      break;
    }
    case 'wildfire': {
      if (success) { w.res.wood += 15; reconcileStock(w); addLog(w, `${who}'s firebreak holds. The felled trees make 15 wood.`, 'good'); break; }
      const b = wreckable(w, ['woodcutter', 'forager', 'cellar', 'orchard']);
      w.res.wood = Math.max(0, w.res.wood - 30); reconcileStock(w);
      addLog(w, `The fire reaches the huts${b ? `: the ${bdef(b).name.toLowerCase()} burns` : ''}, and 30 wood with it.`, 'bad');
      if (b) wreck(w, b);
      break;
    }
    case 'storeFire': {
      const st = storages(w).sort((a, b) => Object.values(b.stock).reduce((n, x) => n + (x ?? 0), 0) - Object.values(a.stock).reduce((n, x) => n + (x ?? 0), 0))[0];
      const share = success ? 0.05 : 0.33;
      if (st) for (const [r, n] of Object.entries(st.stock) as [ResourceId, number][]) { const lost = Math.floor((n ?? 0) * share); st.stock[r] = (n ?? 0) - lost; w.res[r] -= lost; flow(w, `${r}:-fire`, lost); }
      addLog(w, success ? `${who} got a bucket line going. Only a little was lost.` : `Nobody got there in time. A third of what was in the ${st ? bdef(st).name.toLowerCase() : 'stores'} is ash.`, success ? 'good' : 'bad');
      break;
    }
    case 'wolves': {
      if (success) { addLog(w, `${who} banged a pot until the wolves left in disgust.`, 'good'); break; }
      const victim = pick(w, alive(w).filter(c => !c.illness && GATHERERS.includes(buildingByUid(w, c.job)?.def ?? '')).concat(alive(w).filter(c => !c.illness)).slice(0, 6));
      if (victim) fallIll(w, victim, 'bitten');
      takeFood(w, 15); reconcileStock(w);
      addLog(w, `The wolves came in the night${victim ? `. ${first(victim)} was bitten` : ''}, and 15 food is gone.`, 'bad');
      break;
    }
    case 'drought':
      if (success) addLog(w, `${who} hauled water all day. The plants hang on.`, 'good');
      else { addEffect(w, 'drought', 'A dry spell', ['forager', 'field', 'orchard', 'herbgarden'], 0.6, 4); addLog(w, 'The dry spell bites: foragers, fields, orchards and herb gardens bring in 40% less for 4 days.', 'bad'); }
      break;
    case 'frozenWell':
      if (success) addLog(w, `${who} chipped the well free. The water tastes of iron and victory.`, 'good');
      else { everyone(w, 'well', 'Melting snow for tea', -4, 48); addEffect(w, 'well', 'The well is frozen', COOKS, 0.75, 2); addLog(w, 'Everyone melts snow in pots for two days. The kitchens are slow and the tea is worse.', 'bad'); }
      break;
    case 'caravan':
      if (success && w.caravan) { w.caravan.visited = true; w.decisions.unshift({ kind: 'trade' }); addLog(w, `${who} reaches the caravan. The trader rubs her hands together.`); }
      else if (!success) addLog(w, 'Nobody got to the caravan in time.', 'bad');
      break;
    case 'badger':
      if (success) addLog(w, `${who} chased the badger off with a broom and a stern lecture.`, 'good');
      else { for (const r of [...RAW_FOODS, ...MEALS]) w.res[r] = Math.ceil(w.res[r] * 0.75 - 1e-9); reconcileStock(w); addLog(w, 'The badger ate a quarter of the food, then left a review.', 'bad'); }
      break;
    case 'cat':
      if (success) { everyone(w, 'cat', 'The cat is safe', 3, 24); addLog(w, `${who} rescued the cat. The cat is unimpressed.`, 'good'); }
      else { everyone(w, 'cat', 'That cat would not stop yowling', -3, 24); addLog(w, 'The cat came down on its own, eventually, loudly.', 'bad'); }
      break;
    case 'feud': {
      const [a, b] = (e.pair ?? []).map(id => colonistById(w, id));
      if (!a || !b) break;
      if (success) { changeOpinion(w, a, b, 25); changeOpinion(w, b, a, 25); addLog(w, `${who} got ${first(a)} and ${first(b)} to shake hands. Briefly.`, 'good'); }
      else { for (const x of [a, b]) addMemory(w, x, 'feud', 'The feud drags on', -6, 48); changeOpinion(w, a, b, -10); changeOpinion(w, b, a, -10); addLog(w, `The feud between ${first(a)} and ${first(b)} gets worse. Someone wrote a song about it.`, 'bad'); }
      break;
    }
    case 'bog':
      if (success) {
        const names = new Set(w.colonists.map(x => first(x)));
        const n = makeColonist(w, names); n.x = e.x; n.y = e.y; n.px = n.x; n.py = n.y; n.joinedDay = day(w);
        n.settling = true; w.colonists.push(n); assignBeds(w);
        w.stats.peakPop = Math.max(w.stats.peakPop, alive(w).length);
        addLog(w, `${who} pulled ${n.name} out of the bog. ${first(n)} decides to stay.`, 'good');
      } else { everyone(w, 'bog', 'We ignored someone in a bog', -2, 24); addLog(w, 'The traveller hauled themselves out of the bog and left, muttering about manners.', 'bad'); }
      break;
    case 'goblin':
      if (success) addLog(w, `${who} walked the goblin to the edge of the woods. He left a stamped form and a bad review.`, 'good');
      else { takeFood(w, 20); everyone(w, 'graffiti', 'Goblin graffiti everywhere', -6, 48); addLog(w, 'The goblin took 20 food and wrote something rude in Goblin on every wall.', 'bad'); }
      break;
    case 'pigeons':
      if (success) addLog(w, `${who} negotiated with the pigeons using a broom. The union has disbanded.`, 'good');
      else { w.res.berries = Math.floor(w.res.berries * 0.6); addLog(w, 'The pigeons rioted. The berry stores are a crime scene.', 'bad'); }
      break;
    case 'remedy':
      if (success) { for (const p of alive(w)) if (p.illness) p.illness.severity -= 30; addLog(w, `${who} brewed a remedy that tastes like boots, but works.`, 'good'); }
      else addLog(w, 'Nobody brewed the remedy. The flu does what flu does.', 'neutral');
      break;
  }
}

function errandHourly(w: World) {
  for (const e of [...w.errands]) if (w.hour >= e.deadline) finishErrand(w, e, false);
}

// ---------- Illness ----------
/** too sick to work: anyone with the flu, or an injury that hasn't mended past the worst */
/**
 * The night skip: everyone is in bed (bedridden settlers count) and nothing is going on that the player may want to
 * watch, so the clock can run faster until someone wakes (main.ts). An urgent job, a caravan in town, or
 * feast still to come, or a decision waiting all keep the normal speed.
 */
export function everyoneAsleep(w: World): boolean {
  if (w.status !== 'playing' || w.decisions.length) return false;
  if (w.errands.length || w.caravan || w.feast?.called) return false;
  const people = alive(w);
  return people.length > 0 && people.every(c => c.activity === 'sleeping' || c.activity === 'sick');
}
export function bedridden(c: Colonist) { return !!c.illness && (c.illness.contagious || c.illness.severity > WALKING_WOUNDED); }
export const WALKING_WOUNDED = 8;
/** remedy a doctor uses per patient-hour of treatment */
export const REMEDY_DOSE = 0.15;
function fallIll(w: World, c: Colonist, id: string) {
  if (c.illness) return;
  const def = ILLNESSES.find(i => i.id === id)!;
  c.illness = { id, name: def.name, severity: def.start, worsen: def.worsen, contagious: !!def.contagious };
  c.clinicRequestedAt=bedridden(c)?w.hour:undefined;
  dropTask(w, c);
  const e = w.errands.find(x => x.assignee === c.id); if (e) { e.assignee = null; c.errand = null; }
  c.goalKey = '';
}
/** Reserve clinic capacity for the most urgent patients, including those still travelling. */
export function clinicAdmissions(w: World): Map<number,number> {
  const clinics=built(w).filter(b=>(bdef(b).patients??0)>0),ids=new Set(clinics.map(b=>b.uid));
  const room=new Map(clinics.map(b=>[b.uid,bdef(b).patients!]));
  const admitted=(c:Colonist)=>c.activity==='sick'&&ids.has(c.place??-1);
  // In this simulation contagious illnesses can kill; other severe illnesses
  // send settlers to a city physician. Keep treatment continuous for
  // fatal cases already receiving care. Nonfatal patients retain their queue
  // order even if a critical case temporarily displaces them.
  const patients=alive(w).filter(bedridden).sort((a,b)=>{
    const fatal=Number(b.illness!.contagious)-Number(a.illness!.contagious);if(fatal)return fatal;
    if(a.illness!.contagious)return Number(admitted(b))-Number(admitted(a))||b.illness!.severity-a.illness!.severity||a.id-b.id;
    return (a.clinicRequestedAt??Infinity)-(b.clinicRequestedAt??Infinity)||Number(admitted(b))-Number(admitted(a))||a.id-b.id;
  });
  const plan=new Map<number,number>();
  for(const c of patients){
    const clinic=clinics.filter(b=>(room.get(b.uid)??0)>0).sort((a,b)=>Number(b.uid===c.place)-Number(a.uid===c.place)||dist(spotOf(a),c)-dist(spotOf(b),c)||a.uid-b.uid)[0];
    if(clinic){plan.set(c.id,clinic.uid);room.set(clinic.uid,room.get(clinic.uid)!-1);}
  }
  return plan;
}
const clinicPlans=new WeakMap<World,{hour:number;plan:Map<number,number>}>();
function clinicFor(w: World, c: Colonist): Building | undefined {
  if(!START.clinicTriage)return built(w).filter(b=>bdef(b).patients).find(b=>alive(w).filter(o=>o!==c&&o.activity==='sick'&&o.place===b.uid).length<(bdef(b).patients??0));
  let cached=clinicPlans.get(w);
  if(!cached||cached.hour!==w.hour){cached={hour:w.hour,plan:clinicAdmissions(w)};clinicPlans.set(w,cached);}
  return buildingByUid(w,cached.plan.get(c.id)??null)??undefined;
}
export function patientsAt(w: World, b: Building) { return alive(w).filter(c => c.illness && c.activity === 'sick' && c.place === b.uid); }
function illnessHourly(w: World) {
  for (const c of alive(w)) {
    const ill = c.illness; if (!ill) continue;
    const clinic = c.activity === 'sick' && c.goalReached && c.place != null ? buildingByUid(w, c.place) : undefined;
    const inClinic = !!clinic && !!bdef(clinic).patients;
    const doctor = inClinic ? workersAt(w, clinic!.uid).find(d => d.place === clinic!.uid && d.goalReached && !d.illness) : undefined;
    const resting = c.activity === 'sick' || c.activity === 'sleeping';
    // Untreated, everything slowly gets worse. Rest and a clinic bed slow it down; only a doctor turns it
    // around, and how fast depends on their medicine skill. A clumsy doctor sometimes makes things worse.
    let change = ill.worsen;
    if (resting) change -= 0.3;
    if (inClinic) change -= 0.3;
    // back on their feet: what's left mends slowly on its own
    if (!bedridden(c)) change = -0.1;
    if (doctor) {
      const skill = doctor.skills.medicine;
      change -= 0.25 + skill * 0.15;
      // remedies from storage: a tonic speeds recovery most and rules out a botch; a poultice helps and halves the risk
      const remedy = (['tonic', 'poultice'] as ResourceId[]).find(r => onHand(w, r) >= REMEDY_DOSE);
      if (remedy) { useUp(w, remedy, REMEDY_DOSE, 'clinic'); change -= remedy === 'tonic' ? 0.8 : 0.5; }
      const botchRisk = remedy === 'tonic' ? 0 : remedy === 'poultice' ? 0.5 : 1;
      if (skill < 5 && nextRand(w) < (5 - skill) * 0.015 * botchRisk) {
        change += 4;
        if (!ill.botched) { ill.botched = true; addLog(w, `${first(doctor)} bandaged the wrong bit of ${first(c)}. It didn\u2019t help.`, 'bad'); }
      }
    }
    ill.severity += change;
    if (doctor) practice(doctor, 'medicine', 1);
    // contagion among people in the same place
    if (ill.contagious && c.place != null && c.activity !== 'sick') {
      for (const o of alive(w)) if (o !== c && !o.illness && o.place === c.place && nextRand(w) < (knows(w, 'quarantine') ? 0.008 : 0.02)) { fallIll(w, o, ill.id); addLog(w, `${first(o)} caught the ${ill.name.toLowerCase()} from ${first(c)}.`, 'bad'); }
    }
    if (ill.severity <= 0) {
      c.illness = null; c.clinicRequestedAt=undefined; c.goalKey = ''; w.stats.cured++;
      addMemory(w, c, 'recovered', 'Feeling better', 3, 24);
      addLog(w, `${first(c)} is back on their feet.`, 'good');
    } else if (ill.severity >= 100) {
      // contagious illnesses kill; injuries and tummies send people off to a city physician
      if (ill.contagious) die(w, c, `the ${ill.name.toLowerCase()}`);
      else { addLog(w, `${c.name} was carted off to a physician in the city. They won\u2019t be back.`, 'bad'); leave(w, c, true); }
    }
  }
}
/** the flu: two or three healthy settlers fall ill (one fewer with quarantine), or just `size` */
function outbreak(w: World, size?: number) {
  const healthy = shuffle(w, alive(w).filter(c => !c.illness));
  const n = Math.min(healthy.length, size ?? 2 + Math.floor(nextRand(w) * 2) - (knows(w, 'quarantine') ? 1 : 0));
  for (const c of healthy.slice(0, n)) fallIll(w, c, 'flu');
  addLog(w, `Frontier flu! ${healthy.slice(0, n).map(first).join(', ')} came down with it.`, 'bad');
  spawnErrand(w, JOB_EVENTS.find(j => j.id === 'remedy')!);
}

function takeFood(w: World, n: number) {
  for (const r of [...RAW_FOODS, ...MEALS]) { const t = Math.min(w.res[r], n); w.res[r] -= t; n -= t; if (n <= 0) break; }
}
function everyone(w: World, key: string, label: string, value: number, hours: number, filter: (c: Colonist) => boolean = () => true) {
  for (const c of alive(w)) if (filter(c)) addMemory(w, c, key, label, value, hours);
}
function applyEventEffect(w: World, effect: string) {
  switch (effect) {
    case 'payFood20': takeFood(w, 20); addLog(w, 'The goblin stamps something and leaves. Nobody can read the stamp.'); break;
    case 'feverSendOff':
      if (edibleTotal(w) >= 10) { takeFood(w, 10); addLog(w, 'The travellers take the food and go, coughing politely.'); outbreak(w, 1); }
      else { addLog(w, 'There wasn\u2019t enough food to spare, so the travellers stay the night.', 'bad'); outbreak(w); }
      break;
    case 'feverTakeIn': w.gold += 15; addLog(w, 'The travellers leave 15 gold on the table, and a cough in every bed.', 'bad'); outbreak(w); break;
    case 'graffiti': everyone(w, 'graffiti', 'Goblin graffiti everywhere', -6, 48); addLog(w, 'By morning, every wall says something rude in Goblin.', 'bad'); break;
    case 'bardPlay':
      if (drinkableTotal(w) >= 6) { takeDrink(w, 6, 'bard'); everyone(w, 'bard', 'Heard a wonderful ballad', 6, 24); const e = ease(w, 0.08); addLog(w, `The ballad is long, but it rhymes. Everyone cries a little.${e ? ` Strain eases by ${e}.` : ''}`, 'good'); }
      else addLog(w, 'There wasn’t enough to drink. The bard plays one note and leaves.', 'bad');
      break;
    case 'pigeonBribe': w.res.berries = Math.max(0, w.res.berries - 15); addLog(w, 'The pigeons accept the berries and sign a peace treaty.'); break;
    case 'pigeonRiot': w.res.berries = Math.floor(w.res.berries * 0.6); addLog(w, 'The pigeons riot. The berry stores are a crime scene.', 'bad'); break;
    case 'wedding': {
      if (mealTotal(w) >= 8 && drinkableTotal(w) >= 5) {
        let n = 8; for (const r of MEALS) { const t = Math.min(w.res[r], n); w.res[r] -= t; n -= t; }
        takeDrink(w, 5, 'wedding'); everyone(w, 'wedding', 'What a lovely wedding', 7, 48);
        const e = ease(w, 0.1);
        addLog(w, `A wedding! Someone cried, someone danced on a table, someone fell off it.${e ? ` Strain eases by ${e}.` : ''}`, 'love');
      } else { addLog(w, 'There wasn’t enough for a party, so the couple elopes.', 'bad'); applyEventEffect(w, 'elope'); }
      break;
    }
    case 'elope': for (const c of alive(w)) if (c.partner != null) addMemory(w, c, 'elope', 'We had to elope', -10, 72); break;
    case 'frogFish': w.res.fish += 15; everyone(w, 'frogs', 'Frogs. In my boots.', -5, 24, c => has(c, 'grumbler')); addLog(w, 'Fifteen frogs are filed under "fish". Nobody asks questions.'); break;
    case 'frogHide': everyone(w, 'frogs', 'Stuck inside during the frog rain', -2, 24); break;
    case 'outhouseFix':
      if (w.res.planks >= 10) { w.res.planks -= 10; addLog(w, 'The new outhouse is ghost-free and has a little window.', 'good'); }
      else { addLog(w, 'Not enough planks. The ghost stays.', 'bad'); applyEventEffect(w, 'ghost'); }
      break;
    case 'ghost': everyone(w, 'ghost', 'The outhouse ghost judged me', -3, 72); break;
    case 'peddlerPlanks':
      if (w.res.wood >= 30) { w.res.wood -= 30; w.res.planks += 12; addLog(w, 'The peddler trades fairly, which is the most suspicious thing of all.'); }
      else addLog(w, 'You don’t have the wood. The peddler sighs theatrically.');
      break;
    case 'lettersRead': {
      if (edibleTotal(w) < 15) { addLog(w, 'There isn’t 15 food to spare. The courier leaves with the letters and a grudge.', 'bad'); applyEventEffect(w, 'lettersLost'); break; }
      takeFood(w, 15); everyone(w, 'letters', 'A letter from home', 3, 24);
      const e = ease(w, alive(w).some(c => c.sulking) ? 0.1 : 0.15);
      addLog(w, `Letters are read aloud by the hearth. Mostly about aunts.${e ? ` Strain eases by ${e}.` : ''}`, 'good');
      break;
    }
    case 'lettersLost': everyone(w, 'letters', 'The letters went back unread', -2, 24); break;
    case 'bonfire':
      if (w.res.wood >= 20) { w.res.wood -= 20; flow(w, 'wood:-bonfire', 20); everyone(w, 'bonfire', 'A big bonfire', 2, 24); addLog(w, 'A bonfire roars all evening. Nobody mentions home.', 'good'); }
      else { addLog(w, 'There isn’t 20 wood for a bonfire.', 'bad'); applyEventEffect(w, 'homesick'); }
      break;
    case 'homesick': addStrain(w, 3); addLog(w, START.core.strain ? 'Everyone sits about being homesick. Strain rises by 3.' : 'Everyone sits about being homesick.', 'bad'); break;
    case 'moonDance': {
      let fed = 0, loved = 0;
      for (const c of alive(w).filter(x => !bedridden(x))) {
        const meal = [...MEALS].filter(r => w.res[r] >= 1).sort((a, b) => taste(c, b) - taste(c, a) || w.res[b] - w.res[a])[0];
        if (!meal) break;
        w.res[meal] -= 1; flow(w, `${meal}:-moon`, 1); fed++; if (taste(c, meal) > 0) loved++;
      }
      reconcileStock(w);
      if (!fed) { addLog(w, 'Nothing to eat, so nobody dances. The moon is unbothered.', 'bad'); break; }
      everyone(w, 'moon', 'Danced under the harvest moon', 4, 24);
      const n = Math.max(1, alive(w).length), e = ease(w, 0.1 * fed / n + (loved >= n / 2 ? 0.05 : 0));
      addLog(w, `Everyone dances badly under the harvest moon.${e ? ` Strain eases by ${e}.` : ''}`, 'good');
      break;
    }
    case 'relic':
      if (spend(w, 8, 'relic')) { everyone(w, 'relic', 'We own a holy spoon', 3, 72); addLog(w, 'The Holy Spoon of Saint Pomfrey is installed above the hearth.', 'good'); }
      else addLog(w, 'Nobody has 8 gold. The peddler keeps her spoon.');
      break;
    case 'purseKeep': {
      earn(w, 15, 'purse');
      const finder = pick(w, alive(w));
      if (finder) addMemory(w, finder, 'purse', 'Kept a purse that wasn’t mine', -3, 48);
      addLog(w, 'The purse holds 15 gold and a very old cheese. The gold is kept. The cheese is buried.', 'good');
      break;
    }
    case 'purseReturn': everyone(w, 'purse', 'We did the honest thing', 2, 48); addLog(w, 'The purse is left at the waystone. The next morning there is a thank-you note and, unsettlingly, more cheese.', 'good'); break;
    case 'taxPay':
      if (spend(w, 12, 'tax')) addLog(w, 'The tax collector counts the coins twice, tips his hat and leaves.');
      else { addLog(w, 'There aren’t 12 gold in the whole colony. The tax collector helps himself to the larder instead.', 'bad'); applyEventEffect(w, 'taxHide'); }
      break;
    case 'taxHide': takeFood(w, 20); everyone(w, 'taxman', 'The tax collector went through our things', -3, 48); movePatience(w, -8, 'event'); addLog(w, 'The tax collector finds the food, if not the valuables, takes 20 of it, and writes to the Crown. Patience −8.', 'bad'); break;
    case 'tollPay':
      if (spend(w, 30, 'toll')) addLog(w, 'The goblins lift the pole with a flourish and a bow. One of them gives you a receipt.');
      else { addLog(w, 'There isn\u2019t 30 gold. The goblins take it personally.', 'bad'); applyEventEffect(w, 'tollRefuse'); }
      break;
    case 'tollRefuse': {
      const b = wreckable(w);
      everyone(w, 'goblins', 'Goblins wrecked the place', -3, 48);
      // someone stands in the way: whoever is out and about, healthy, takes a beating
      const hurt = alive(w).filter(c => !c.illness && !c.settling);
      const who = hurt.length ? hurt[Math.floor(nextRand(w) * hurt.length)] : undefined;
      if (who) fallIll(w, who, 'bruised');
      addLog(w, `The goblins storm the colony${b ? ` and smash up the ${bdef(b).name.toLowerCase()}` : ''}${who ? `, and ${first(who)} is beaten black and blue` : ''}, then leave, singing.`, 'bad');
      if (b) wreck(w, b);
      break;
    }
    case 'inspectorMeals':
      if (mealTotal(w) >= 15) { let n = 15; for (const r of MEALS) { const t = Math.min(w.res[r], n); w.res[r] -= t; flow(w, `${r}:-inspector`, t); n -= t; } reconcileStock(w); const e = ease(w, 0.05); movePatience(w, 10, 'event'); addLog(w, `The inspector eats well and writes "promising". Patience +10.${e ? ` Strain eases by ${e}.` : ''}`, 'good'); }
      else applyEventEffect(w, 'inspectorFail');
      break;
    case 'inspectorGold':
      if (spend(w, 25, 'inspector')) addLog(w, 'The inspector pockets the gold and admires the view for a while.');
      else applyEventEffect(w, 'inspectorFail');
      break;
    case 'inspectorFail': addStrain(w, 6); everyone(w, 'inspector', 'The inspector was rude about us', -3, 24); movePatience(w, -15, 'event'); addLog(w, `The inspector leaves unimpressed and says so loudly, in writing, to the Crown. Patience −15.${START.core.strain ? ' Strain rises by 6.' : ''}`, 'bad'); break;
    case 'blightBurn': for (const r of ['grain', 'apples'] as ResourceId[]) w.res[r] = Math.max(0, w.res[r] - 20); reconcileStock(w); addLog(w, 'The blighted rows are burned. The smoke smells of regret and slightly of toast.'); break;
    case 'blightWait': addEffect(w, 'blight', 'Blight', ['field', 'orchard'], 0.5, 5); addLog(w, 'The blight spreads. Fields and orchards bring in half for 5 days.', 'bad'); break;
    case 'deserterTake': {
      const names = new Set(w.colonists.map(x => first(x)));
      const n = makeColonist(w, names); skilled(w, n); delete n.fee; n.joinedDay = day(w);
      if (START.core.recruitCard) n.settling = true; else w.foremanDue = true;
      w.colonists.push(n); assignBeds(w);
      w.stats.peakPop = Math.max(w.stats.peakPop, alive(w).length);
      addStrain(w, 3); movePatience(w, -10, 'event');
      addLog(w, `${n.name} unpacks a saw and a false name. Word reaches the Crown: patience −10.${START.core.strain ? ' Strain rises by 3.' : ''}`);
      break;
    }
    case 'deserterTurn': earn(w, 20, 'bounty'); everyone(w, 'deserter', 'We turned a man in', -4, 48); addLog(w, 'The deserter is handed over. The bounty is 20 gold. Nobody feels great about it.'); break;
    case 'authorHost':
      if (mealTotal(w) >= 5) { let n = 5; for (const r of MEALS) { const t = Math.min(w.res[r], n); w.res[r] -= t; n -= t; } reconcileStock(w); everyone(w, 'author', 'A famous author stayed', 3, 24); const e = ease(w, 0.08); addLog(w, `The author reads a chapter aloud by the hearth. It is mostly about the toilets.${e ? ` Strain eases by ${e}.` : ''}`, 'good'); }
      else addLog(w, 'There aren\u2019t 5 meals to spare. The author moves on to a better-stocked chapter.');
      break;
    case 'buskerPay':
      if (spend(w, 6, 'buskers')) { everyone(w, 'buskers', 'Danced to the buskers', 4, 24); const e = ease(w, 0.05); addLog(w, `The spoon solo brings the house down.${e ? ` Strain eases by ${e}.` : ''}`, 'good'); }
      else addLog(w, 'Nobody has 6 gold. The buskers play one more song out of pity.');
      break;
  }
}

// ---------- Job assignment ----------
function slotScore(w: World, c: Colonist, b: Building, coworkers: Colonist[]) {
  const def = bdef(b);
  let s = 0;
  if (def.job === c.likes) s += 3;
  if (def.job === c.dislikes) s -= 3;
  if (def.job) s += (c.skills[def.job] - 5) * 0.5;
  if (bedridden(c)) s -= 10;
  for (const o of coworkers) {
    if (opinion(w, c.id, o.id) < -30 || opinion(w, o.id, c.id) < -30) s -= 2.5;
    if (o.id === c.partner) s += 1;
  }
  if (has(c, 'loner') && coworkers.length) s -= 1;
  if (has(c, 'grumbler') && coworkers.length) s -= 0.5;
  return s;
}
function buildingPriority(w: World, b: Building): number {
  const def = bdef(b); const pop = alive(w).length;
  const raw = RAW_FOODS.reduce((n, r) => n + w.res[r], 0);
  switch (def.id) {
    case 'forager': case 'dock': case 'cellar': case 'orchard': return raw < pop * 6 ? 10 : 6;
    case 'apiary': case 'field': return 5;
    case 'kitchen': case 'pieoven': case 'smokehouse': case 'bakery': case 'cookhouse': case 'supperhouse': return mealTotal(w) < pop * 3 ? 9 : 7;
    case 'mill': case 'herbgarden': case 'apothecary': return 5;
    case 'woodcutter': return w.res.wood < 40 ? 8.5 : 5;
    case 'sawmill': case 'kiln': case 'carpenter': return stockOf(w, 'fine') < 30 ? 6.5 : 3;
    case 'claypit': return 5;
    case 'brewery': case 'ciderpress': return drinkTotal(w) < 20 ? 6 : 3;
    case 'tavern': return 6.8;
    case 'desk': return 7.5;
    default: return 4;
  }
}
/** Why a workshop can't run right now, or null if it can. */
export function blockedReason(w: World, b: Building): string | null {
  if (b.def === 'desk' && b.built && w.research) {
    if (!w.research.current) return researchLeft(w).length ? 'Nothing to study. Pick a project.' : 'Everything in the colony\u2019s books is learned.';
    return null;
  }
  if (!recipesOf(b).length || !b.built) return null;
  if (b.batch) return null;
  const rec = currentRecipe(w, b);
  if (!rec) return enabledRecipes(b).length ? 'Warehouse stock targets are met.' : 'Every recipe here is switched off.';
  // ingredients it can be brought count, fractions included: 0.75 ale in the inbox and 0.05 in storage make a
  // cordial, and calling that "blocked" left the workshop with no worker to make the ale it was waiting on
  if (recipeReady(w, b, rec)) return null;
  for (const key of Object.keys(rec.inputs) as InputKey[]) {
    if (isGroup(key) && !optionsOf(b, key).length) return `Every kind of ${inputName(key)} is switched off here.`;
    if (obtainable(w, b, key) < 1) {
      const name = inputName(key);
      const HINTS: Partial<Record<string, string>> = { fish: ' Build a fishing dock.', planks: ' Build a sawmill.', clay: ' Dig it at a clay pit by the clay bank.', reeds: ' Switch a fishing dock to cutting reeds.', wood: ` Keep more than ${woodReserve(w)} wood.`, apples: ' Pick apples at an orchard hut.', grain: ' Grow it on a grain field.', honey: ' Keep bees at an apiary.' };
      const hint = HINTS[key] ?? '';
      return `No ${name} to work with.${hint}`;
    }
  }
  return null;
}

/** How many colonists to keep free as laborers (builders and haulers). */
export function laborersWanted(w: World) { return Math.max(2, Math.ceil(alive(w).length / 4)); }
/** anyone without a work grid gets the default one */
export function fillSlots(w: World) {
  for (const c of alive(w)) if (!c.prios) c.prios = defaultPrios(c);
}
/** reset everyone's work grid to the default for their skills */
export function autoAssign(w: World) {
  for (const c of alive(w)) { c.prios = defaultPrios(c); c.trade = tradeOf(w, c); pickWork(w, c); }
}

// ---------- The work grid ----------
/**
 * a new settler's grid: what they love first, building and their best other skill next, everything else after, what
 * they hate last. Nothing is off, so nobody stands idle while there's work they could do.
 */
export function defaultPrios(c: Pick<Colonist, 'likes' | 'dislikes' | 'skills'>): Partial<Record<WorkKind, number>> {
  const p: Partial<Record<WorkKind, number>> = {};
  for (const k of JOB_KINDS) p[k] = 3;
  const best = JOB_KINDS.filter(k => k !== c.likes && k !== c.dislikes).sort((a, z) => c.skills[z] - c.skills[a])[0];
  if (best) p[best] = 2;
  p.building = 2;
  p[c.likes] = 1;
  p[c.dislikes] = 4;
  return p;
}
/** one trade first, then building, nothing else: how trades worked before the grid */
export function focusedPrios(trade: JobKind | null): Partial<Record<WorkKind, number>> {
  const p: Partial<Record<WorkKind, number>> = {};
  for (const k of WORK_KINDS) p[k] = 0;
  if (trade) { p[trade] = 1; p.building = 2; } else p.building = 1;
  return p;
}
/** someone's priority for a kind of work; older saves read the grid from their trade */
export function prioOf(w: World, c: Colonist, k: WorkKind): number {
  if (!c.prios) {
    const t = c.trade !== undefined ? c.trade : c.job != null ? bdef(buildingByUid(w, c.job) ?? ({ def: '' } as Building))?.job ?? null : null;
    c.prios = focusedPrios(t ?? null);
  }
  return c.prios[k] ?? 0;
}
/** a grid that is exactly one trade (or none) and building */
export function isFocused(w: World, c: Colonist) {
  const on = WORK_KINDS.filter(k => prioOf(w, c, k) > 0);
  if (on.length === 1) return on[0] === 'building' && prioOf(w, c, 'building') === 1;
  return on.length === 2 && on.includes('building') && prioOf(w, c, 'building') === 2 && on.some(k => k !== 'building' && prioOf(w, c, k) === 1);
}
/** building work this colonist could do: a site that needs materials or hands, and isn't closed to them */
function buildWorkFor(w: World, c: Colonist) {
  return sites(w).some(b => { const gate = bdef(b).moodGate; return !gate || c.mood >= gate; });
}

// ---------- Trades ----------
/** the buildings each trade works at (a cook: the stew kitchen, smokehouse, pie oven and bakery) */
export const TRADE_DEFS: Record<JobKind, string[]> = (() => {
  const out = {} as Record<JobKind, string[]>;
  for (const d of BUILDINGS) if (d.job && d.slots > 0) (out[d.job] ??= []).push(d.id);
  return out;
})();
/** someone's trade; saves from before trades read it from where they work */
export function tradeOf(w: World, c: Colonist): JobKind | null {
  let best: JobKind | null = null, bp = 9;
  for (const k of JOB_KINDS) { const p = prioOf(w, c, k); if (p > 0 && (p < bp || (p === bp && best && c.skills[k] > c.skills[best]))) { bp = p; best = k; } }
  return best;
}
/** a building's work priority: 2 high, 1 medium (the default), 0 low */
export const workPrio = (b: Building): number => b.prio ?? 1;
/**
 * is there work for a tradesperson here right now? A workshop with ingredients it can get and room for what it makes,
 * a clinic with patients, a tavern in the evening, a desk with a project. A worker already here who can fetch what's
 * missing counts it as work.
 */
export function hasWork(w: World, b: Building): boolean {
  const def = bdef(b);
  if (!b.built || !def.slots || !def.job) return false;
  if (seasonYield(w, def.id) <= 0 || b.paused) return false;
  if (def.patients) return alive(w).some(o => bedridden(o)) || !!recipesOf(b).length && !blockedReason(w, b);
  if (def.id === 'tavern') { const [, dusk] = workHours(w); const h = hourOfDay(w); return h >= dusk - 1 || h < 2; }
  if (b.batch) return true;
  if (blockedReason(w, b)) return false;
  if (recipesOf(b).length && shelfFull(w, b)) {
    const r = (Object.entries(b.outbox) as [ResourceId, number][]).sort((a, z) => z[1] - a[1])[0]?.[0];
    if (r && storageFree(w, r) < 1) return false;
  }
  return true;
}
/** no room on the shelf for the next batch: someone has to carry some away first */
export function shelfFull(w: World, b: Building) {
  if (b.batch) return false;
  const rec = currentRecipe(w, b);
  return sum(b.outbox) + (rec?.make ?? 1) > OUTBOX_CAP + 1e-9;
}
/** how much a worker wants this building: its priority, a patient waiting, staying put, a coworker they can't stand, the walk */
function workScore(w: World, c: Colonist, b: Building) {
  let s = workPrio(b) * 100;
  if (bdef(b).patients && alive(w).some(o => bedridden(o))) s += 150;
  if (c.job === b.uid) s += 20;
  for (const o of workersAt(w, b.uid)) if (o.id !== c.id && (opinion(w, c.id, o.id) < -30 || opinion(w, o.id, c.id) < -30)) s -= 30;
  return s - dist(spotOf(b), c) * 0.5;
}
/**
 * The work grid: take the most important kind of work (priority 1 first) that has something to do. Within a priority,
 * the best building by its work priority, skill, coworkers and the walk. Building work at the same priority comes after
 * a workshop with work. With nothing at any priority, they haul (and build, if building isn't off).
 */
export function pickWork(w: World, c: Colonist) {
  if (c.left || bedridden(c)) { c.job = null; return; }
  const cur = buildingByUid(w, c.job);
  let best: Building | undefined, labor = false;
  for (let lvl = 1; lvl <= 4 && !best && !labor; lvl++) {
    let bs = -Infinity;
    for (const b of built(w)) {
      const job = bdef(b).job;
      if (!job || prioOf(w, c, job) !== lvl || !hasWork(w, b)) continue;
      if (b !== cur && workersAt(w, b.uid).length >= bdef(b).slots) continue;
      const sc = workScore(w, c, b) + c.skills[job] * 4;
      if (sc > bs) { bs = sc; best = b; }
    }
    if (!best && prioOf(w, c, 'building') === lvl && buildWorkFor(w, c)) labor = true;
  }
  c.trade = best ? bdef(best).job ?? null : tradeOf(w, c);
  if (best?.uid === c.job || (!best && c.job == null)) return;
  // finish carrying what's in hand before moving on: they look again next hour
  if (c.carrying) return;
  if (c.task) dropTask(w, c);
  c.job = best?.uid ?? null;
}
/** once an hour, everyone with a trade checks where the work is, most skilled first so they get the first pick */
export function tradeHour(w: World) {
  const top = (c: Colonist) => { const t = tradeOf(w, c); return t ? c.skills[t] : 0; };
  const people = alive(w).slice().sort((a, z) => top(z) - top(a));
  for (const c of people) pickWork(w, c);
}

// ---------- Tasks for laborers ----------
function dropTask(w: World, c: Colonist) {
  if (c.carrying) { putIn(w, storeTarget(w, c.carrying.res, c), c.carrying.res, c.carrying.amount); c.carrying = null; }
  c.task = null;
}
function nearestStorage(w: World, x: number, y: number): Building | undefined {
  let best: Building | undefined, bd = 1e9;
  for (const b of built(w)) if (bdef(b).storage) { const s = spotOf(b); const d = Math.hypot(s.x - x, s.y - y); if (d < bd) { bd = d; best = b; } }
  return best;
}
function enroute(w: World, site: number, key: InputKey) {
  const ms = membersOf(key);
  return alive(w).reduce((n, c) => n + (c.task?.kind === 'deliver' && c.task.site === site && ms.includes(c.task.res) ? c.task.amount : 0), 0);
}
function taskCount(w: World, pred: (t: Task) => boolean) { return alive(w).filter(c => c.task && pred(c.task)).length; }

function chooseTask(w: World, c: Colonist): Task | null {
  const opts: { t: Task; pri: number; x: number; y: number }[] = [];
  // construction: deliver materials, then build (unless building is off in their work grid)
  const builds = prioOf(w, c, 'building') > 0;
  for (const b of builds ? sites(w) : []) {
    // the Crown's Hall: nobody grumpy lays a stone for the Crown
    const gate = bdef(b).moodGate; if (gate && c.mood < gate) continue;
    const left = remainingCost(b);
    const s = spotOf(b);
    let missing = false;
    for (const [k, n] of Object.entries(left) as [InputKey, number][]) {
      const need = n - enroute(w, b.uid, k);
      if (need <= 0.001) continue;
      missing = true;
      // "fine materials": bring whichever kind storage has most of. A feast larder is stocked for the guests instead:
      // the kind the most guests it can't serve yet would rather have, though any quality drink will do
      const guests = bdef(b).feastSeats ? alive(w).filter(x => !x.sulking && !bedridden(x)) : null;
      const larder: Partial<Record<ResourceId, number>> = {};
      for (const m of membersOf(k)) larder[m] = (b.delivered?.[m] ?? 0) + enroute(w, b.uid, m);
      const unserved = guests ? guests.filter(x => !serving(larder, x, membersOf(k), true)) : [];
      const pull = (m: ResourceId) => unserved.filter(x => taste(x, m) >= 0).length;
      const r = [...membersOf(k)].sort((p, q) => Number(constructionStock(w, b, q) >= 1) - Number(constructionStock(w, b, p) >= 1) || pull(q) - pull(p) || w.res[q] - w.res[p])[0];
      // a guest still unserved gets a whole serving, even when the larder is only a fraction short of its count
      const due = guests && unserved.length ? Math.max(need, 1) : need;
      const amount = Math.min(CARRY, due, constructionStock(w, b, r));
      if (amount >= 1 || (amount > 0 && amount >= due - 0.001)) opts.push({ t: { kind: 'deliver', site: b.uid, res: r, amount }, pri: 3, x: s.x, y: s.y });
    }
    if (!missing && Object.keys(left).length === 0 && taskCount(w, t => t.kind === 'build' && t.site === b.uid) < 3) opts.push({ t: { kind: 'build', site: b.uid }, pri: 3.5, x: s.x, y: s.y });
  }
  // a stocked pavilion still takes a serving for a guest its larder is short of: someone who came after it was
  // stocked. One whole serving each, the kind they'd like best.
  const pav = pavilionOf(w);
  if (builds && pav?.built && !w.feast?.done && !w.feast?.called) {
    const s = spotOf(pav);
    const guests = alive(w).filter(x => !x.sulking && !bedridden(x));
    for (const goods of [FEAST_MEALS, FEAST_DRINKS]) {
      const larder: Partial<Record<ResourceId, number>> = {};
      for (const r of goods) larder[r] = (pav.delivered[r] ?? 0) + enroute(w, pav.uid, r);
      const unserved = guests.filter(x => !serving(larder, x, goods, true));
      for (const x of unserved) {
        const r = goods.filter(g => constructionStock(w, pav, g) >= 1).sort((a, b) => taste(x, b) - taste(x, a) || w.res[b] - w.res[a])[0];
        if (r) { opts.push({ t: { kind: 'deliver', site: pav.uid, res: r, amount: 1 }, pri: 3, x: s.x, y: s.y }); break; }
      }
    }
  }
  // hauling finished goods to storage
  // goods a building site is still waiting on (two honey cakes for the Hall) go as soon as there's one to carry, not
  // when a batch of four has piled up: the oven may have stopped at two
  const siteWants = new Set<ResourceId>();
  for (const b of sites(w)) for (const [k, n] of Object.entries(remainingCost(b)) as [InputKey, number][]) if (n > stockOf(w, k)) for (const m of membersOf(k)) siteWants.add(m);
  for (const b of built(w)) {
    for (const [r, n] of Object.entries(b.outbox) as [ResourceId, number][]) {
      const low = FOODS.includes(r) && foodTotal(w) < alive(w).length * 3;
      const available = r === 'coats' ? Math.floor(n + 1e-8) : n;
      const smallBatch = r === 'coats' || (b.def === 'woodcutter' && r === 'planks') || siteWants.has(r);
      if (available < (low || smallBatch ? 1 : HAUL_AT) || storageFree(w, r) < 1 || taskCount(w, t => t.kind === 'haul' && t.from === b.uid && t.res === r) > 0) continue;
      const s = spotOf(b);
      opts.push({ t: { kind: 'haul', from: b.uid, res: r, amount: Math.min(CARRY, available) }, pri: shelfFull(w, b) ? 3.2 : low ? 3.3 : 2, x: s.x, y: s.y });
    }
  }
  // moving goods out of storage that no longer accepts them, and topping up high-priority storage from low
  for (const b of storages(w)) for (const [r, n] of Object.entries(b.stock) as [ResourceId, number][]) {
    if ((n ?? 0) < 1 || taskCount(w, t => t.kind === 'haul' && t.from === b.uid && t.res === r) > 0) continue;
    const misplaced = !accepts(b, r);
    if (!misplaced && storePrio(b) === 2) continue;
    if (!storages(w).some(o => o !== b && accepts(o, r) && roomIn(o) >= 1 && (misplaced || storePrio(o) > storePrio(b)))) continue;
    const s = spotOf(b);
    opts.push({ t: { kind: 'haul', from: b.uid, res: r, amount: Math.min(CARRY, n), restock: true }, pri: misplaced ? 1.8 : 1.6, x: s.x, y: s.y });
  }
  // Unused inputs belong in shared storage, rather than occupying a workshop forever.
  if(w.recipeBatching!==false)for(const b of built(w))if(recipesOf(b).length){
    const rec=currentRecipe(w,b),valid=rec&&workshopInputPlan(w,b,rec,1,true)?new Set(Object.keys(rec.inputs).flatMap(k=>optionsOf(b,k as InputKey))):new Set<ResourceId>();
    for(const [res,n]of Object.entries(b.inbox)as[ResourceId,number][])if(n>1e-6&&!valid.has(res)&&storageFree(w,res)>=n&&!taskCount(w,t=>t.kind==='haul'&&t.from===b.uid&&t.res===res)){
      const s=spotOf(b);opts.push({t:{kind:'haul',from:b.uid,res,amount:Math.min(CARRY,n),fromInbox:true},pri:2.1,x:s.x,y:s.y});
    }
  }
  // the research desk's goods, once someone is studying there
  if (w.research?.current) for (const b of desks(w)) if (workersAt(w, b.uid).length) for (const need of researchSupply(w, b)) opts.push({ t: need, pri: 2.5, x: spotOf(b).x, y: spotOf(b).y });
  // carrying ingredients to staffed workshops
  for (const b of built(w)) {
    const rec = currentRecipe(w, b);
    if (!rec || !Object.keys(rec.inputs).length || workersAt(w, b.uid).length === 0) continue;
    for (const need of supplyNeeds(w, b, rec)) opts.push({ t: need, pri: (b.inbox[need.res] ?? 0) < 2 ? 3.1 : 2.4, x: spotOf(b).x, y: spotOf(b).y });
  }
  // laying planned paths
  if (w.res.wood >= 1) {
    let n = 0;
    for (let i = 0; i < w.paths.length && n < 6; i++) if (w.paths[i] === 1 && taskCount(w, t => t.kind === 'pave' && t.y * MAP_SIZE + t.x === i) === 0) {
      const x = i % MAP_SIZE, y = Math.floor(i / MAP_SIZE); n++;
      opts.push({ t: { kind: 'pave', x, y, progress: 0 }, pri: 2.3, x: x + 0.5, y: y + 0.5 });
    }
  }
  // cleaning
  for (const b of built(w)) if (bdef(b).seats && b.clean < 70 && taskCount(w, t => t.kind === 'clean' && t.building === b.uid) === 0) {
    const s = spotOf(b); opts.push({ t: { kind: 'clean', building: b.uid }, pri: b.clean < 35 ? 2.8 : 1.5, x: s.x, y: s.y });
  }
  if (!opts.length) return null;
  opts.sort((a, b) => b.pri - a.pri || Math.hypot(a.x - c.x, a.y - c.y) - Math.hypot(b.x - c.x, b.y - c.y));
  return opts[0].t;
}

export function workshopInputPlan(w: World,b: Building,rec: Recipe,maxOutputs=INPUT_BATCH_OUTPUTS,ignoreOutputRoom=false) {
  const held={...b.inbox},available={...w.res};
  for(const c of alive(w))if(c.task?.kind==='supply') {
    if(c.task.to===b.uid&&c.carrying)held[c.carrying.res]=(held[c.carrying.res]??0)+c.carrying.amount;
    else if(c.task.to!==b.uid&&!c.carrying)available[c.task.res]=Math.max(0,available[c.task.res]-c.task.amount);
  }
  available.wood=Math.max(0,available.wood-woodReserve(w));
  const limit=b.productionLimits?.[rec.output];
  const outputs=Math.min(maxOutputs,ignoreOutputRoom?maxOutputs:Math.floor(OUTBOX_CAP-sum(b.outbox)+1e-8),limit==null?maxOutputs:Math.max(0,Math.ceil(limit-w.res[rec.output])));
  return batchPlan(rec,held,available,outputs,k=>optionsOf(b,k));
}
/**
 * the ingredients for up to `outputs` units, in whole batches: at least one batch whenever any output is wanted, since a
 * recipe can't make part of one
 */
export function batchPlan(rec: Recipe, held: Partial<Record<ResourceId, number>>, available: Partial<Record<ResourceId, number>>, outputs: number, optionsFor?: (k: InputKey) => ResourceId[]) {
  if (outputs <= 0) return undefined;
  const batches = Math.max(1, Math.floor(outputs / rec.make + 1e-8));
  const p = planInputBatch(rec.take, held, available, INPUT_CAPACITY, batches, optionsFor);
  return p && { outputs: p.outputs * rec.make, deliveries: p.deliveries };
}

/** how many outputs' worth of ingredients a workshop holds, counting what's being carried in */
function heldOutputs(w: World, b: Building, rec: Recipe) {
  const held = { ...b.inbox };
  for (const c of alive(w)) if (c.task?.kind === 'supply' && c.task.to === b.uid && c.carrying) held[c.carrying.res] = (held[c.carrying.res] ?? 0) + c.carrying.amount;
  return (batchPlan(rec, held, {}, INPUT_BATCH_OUTPUTS, k => optionsOf(b, k))?.outputs ?? 0) + (b.batch ? b.batch.make : 0);
}
/** a dry workshop's worker takes over a delivery a laborer claimed but hasn't picked up, when the laborer's trip is far longer */
function overtakeSupply(w: World, c: Colonist, b: Building, ratio: number): SupplyTask | undefined {
  const at = spotOf(b);
  for (const o of alive(w)) {
    const t = o.task;
    if (o === c || o.job != null || o.carrying || t?.kind !== 'supply' || t.to !== b.uid) continue;
    const theirs = buildingByUid(w, t.via ?? null) ?? fetchSource(w, t.res, o, at), mine = fetchSource(w, t.res, c, at);
    if (!theirs || !mine || (mine.stock[t.res] ?? 0) < 1) continue;
    const their = dist(o, spotOf(theirs)) + dist(spotOf(theirs), at), my = dist(c, spotOf(mine)) + dist(spotOf(mine), at);
    if (their > ratio * my) { o.task = null; return { kind: 'supply', to: b.uid, res: t.res, amount: t.amount }; }
  }
  return undefined;
}
/** on the way to fetch ingredients, carry the workshop's finished goods to storage first (the fetch follows from there) */
function outputRun(w: World, c: Colonist, b: Building): Task | null {
  const [r, n] = (Object.entries(b.outbox) as [ResourceId, number][]).sort((p, q) => (q[1] ?? 0) - (p[1] ?? 0))[0] ?? [];
  if (!r || (n ?? 0) < 2 || storageFree(w, r) < 1 || taskCount(w, t => t.kind === 'haul' && t.from === b.uid && t.res === r)) return null;
  return { kind: 'haul', from: b.uid, res: r, amount: Math.min(CARRY, n) };
}

/** ingredient deliveries a workshop needs right now */
type SupplyTask = Extract<Task, { kind: 'supply' }>;
function supplyNeeds(w: World, b: Building, rec: Recipe | undefined = currentRecipe(w, b)): SupplyTask[] {
  const out: SupplyTask[] = [];
  if (!rec || !productionAllowed(w,b,rec)) return out;
  if(w.recipeBatching!==false){
    const plan=workshopInputPlan(w,b,rec);if(!plan)return out;
    const held={...b.inbox};for(const c of alive(w))if(c.task?.kind==='supply'&&c.task.to===b.uid&&c.carrying)held[c.carrying.res]=(held[c.carrying.res]??0)+c.carrying.amount;
    if((batchPlan(rec,held,{},INPUT_BATCH_OUTPUTS,k=>optionsOf(b,k))?.outputs??0)>=Math.max(INPUT_REFILL_AT,rec.make))return out;
    for(const [res,n]of Object.entries(plan.deliveries)as[ResourceId,number][]){
      const coming=alive(w).reduce((total,c)=>total+(c.task?.kind==='supply'&&c.task.to===b.uid&&c.task.res===res&&!c.carrying?c.task.amount:0),0);
      const amount=Math.min(CARRY,n-coming);if(amount>1e-7)out.push({kind:'supply',to:b.uid,res,amount});
    }
    return out;
  }
  for (const key of Object.keys(rec.inputs) as InputKey[]) {
    const members = optionsOf(b, key);
    if (!members.length) continue;
    // for "any raw food" and the like, fetch whichever kind storage has most of
    const r = isGroup(key) ? [...members].sort((p, q) => w.res[q] - w.res[p])[0] : key;
    const have = inInbox(b, key);
    const coming = alive(w).reduce((n, c) => n + (c.task?.kind === 'supply' && c.task.to === b.uid && members.includes(c.task.res) ? c.task.amount : 0), 0);
    const avail = r === 'wood' ? Math.max(0, w.res.wood - woodReserve(w)) : w.res[r];
    const want = INBOX_TARGET - have - coming;
    if (want >= 3 && avail >= 1) out.push({ kind: 'supply', to: b.uid, res: r, amount: Math.min(CARRY, want, avail) });
  }
  return out;
}

// ---------- Where each colonist is headed ----------
interface Goal { x: number; y: number; uid: number | null; inside: boolean; key: string }
function ringAt(c: Colonist, x: number, y: number, r: number) {
  const a = c.jitter * Math.PI * 2 + c.id * 2.399;
  return { x: x + Math.cos(a) * r, y: y + Math.sin(a) * r };
}
function goalFor(w: World, c: Colonist): Goal {
  const at = (b: Building, r: number, inside = false, tag = ''): Goal => {
    const s = spotOf(b); const p = r ? ringAt(c, s.x, s.y, r) : s;
    return { ...p, uid: b.uid, inside, key: `${b.uid}:${inside ? 'in' : tag}` };
  };
  const hearth = w.buildings[0];
  const hearthSpot = (r: number): Goal => { const ctr = centerOf(hearth); const p = ringAt(c, ctr.x, ctr.y, r); return { ...p, uid: hearth.uid, inside: false, key: `h${r}` }; };
  switch (c.activity) {
    case 'sleeping': { const bed = buildingByUid(w, c.bed); return bed ? at(bed, 0, true) : hearthSpot(2.4); }
    case 'dressing': {
      const src = buildingByUid(w, c.coatFrom ?? null);
      return src ? at(src, 0.6, false, 'coat') : hearthSpot(2);
    }
    case 'eating': {
      const src = buildingByUid(w, c.meal?.from ?? null);
      if (!c.meal?.got) return src ? at(src, 0.7, false, 'food') : hearthSpot(2);
      const m = buildingByUid(w, c.meal.at); if (m && bdef(m).seats) return at(m, 0, true);
      return src ? at(src, 1.1, false, 'eat') : hearthSpot(2);
    }
    case 'hauling': {
      const t = c.task as Extract<Task, { via?: number }>;
      const via = (pickNew: () => Building | undefined, ok: (b: Building) => boolean) => {
        let b = buildingByUid(w, t.via ?? null);
        if (!b || !b.built || !ok(b)) { b = pickNew(); t.via = b?.uid; }
        return b;
      };
      if (t.kind === 'deliver' || t.kind === 'supply') {
        const dest = buildingByUid(w, t.kind === 'deliver' ? t.site : t.to)!;
        if (c.carrying) return at(dest, t.kind === 'deliver' ? 0.4 : 0.3, false, 'drop');
        const st = via(() => fetchSource(w, t.res, c, spotOf(dest)), b => (b.stock[t.res] ?? 0) > 0);
        return st ? at(st, 0.6, false, 'pick') : hearthSpot(2);
      }
      if (t.kind === 'haul') {
        if (c.carrying) { const st = via(() => storeTarget(w, t.res, c), b => accepts(b, t.res) && roomIn(b) > 0); return st ? at(st, 0.6, false, 'store') : hearthSpot(2); }
        return at(buildingByUid(w, t.from)!, 0.4, false, 'pick');
      }
      break;
    }
    case 'building': {
      const t = c.task!;
      if (t.kind === 'pave') return { x: t.x + 0.5, y: t.y + 0.5, uid: null, inside: false, key: `pave${t.x},${t.y}` };
      return at(buildingByUid(w, (t as { site: number }).site)!, 0.7, false, 'build');
    }
    case 'cleaning': { const t = c.task as { building: number }; return at(buildingByUid(w, t.building)!, 0, true); }
    case 'working': {
      const job = buildingByUid(w, c.job);
      if (job) return at(job, 0.6, false, 'work');
      break;
    }
    case 'leisure': {
      const tavern = built(w).find(b => b.def === 'tavern' && workersAt(w, b.uid).length > 0);
      if (tavern) return at(tavern, 1.1, false, 'tav');
      return hearthSpot(1.9);
    }
    // a wanderer sulks well away from the hearth, out towards the trees
    case 'sulking': return c.breakKind === 'wander' ? hearthSpot(7) : hearthSpot(2.9);
    case 'sick': {
      const clinic = clinicFor(w,c);
      if (clinic) return at(clinic, 0, true);
      const bed = buildingByUid(w, c.bed); return bed ? at(bed, 0, true) : hearthSpot(2.6);
    }
    case 'errand': {
      const e = w.errands.find(x => x.id === c.errand);
      if (e) return { ...ringAt(c, e.x, e.y, 0.6), uid: null, inside: false, key: `errand${e.id}` };
      break;
    }
  }
  return hearthSpot(2.2);
}

function activityFor(w: World, c: Colonist): Activity {
  const h = hourOfDay(w);
  if (c.carrying) return 'hauling'; // always finish a delivery
  if (c.meal && !bedridden(c)) return 'eating';
  if (bedridden(c)) return 'sick';
  if (c.errand != null && h >= 6 && h < 22 && w.errands.some(e => e.id === c.errand)) return 'errand';
  const [wake, dusk] = workHours(w);
  if (h >= 22 || h < wake) return 'sleeping';
  if (c.sulking) return 'sulking';
  const winterCoat = seasonOf(w).season === 'winter';
  if (!winterCoat && hasCoat(c)) {
    const src = storages(w).sort((a, b) => dist(spotOf(a), c) - dist(spotOf(b), c))[0];
    if (src) { c.coatFrom = src.uid; c.coatAction = 'store'; return 'dressing'; }
  }
  if (winterCoat && !hasCoat(c)) {
    const personal = (c.coatHours ?? 0) > 0 && c.coatStoredAt != null;
    const src = personal ? buildingByUid(w, c.coatStoredAt!) : storages(w).filter(b => (b.stock.coats ?? 0) >= 1).sort((a, b) => dist(spotOf(a), c) - dist(spotOf(b), c))[0];
    if (src?.built) { c.coatFrom = src.uid; c.coatAction = 'collect'; return 'dressing'; }
    // A removed or wrecked store cannot hold a personal coat indefinitely.
    if (personal && !src?.built) { c.coatStoredAt = undefined; c.coatHours = 0; }
  }
  c.coatFrom = undefined; c.coatAction = undefined;
  if (h >= dusk) { const j = buildingByUid(w, c.job); return j?.def === 'tavern' ? 'working' : 'leisure'; }
  const job0 = buildingByUid(w, c.job);
  const idleDoctor = job0 && bdef(job0).patients && !alive(w).some(o => bedridden(o));
  const job = idleDoctor ? undefined : job0;
  if (job) {
    const full = shelfFull(w, job);
    if (full && recipesOf(job).length && !c.task) {
      const [r] = Object.entries(job.outbox).sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0))[0] as [ResourceId, number];
      if (storageFree(w, r) > 0 && taskCount(w, t => t.kind === 'haul' && t.from === job.uid) === 0) c.task = { kind: 'haul', from: job.uid, res: r, amount: Math.min(CARRY, job.outbox[r] ?? 0) };
    }
    // the scholar fetches the project's goods if nobody has brought them
    if (!c.task && job.def === 'desk' && w.research?.current) { const need = researchSupply(w, job)[0]; if (need) c.task = need; }
    // running low on ingredients: fetch them yourself, taking finished goods along on the way
    const rec = currentRecipe(w, job);
    if (!c.task && rec && Object.keys(rec.inputs).length) {
      const ss = START.selfSupply, dry = !canCook(w, job, rec);
      if (dry || (ss.topUpAt > 0 && w.recipeBatching !== false && heldOutputs(w, job, rec) < ss.topUpAt)) {
        const need = supplyNeeds(w, job, rec)[0] ?? (dry && ss.overtake > 0 ? overtakeSupply(w, c, job, ss.overtake) : undefined);
        if (need) c.task = (ss.roundTrip && outputRun(w, c, job)) || need;
      }
    }
    if (c.task) return 'hauling';
    return 'working';
  }
  if (!c.task) c.task = chooseTask(w, c);
  if (!c.task) return 'idle';
  return c.task.kind === 'build' || c.task.kind === 'pave' ? 'building' : c.task.kind === 'clean' ? 'cleaning' : 'hauling';
}

/** A short-lived construction plan shares one reserve across all fine material kinds. */
export function constructionStock(w: World, site: Building, res: ResourceId): number {
  const plan = w.constructionReserve;
  if (!plan || w.hour >= plan.until || plan.defs.includes(site.def) || !membersOf('fine').includes(res)) return w.res[res];
  return Math.min(w.res[res], Math.max(0, stockOf(w, 'fine') - plan.fine));
}

function arrive(w: World, c: Colonist) {
  // act on arrival at the goal
  if (c.activity === 'dressing') {
    const src = buildingByUid(w, c.coatFrom ?? null);
    if (src?.built && c.coatAction === 'store' && hasCoat(c)) {
      c.coatStoredAt = src.uid; w.version++;
    } else if (src?.built && c.coatAction === 'collect' && !hasCoat(c)) {
      if ((c.coatHours ?? 0) > 0 && c.coatStoredAt === src.uid) {
        c.coatStoredAt = undefined; w.version++;
      } else if ((src.stock.coats ?? 0) >= 1 && w.res.coats >= 1) {
        takeOut(w, src, 'coats', 1); c.coatHours = CLOTHING.lifetimeHours; c.coatStoredAt = undefined;
        flow(w, 'coats:-equipped', 1); w.version++;
      }
    }
    c.coatFrom = undefined; c.coatAction = undefined; c.goalKey = ''; return;
  }
  const t = c.task;
  if (c.activity === 'hauling' && t) {
    if (t.kind === 'deliver') {
      const site = buildingByUid(w, t.site);
      if (!site) { dropTask(w, c); return; }
      if (!c.carrying) {
        const amt = takeOut(w, buildingByUid(w, t.via ?? null), t.res, Math.min(t.amount, constructionStock(w, site, t.res)));
        if (amt <= 0) { c.task = null; return; }
        c.carrying = { res: t.res, amount: amt }; t.amount = amt;
      } else {
        site.delivered[t.res] = (site.delivered[t.res] ?? 0) + c.carrying.amount;
        flow(w, `${t.res}:-build ${site.def}`, c.carrying.amount);
        c.carrying = null; c.task = null; w.version++;
      }
    } else if (t.kind === 'haul') {
      const from = buildingByUid(w, t.from);
      if (!c.carrying) {
        if (t.restock) {
          const amt = from ? takeOut(w, from, t.res, Math.min(t.amount, from.stock[t.res] ?? 0, CARRY)) : 0;
          if (amt <= 0) { c.task = null; return; }
          c.carrying = { res: t.res, amount: amt }; t.via = undefined;
          return;
        }
        const source=t.fromInbox?from?.inbox:from?.outbox;
        const avail = source?.[t.res] ?? 0;
        const amt = Math.min(t.amount, t.res === 'coats' ? Math.floor(avail + 1e-8) : avail, CARRY);
        if (!from || amt <= 0) { c.task = null; return; }
        source![t.res] = Math.max(0, avail - amt); c.carrying = { res: t.res, amount: amt }; t.via = undefined;
      } else {
        // storage full: it gets dumped on the pile anyway
        const store = buildingByUid(w, t.via ?? null) ?? storeTarget(w, c.carrying.res, c);
        putIn(w, store, c.carrying.res, c.carrying.amount);
        c.carrying = null; c.task = null;
        // a worker who just stored their own goods brings back ingredients the workshop is short of, from here if it has them
        const job = from && t.from === c.job ? from : undefined, rec = job && currentRecipe(w, job);
        if (START.selfSupply.roundTrip && job && rec && Object.keys(rec.inputs).length) {
          const need = supplyNeeds(w, job, rec)[0];
          if (need) { if (store && (store.stock[need.res] ?? 0) >= 1) need.via = store.uid; c.task = need; }
        }
      }
    }
    else if (t.kind === 'supply') {
      const to = buildingByUid(w, t.to);
      if (!to) { dropTask(w, c); return; }
      if (!c.carrying) {
        let wanted=t.amount;
        if(w.recipeBatching!==false&&recipesOf(to).length){
          const rec=currentRecipe(w,to),plan=rec?workshopInputPlan(w,to,rec):undefined;
          const other=alive(w).reduce((n,o)=>n+(o!==c&&o.task?.kind==='supply'&&o.task.to===to.uid&&o.task.res===t.res&&!o.carrying?o.task.amount:0),0);
          wanted=Math.min(wanted,Math.max(0,(plan?.deliveries[t.res]??0)-other));
          if(wanted<=1e-7){c.task=null;return;}
        }
        const avail = t.res === 'wood' ? Math.max(0, w.res.wood - woodReserve(w)) : w.res[t.res];
        const amt = takeOut(w, buildingByUid(w, t.via ?? null), t.res, Math.min(wanted, avail));
        if (amt <= 0) { c.task = null; return; }
        c.carrying = { res: t.res, amount: amt }; t.amount = amt;
      } else {
        const rec=currentRecipe(w,to);
        const acceptsInput=w.recipeBatching===false || !recipesOf(to).length || (!!rec && Object.keys(rec.inputs).some(k=>optionsOf(to,k as InputKey).includes(t.res)) && !!workshopInputPlan(w,to,rec,1,true));
        const room=w.recipeBatching===false||!recipesOf(to).length?Infinity:Math.max(0,INPUT_CAPACITY-sum(to.inbox));
        const delivered=acceptsInput?Math.min(c.carrying.amount,room):0;
        if(delivered>0)to.inbox[t.res]=(to.inbox[t.res]??0)+delivered;
        c.carrying.amount-=delivered;
        if(c.carrying.amount>1e-7)c.task={kind:'haul',from:to.uid,res:t.res,amount:c.carrying.amount};
        else{c.carrying=null;c.task=null;}
        w.version++;
      }
    }
  } else if (c.activity === 'eating' && c.meal && c.meal.until === 0) {
    if (!c.meal.got) {
      // at the storage: take something to eat, or try another storage, or give up
      const here = buildingByUid(w, c.meal.from);
      if (grabMeal(w, c, here)) return;
      const next = mealSource(w, c);
      if (next && next.uid !== c.meal.from) c.meal.from = next.uid; else c.meal = null;
      return;
    }
    c.meal.until = w.hour + 0.5;
  }
}

/** lore the scholar has learned, and guilds among the cornerstones, that speed up this building's work */
export function craftBoost(w: World, defId: string) {
  let m = 1;
  for (const [id, l] of Object.entries(LORE_BOOST)) if (l.defs.includes(defId) && w.research?.done.includes(id)) m *= l.mult;
  for (const [id, defs] of Object.entries(GUILD_BOOST)) if (defs.includes(defId) && hasPerk(w, id)) m *= 1.75;
  return m;
}
export const knows = (w: World, id: string) => !!w.research?.done.includes(id);
/** passing event effects on this building's work (a drought, a frozen well) */
export function passing(w: World, defId: string) { let m = 1; for (const e of w.effects ?? []) if (w.hour < e.until && e.defs.includes(defId)) m *= e.mult; return m; }
function addEffect(w: World, id: string, label: string, defs: string[], mult: number, days: number) { (w.effects ??= []).push({ id, label, defs, mult, until: w.hour + days * 24 }); }

/** an hour (or part of one) of practice at a trade: quick from a low start, slowing towards 10, and quicker in a liked trade */
export function practice(c: Colonist, job: JobKind, hours: number) {
  const k = START.skills, s = c.skills[job] ?? 3;
  c.skills[job] = Math.min(10, s + k.rate * hours * Math.max(0, 10 - s) / 5 * (c.likes === job ? k.liked : 1));
}
function workSpeed(w: World, c: Colonist, skill?: JobKind) {
  let s = skill ? START.skills.base + c.skills[skill] * START.skills.perPoint : 1;
  if (has(c, 'lazy')) s *= 0.7;
  if (has(c, 'diligent')) s *= 1.3;
  if (hasPerk(w, 'overtime')) s *= 1.25;
  if (c.mood > 70) s *= 1.1;
  if (c.mood < GRUMBLE) s *= 0.85;
  if (inspired(w, c) === 'speed') s *= 1.5;
  return s;
}

function produce(w: World, dt: number) {
  for (const b of built(w)) {
    const def = bdef(b); if (!def.recipes) continue;
    for (const c of workersAt(w, b.uid)) {
      if (c.activity !== 'working' || !c.goalReached) continue;
      // start a batch: the current recipe if its ingredients are here, else any switched-on one whose are. Its
      // ingredients go in now, and there must be room on the shelf for everything it makes
      if (!b.batch) {
        const cur = currentRecipe(w, b);
        const rec = cur && canStart(b, cur) ? cur : enabledRecipes(b, w).find(r => canStart(b, r));
        if (!rec || sum(b.outbox) + rec.make > OUTBOX_CAP + 1e-9) continue;
        for (const [key, n] of Object.entries(rec.take) as [InputKey, number][]) {
          let need = n;
          for (const x of [...optionsOf(b, key)].sort((p, q) => (b.inbox[q] ?? 0) - (b.inbox[p] ?? 0))) {
            const t = Math.min(b.inbox[x] ?? 0, need); if (t <= 0) continue;
            b.inbox[x] = (b.inbox[x] ?? 0) - t; need -= t; flow(w, `${x}:-${b.def}`, t);
            if (need <= 1e-9) break;
          }
        }
        b.batch = { output: rec.output, make: rec.make, done: 0, rate: recipeRate(rec), indoor: Object.keys(rec.take).length > 0 };
      }
      const bt = b.batch;
      bt.done += bt.rate * workSpeed(w, c, def.job) * dt * b.eff * seasonYield(w, def.id) * (def.id === 'woodcutter' && hasPerk(w, 'lumberGuild') ? 1.5 : 1) * craftBoost(w, def.id) * passing(w, def.id) * (bt.indoor ? rule(START.seasons.indoor, seasonOf(w).season, 1) : 1);
      // the whole batch comes out at the end of its work
      if (bt.done >= bt.make - 1e-9) {
        const extra = inspired(w, c) === 'output' ? 1 : 0;
        b.outbox[bt.output] = (b.outbox[bt.output] ?? 0) + bt.make + extra;
        flow(w, `${bt.output}:+${b.def}`, bt.make + extra);
        b.batch = undefined;
      }
      if (def.job) practice(c, def.job, dt);
      // the occasional workplace mishap, likelier for the unskilled
      if (def.job && nextRand(w) < dt * 0.0025 * (def.job === 'chopping' ? 2 : 1) * (11 - c.skills[def.job]) / 6) {
        const id = def.job === 'chopping' || def.job === 'crafting' ? pick(w, ['thumb', 'splinter', 'ankle']) : pick(w, ['splinter', 'ankle']);
        fallIll(w, c, id); addLog(w, `${first(c)} has a ${c.illness!.name.toLowerCase()} and goes off to lie down.`, 'bad');
      }
    }
  }
  // study at the research desk
  if (w.research?.current) for (const b of desks(w)) for (const c of workersAt(w, b.uid)) if (c.activity === 'working' && c.goalReached) researchHourly(w, b, c, dt);
  // construction, paving, cleaning and errands
  for (const c of alive(w)) {
    if (!c.goalReached) continue;
    if (c.activity === 'errand') {
      const e = w.errands.find(x => x.id === c.errand);
      if (!e) { c.errand = null; continue; }
      let sp = workSpeed(w, c, e.skill);
      if (e.def === 'feud' && has(c, 'sunny')) sp *= 2;
      e.done += sp * dt;
      if (e.done >= e.hours) finishErrand(w, e, true);
      continue;
    }
    if (c.activity === 'building' && c.task?.kind === 'pave') {
      const t = c.task, i = t.y * MAP_SIZE + t.x;
      if (w.paths[i] !== 1) { c.task = null; continue; }
      t.progress += workSpeed(w, c) * dt;
      if (t.progress >= 0.4) {
        if (knows(w, 'roads')) { w.paths[i] = 2; w.version++; }
        else if (w.res.wood >= 1) { w.res.wood -= 1; flow(w, 'wood:-paths', 1); w.paths[i] = 2; w.version++; }
        c.task = null;
      }
    } else if (c.activity === 'building' && c.task?.kind === 'build') {
      const b = buildingByUid(w, c.task.site);
      if (!b) { c.task = null; continue; }
      b.progress += workSpeed(w, c) * dt * rule(START.seasons.build, seasonOf(w).season, 1) * (hasPerk(w, 'barnRaising') ? 2 : 1);
      if (b.progress >= siteWork(b)) completeBuilding(w, b);
    } else if (c.activity === 'cleaning' && c.task?.kind === 'clean') {
      const b = buildingByUid(w, c.task.building);
      if (!b) { c.task = null; continue; }
      b.clean = Math.min(100, b.clean + 30 * dt);
      if (b.clean >= 100) c.task = null;
    }
  }
}

/** are a whole batch's ingredients in the workshop? */
function canStart(b: Building, rec: Recipe) {
  return Object.entries(rec.take).every(([k, n]) => inInbox(b, k as InputKey) >= (n as number) - 1e-9);
}
/** is there work here: a batch under way, or the ingredients for one? */
function canCook(_w: World, b: Building, rec: Recipe) {
  return !!b.batch || canStart(b, rec);
}

function completeBuilding(w: World, b: Building) {
  const def = bdef(b);
  // a building in stages moves on to the next one, with its own materials
  if (def.stages && (b.stage ?? 0) < def.stages.length - 1) {
    b.stage = (b.stage ?? 0) + 1; b.progress = 0; b.delivered = {}; w.version++;
    for (const c of alive(w)) if (c.task?.kind === 'build' && c.task.site === b.uid) c.task = null;
    addLog(w, `${def.name}: ${def.stages[b.stage - 1].label.toLowerCase()} done. Next: ${def.stages[b.stage].label.toLowerCase()}.`, 'good');
    return;
  }
  b.built = true; b.progress = siteWork(b); w.version++; w.stats.built++; w.foremanDue = true;
  for (const c of alive(w)) if (c.task?.kind === 'build' && c.task.site === b.uid) c.task = null;
  addLog(w, pick(w, [`The ${def.name.toLowerCase()} is finished. Only one thumb was hammered.`, `The ${def.name.toLowerCase()} is done, and it is mostly level.`, `Work on the ${def.name.toLowerCase()} is complete. Everyone admires it briefly.`]), 'good');
  if (def.beds) assignBeds(w);
  // a new flower bed can make a nearby apiary busier
  if (def.id === 'flowerbed') for (const a of w.buildings) if (bdef(a).needs === 'flowers') a.eff = efficiencyAt(w, a.def, a.x, a.y, a.rot).eff;
  if (def.slots && w.autoAssignNew) fillSlots(w);
  // research starts once there's somewhere to study: the first desk brings the first offer
  if (def.id === 'desk' && w.research && !w.research.current && !w.decisions.some(d => d.kind === 'research') && researchLeft(w).length) {
    w.decisions.push(researchDecision(w, w.research.done.length ? undefined : START.firstResearch));
  }
  // a finished building replaces any planned path under it
  const f = dims(b);
  for (let x = b.x; x < b.x + f.w; x++) for (let y = b.y; y < b.y + f.h; y++) if (!def.walkable) w.paths[y * MAP_SIZE + x] = 0;
}

/** food people are allowed to eat */
export function edibleTotal(w: World) { return [...RAW_FOODS, ...MEALS].filter(r => !w.forbidden.includes(r)).reduce((n, r) => n + w.res[r], 0); }
function startMeal(w: World, c: Colonist) {
  // the table and the larder that make the shortest trip, so a second dining hall by the workshops gets used
  const free = built(w).filter(b => bdef(b).seats && alive(w).filter(o => o.meal?.at === b.uid).length < (bdef(b).seats ?? 0));
  let best: { at: number | null; from: number; trip: number } | null = null;
  for (const hall of free.length ? free : [undefined]) {
    c.meal = { at: hall?.uid ?? null, until: 0, from: null, got: null };
    const src = mealSource(w, c); if (!src) continue;
    const trip = dist(spotOf(src), c) + (hall ? dist(spotOf(src), spotOf(hall)) : 0);
    if (!best || trip < best.trip) best = { at: hall?.uid ?? null, from: src.uid, trip };
  }
  if (!best) { c.meal = null; return; }
  c.meal = { at: best.at, until: 0, from: best.from, got: null };
  // the bedridden get a bowl brought to them
  if (bedridden(c)) {
    c.meal.at = null;
    if (grabMeal(w, c, buildingByUid(w, c.meal.from))) c.meal.until = w.hour + 0.5; else c.meal = null;
  }
}
/** the storage to fetch a meal from: any with cooked food first, then any with allowed raw food; shortest trip to the table */
function mealSource(w: World, c: Colonist): Building | undefined {
  const hall = buildingByUid(w, c.meal?.at ?? null);
  const ok = (rs: ResourceId[]) => storages(w).filter(b => rs.some(r => !w.forbidden.includes(r) && (b.stock[r] ?? 0) >= 1));
  const trip = (b: Building) => dist(spotOf(b), c) + (hall ? dist(spotOf(b), spotOf(hall)) : 0);
  // nothing in storage: grab it straight out of a forager's basket or the kitchen's pot
  const baskets = (rs: ResourceId[]) => built(w).filter(b => !bdef(b).storage && rs.some(r => !w.forbidden.includes(r) && (b.outbox[r] ?? 0) >= 1));
  const pool = ok(MEALS).length ? ok(MEALS) : ok(RAW_FOODS).length ? ok(RAW_FOODS) : baskets(MEALS).length ? baskets(MEALS) : baskets(RAW_FOODS);
  return pool.sort((a, b) => trip(a) - trip(b))[0];
}
/** pick up the best allowed food at a storage; false if there was none */
function grabMeal(w: World, c: Colonist, b: Building | undefined) {
  if (b && !bdef(b).storage) {
    const r = mealOrder(c).find(x => !w.forbidden.includes(x) && (b.outbox[x] ?? 0) >= 1) ?? RAW_FOODS.find(x => !w.forbidden.includes(x) && (b.outbox[x] ?? 0) >= 1);
    if (!r) return false;
    b.outbox[r] = (b.outbox[r] ?? 0) - 1; c.meal!.got = r; flow(w, `${r}:-eaten`, 1);
    return true;
  }
  const has = (r: ResourceId) => !w.forbidden.includes(r) && (b ? (b.stock[r] ?? 0) >= 1 : w.res[r] >= 1);
  const r = mealOrder(c).find(has) ?? [...RAW_FOODS].sort((p, q) => (b ? (b.stock[q] ?? 0) - (b.stock[p] ?? 0) : w.res[q] - w.res[p])).find(has);
  if (!r) return false;
  takeOut(w, b, r, 1); c.meal!.got = r; flow(w, `${r}:-eaten`, 1);
  return true;
}
function finishMeal(w: World, c: Colonist) {
  const hall = buildingByUid(w, c.meal?.at ?? null);
  const got = c.meal?.got ?? null;
  c.meal = null;
  if (!got) return;
  const meal = MEALS.includes(got) ? got : undefined;
  c.lastMeal = { cooked: !!meal, table: !!(hall && bdef(hall).seats) && !bedridden(c), loved: !!meal && taste(c, meal) > 0, tier: meal ? TIER[meal] ?? 'plain' : undefined };
  (c.ate ??= []).push({ r: got, h: w.hour }); if (c.ate.length > 10) c.ate.shift();
  const bonus = (has(c, 'glutton') ? 4 : 0) + (hasPerk(w, 'communalPot') ? 5 : 0);
  if (meal) {
    c.hunger = 100; w.stats.mealsEaten++;
    const v = (MEAL_MOOD[meal] ?? 5) + bonus;
    const label = ({ honeycake: 'Ate a honey cake', supper: 'Ate a ploughman\u2019s supper', fishpie: 'Ate fish pie', pie: 'Ate fruit pie', hotpot: 'Ate a hearty hotpot', smokedFish: 'Ate smoked fish', driedMushrooms: 'Chewed dried mushrooms', stew: 'Ate a hot stew', bread: 'Ate fresh bread', harvest: 'Ate a harvest supper' } as Partial<Record<ResourceId, string>>)[meal] ?? `Ate ${goodName(meal)}`;
    addMemory(w, c, 'meal', label, v, 14);
    tasteMemory(w, c, meal);
    if (TIER[meal] === 'good' || TIER[meal] === 'quality') c.goodMealAt = w.hour;
  } else {
    const raw = got;
    c.hunger = 85;
    if (seasonOf(w).season === 'spring' && FRESH.includes(raw)) addMemory(w, c, 'meal', `Fresh spring ${raw}`, has(c, 'picky') ? -2 : 1, 14);
    else addMemory(w, c, 'meal', `Ate raw ${raw}`, (has(c, 'picky') ? -8 : -3) - (hasPerk(w, 'communalPot') ? 3 : 0), 14);
    w.ateRaw = true;
    if (nextRand(w) < 0.02) { fallIll(w, c, 'tummy'); addLog(w, `${first(c)} ate some questionable ${raw} and now has a bad tummy.`, 'bad'); }
  }
  if (bedridden(c)) return; // fed in bed
  if (hall && bdef(hall).seats) {
    hall.clean = Math.max(0, hall.clean - 2.5);
    if (hall.clean >= 70) addMemory(w, c, 'table', 'Ate in a spotless dining hall', 4, 14);
    else if (hall.clean < 30) addMemory(w, c, 'table', 'Ate in a filthy dining hall', -3, 14);
    else addMemory(w, c, 'table', 'Ate at a proper table', 2, 14);
  } else { addMemory(w, c, 'table', 'Ate without a table', -4, 14); w.ateOffTable = true; }
}

const INSULTS = [
  '{a} told {b} their stew "tasted like a boot".',
  '{a} said {b} walks "like a startled heron".',
  '{a} loudly wondered whether {b} had ever bathed.',
  '{a} called {b}’s singing "a crime against the forest".',
  '{a} told {b} that nobody likes their hat.',
  '{a} corrected {b}’s pronunciation of "scone". Again.',
];
const BREAKUP_REASONS = ['a disagreement about soup', 'who let the hearth go out', 'a poem that rhymed "love" with "turnip"', 'snoring', 'the correct way to hold a spoon', 'an incident involving a goat', 'whose turn it was to fetch water'];

/** mutual opinion two singles need before sparks can fly */
const ROMANCE_AT = 25;
function socialHour(w: World) {
  const groups = new Map<number, Colonist[]>();
  for (const c of alive(w)) {
    if (!['leisure', 'working', 'building', 'eating'].includes(c.activity) || c.place == null || !c.goalReached) continue;
    const g = groups.get(c.place) ?? []; g.push(c); groups.set(c.place, g);
  }
  for (const [uid, group] of groups) {
    const b = buildingByUid(w, uid)!;
    const evening = hourOfDay(w) >= 18;
    if (group.length < 2) continue;
    const tavernBoost = b.def === 'tavern' ? 2 : 1;
    for (const c of group) {
      if (evening) c.hadCompany = true;
      // people drift towards the company they already enjoy, and away from people they can't stand
      const others = group.filter(o => o.id !== c.id);
      const weight = (o: Colonist) => { const op = opinion(w, c.id, o.id); return op < -20 ? 0.3 : 1 + Math.max(0, op) / 12; };
      let roll = nextRand(w) * others.reduce((n, o) => n + weight(o), 0), other = others[others.length - 1];
      for (const o of others) { roll -= weight(o); if (roll <= 0) { other = o; break; } }
      if (!evening) {
        if (has(other, 'grumbler')) { if (!hasPerk(w, 'earplugs')) changeOpinion(w, c, other, -1.5); }
        else changeOpinion(w, c, other, 0.6);
        continue;
      }
      if (has(other, 'hummer') && !hasPerk(w, 'earplugs')) changeOpinion(w, c, other, -1.2);
      let insultChance = 0.05 + (has(c, 'grumbler') ? 0.12 : 0) + (opinion(w, c.id, other.id) < -20 ? 0.1 : 0);
      if (hasPerk(w, 'gossipBan')) insultChance = 0;
      if (nextRand(w) < insultChance) {
        changeOpinion(w, other, c, -rint(w, 8, 14));
        changeOpinion(w, c, other, -2);
        addMemory(w, other, `insult${c.id}`, `Insulted by ${first(c)}`, -4, 12);
        if (nextRand(w) < 0.35) addLog(w, pick(w, INSULTS).replace('{a}', first(c)).replace('{b}', first(other)), 'bad');
      } else {
        const gain = (2 + nextRand(w) * 3) * tavernBoost * (has(c, 'butterfly') ? 1.5 : 1) * (has(c, 'loner') ? 0.6 : 1);
        changeOpinion(w, c, other, gain);
        // a good chat warms both sides, a little less for the one who was talked at
        if (!has(other, 'loner')) changeOpinion(w, other, c, gain * 0.5);
      }
      if (c.partner == null && other.partner == null && c.id < other.id
        && opinion(w, c.id, other.id) > ROMANCE_AT && opinion(w, other.id, c.id) > ROMANCE_AT) {
        const chance = 0.12 * (has(c, 'romantic') ? 2.5 : 1) * (has(other, 'romantic') ? 2.5 : 1) * (hasPerk(w, 'matchmaker') ? 3 : 1);
        if (nextRand(w) < chance) {
          c.partner = other.id; other.partner = c.id; w.stats.couples++;
          addMemory(w, c, 'love', `Fell for ${first(other)}`, 10, 72);
          addMemory(w, other, 'love', `Fell for ${first(c)}`, 10, 72);
          addLog(w, `${first(c)} and ${first(other)} are now an item. Everyone pretends to be surprised.`, 'love');
          assignBeds(w);
        }
      }
    }
  }
}

function dailyRelationships(w: World) {
  for (const c of alive(w)) {
    const p = colonistById(w, c.partner);
    if (!p || c.id > p.id) continue;
    const minOp = Math.min(opinion(w, c.id, p.id), opinion(w, p.id, c.id));
    let chance = minOp < 15 ? 0.5 : 0.03;
    if (has(c, 'drama') || has(p, 'drama')) chance *= 2;
    if (hasPerk(w, 'matchmaker')) chance *= 0.3;
    if (nextRand(w) < chance) {
      c.partner = null; p.partner = null; w.stats.breakups++;
      for (const [x, y] of [[c, p], [p, c]] as const) {
        addMemory(w, x, 'breakup', `Broke up with ${first(y)}`, has(x, 'romantic') ? -24 : -12, 72);
        x.memories = x.memories.filter(m => m.key !== 'love');
        changeOpinion(w, x, y, -30);
      }
      addLog(w, `${first(c)} and ${first(p)} broke up over ${pick(w, BREAKUP_REASONS)}.`, 'bad');
    }
  }
}

const SWEET: ResourceId[] = ['pie', 'honeycake'];
/** is this want of theirs met right now? */
export function wantMet(w: World, c: Colonist, id: WantId): boolean {
  switch (id) {
    case 'sweetTooth': return (c.ate ?? []).some(a => a.h >= w.hour - 72 && SWEET.includes(a.r));
    case 'gourmand': return mealKinds(w, c, 120) >= 3;
    // 3 of the last 4 evenings, counting tonight once it's had
    case 'tippler': return (c.drankOn ?? []).filter(x => x >= day(w) - 3).length >= 3;
    case 'bather': return hasBuilt(w, 'bathhouse') && onHand(w, 'wood') > 0;
    case 'musicLover': return hasBuilt(w, 'stage');
    case 'greenThumb': { const home = buildingByUid(w, c.bed); if (!home) return false; const h = spotOf(home); return built(w).some(b => (b.def === 'flowerbed' || b.def === 'herbgarden') && dist(spotOf(b), h) <= 5); }
    case 'homebody': { const home = buildingByUid(w, c.bed); return !!home && bdef(home).bedQuality === 'cozy'; }
    case 'outdoorsy': { const r = workSince(w, c, 48); return r.length >= 6 && r.filter(k => OUTDOOR.includes(k)).length >= r.length * 0.6; }
    case 'restless': return new Set(workSince(w, c, 72).filter(k => k !== 'hauling')).size >= 3;
    case 'aboveHauling': return workSince(w, c, 48).filter(k => k === 'hauling').length <= 1;
    case 'workBuddy': return (c.withFriendAt ?? -1e9) >= w.hour - 24;
  }
}
const OUTDOOR: string[] = ['chopping', 'foraging', 'fishing', 'building'];
/** the kinds of work they did in each working hour of the last few hours */
const workSince = (w: World, c: Colonist, hours: number) => (c.worked ?? []).filter(x => x.h > w.hour - hours).map(x => x.k);
/** once an hour in the working day: note what everyone is doing, and who's working beside a friend */
function logWork(w: World) {
  const [wake, dusk] = workHours(w), h = hourOfDay(w);
  if (h < wake || h >= dusk) return;
  for (const c of alive(w)) {
    let k: JobKind | 'building' | 'hauling' | null = null;
    const job = buildingByUid(w, c.job);
    if (job && c.activity === 'working' && bdef(job).job) {
      k = bdef(job).job!;
      if (workersAt(w, job.uid).some(o => o.id !== c.id && opinion(w, c.id, o.id) > 25)) c.withFriendAt = w.hour;
    } else if (c.task) k = c.task.kind === 'build' || c.task.kind === 'deliver' || c.task.kind === 'pave' ? 'building' : 'hauling';
    if (!k) continue;
    (c.worked ??= []).push({ h: Math.floor(w.hour), k });
    c.worked = c.worked.filter(x => x.h > w.hour - 72);
  }
}
/** could the colony meet this want for a newcomer, with what it has now? */
export function wantSupported(w: World, id: WantId): boolean {
  const has = (d: string) => built(w).some(b => b.def === d);
  switch (id) {
    case 'sweetTooth': return SWEET.some(r => w.res[r] >= 1) || ['bakery', 'cookhouse', 'pieoven'].some(has);
    case 'gourmand': return MEALS.filter(r => w.res[r] >= 1).length >= 3;
    case 'tippler': return has('tavern') && drinkTotal(w) >= 3;
    case 'bather': return has('bathhouse');
    case 'musicLover': return has('stage');
    case 'greenThumb': return has('flowerbed') || has('herbgarden');
    case 'homebody': return has('cottage');
    // met through the work grid and who works where: always within reach
    case 'outdoorsy': case 'restless': case 'aboveHauling': return true;
    case 'workBuddy': return built(w).some(b => (bdef(b).slots ?? 0) >= 2);
  }
}
/** what a want needs that the colony lacks, in a few words ("a stage", "3 kinds of meal") */
export function wantGap(w: World, id: WantId): string {
  switch (id) {
    case 'sweetTooth': return 'a bakery, cookhouse or pie oven';
    case 'gourmand': return '3 kinds of meal';
    case 'tippler': return built(w).some(b => b.def === 'tavern') ? 'drinks in store' : 'a tavern';
    case 'bather': return 'a bathhouse';
    case 'musicLover': return 'a bard\u2019s stage';
    case 'greenThumb': return 'a flower bed';
    case 'homebody': return 'a cottage';
    case 'outdoorsy': return 'outdoor work first in their grid';
    case 'restless': return 'three kinds of work in their grid';
    case 'aboveHauling': return 'enough work that they never haul';
    case 'workBuddy': return 'a friend at the same workplace';
  }
}
/** what an unmet want costs at the town's standing: people come to expect more */
export const wantPenalty = (w: World) => START.wants.unmet[Math.min(START.wants.unmet.length - 1, standingOf(w))];
/**
 * A colonist's comforts (Cody, 2026-11-25): a colony that meets its people's needs feels the frontier less. Each comfort
 * met eases the strain they feel by START.comforts.ease (10%), five in all, so at most half. Food keeps people alive;
 * comforts are the nice-to-haves: a cosy home, fun, a drink, a good meal, warmth in winter.
 */
export function comfortsOf(w: World, c: Colonist): { key: string; label: string; met: boolean }[] {
  const bed = buildingByUid(w, c.bed);
  const winter = seasonOf(w).season === 'winter';
  return [
    { key: 'home', label: 'a cosy cottage', met: !!bed && bdef(bed).bedQuality === 'cozy' },
    { key: 'fun', label: 'fun this week', met: c.fun >= 50 },
    { key: 'drink', label: 'a drink this week', met: (c.drankOn ?? []).some(d => d >= day(w) - 6) },
    { key: 'meal', label: START.core.comforts.mealDays > 1 ? 'a good meal lately' : 'a good meal today', met: c.goodMealAt != null && w.hour - c.goodMealAt <= 24 * START.core.comforts.mealDays },
    { key: 'warm', label: winter ? 'a warm home' : 'fair weather', met: winter ? !!bed && !c.cold : true },
  ];
}
/**
 * What the frontier takes off a colonist's mood: strain (when the game has it), or the frontier's wear (START.core.wear),
 * which grows with the town's standing. Each comfort met takes a share off; stoics feel half.
 */
export function frontierWear(w: World, c: Colonist): number {
  const met = comfortsOf(w, c).filter(k => k.met).length, stoic = has(c, 'stoic') ? 0.5 : 1;
  if (START.core.strain) return w.strain * stoic * (1 - START.comforts.ease * met);
  const wear = START.core.wear;
  if (!wear.on) return 0;
  return (wear.byStanding[Math.min(wear.byStanding.length - 1, standingOf(w))] ?? 0) * stoic * Math.max(0, 1 - wear.perComfort * met);
}
function computeThoughts(w: World, c: Colonist): Thought[] {
  const t: Thought[] = [];
  const add = (label: string, value: number) => { if (value !== 0) t.push({ label, value: Math.round(value * 10) / 10 }); };
  if (c.hunger <= 0) add('Starving', -18); else if (c.hunger < 25) add('Hungry', -6);
  if (c.illness) add(`Sick: ${c.illness.name.toLowerCase()}`, -(3 + c.illness.severity / 15));
  if (c.illness && c.activity === 'sick' && c.place != null && bdef(buildingByUid(w, c.place)!).patients) add('Being looked after at the clinic', 3);
  const bed = buildingByUid(w, c.bed);
  if (!bed) add('Sleeping on the ground', -7);
  else if (bdef(bed).bedQuality === 'cozy') add('Sleeps in a cozy cottage', 5);
  // a growing town expects better than a shack
  else if (standingOf(w) >= 1) add(standingOf(w) >= 2 ? 'A village, and I\u2019m still in a shack' : 'Still in a shack', standingOf(w) >= 2 ? -2 : -1);
  if (w.hearthCold && hourOfDay(w) >= 18) add('The hearth went cold', -3);
  // grumbling is catching: someone very unhappy at home or at work drags the rest down
  const near = alive(w).filter(o => o.id !== c.id && o.mood < GRUMBLE && ((c.bed != null && o.bed === c.bed) || (c.job != null && o.job === c.job)));
  for (const o of near.slice(0, 2)) add(`${first(o)}\u2019s grumbling`, -2);
  if (c.cold) add(hasCoat(c) ? 'Cold, but bundled in a warm coat' : bed ? 'A cold home: no wood for the fire' : 'Freezing out in the open', (bed ? -6 : -8) * (hasCoat(c) ? CLOTHING.coldMoodMultiplier : 1));
  if (has(c, 'vain') && (!bed || bdef(bed).bedQuality !== 'cozy')) add('Vain: deserves a cottage', -5);
  const job = buildingByUid(w, c.job);
  if (job) {
    const kind = bdef(job).job!;
    if (kind === c.likes) add(`Loves ${JOB_NAMES[kind]}`, 5);
    if (kind === c.dislikes) add(`Hates ${JOB_NAMES[kind]}`, -6);
    const co = workersAt(w, job.uid).filter(o => o.id !== c.id);
    for (const o of co) {
      if (has(o, 'grumbler') && !hasPerk(w, 'earplugs')) add(`${first(o)} won’t stop complaining`, -3);
      if (has(o, 'sunny')) add(`${first(o)} is a ray of sunshine`, 2);
      if (opinion(w, c.id, o.id) < -30) add(`Has to work with ${first(o)}`, -6);
    }
    if (has(c, 'loner') && co.length) add('Loner: crowded workplace', -4);
  }
  const partner = colonistById(w, c.partner);
  if (partner && !partner.left) add(`In love with ${first(partner)}`, 6);
  if (c.fun < 25) add('Bored', -6); else if (c.fun > 70) add('Entertained', 4);
  if (has(c, 'butterfly') && !c.hadCompanyLastNight) add('Lonely evening', -6);
  if (has(c, 'sunny')) add('Sunny disposition', 5);
  if (has(c, 'lazy')) add('Doesn’t work too hard', 3);
  if (has(c, 'tippler') && drinkableTotal(w) < 1) add('Nothing to drink in the stores', -4);
  if (hasBuilt(w, 'bathhouse') && w.res.wood > 0) add('Feeling fresh from the bathhouse', has(c, 'grumbler') ? 5 : 3);
  if (hasPerk(w, 'saintsDay')) add("Saint Pomfrey's blessing", 6);
  if (hasPerk(w, 'overtime')) add('The overtime bell', -3);
  if (hasPerk(w, 'gossipBan')) add('Not allowed to gossip', -1);
  if (hasPerk(w, 'rentCollector')) add('The rent collector', -2);
  if (hasPerk(w, 'barnRaising')) add('All that hammering', -2);
  if (c.beauty >= 5) add('Beautiful surroundings', 5);
  else if (c.beauty >= 2) add('Pleasant surroundings', 2);
  else if (c.beauty <= -1.2) add('Ugly surroundings', -3);
  // comforts shield against the frontier (claude/mumblewood-mood-boost.md): each one met eases the strain felt by 10%
  const strain = frontierWear(w, c);
  if (strain >= 1) add('The frontier wears on me', -strain);
  if (START.wants.on) for (const id of c.wants ?? []) { const d = WANT_BY_ID[id]; if (wantMet(w, c, id)) add(d.met, START.wants.met); else add(d.unmet, -wantPenalty(w)); }
  for (const m of c.memories) add(m.label, m.value);
  return t.sort((a, b) => a.value - b.value);
}

// ---------- Standing ----------
/**
 * The town's standing rises with each charter: camp, settlement, village. People come to expect more: an unmet want
 * costs more (see wantPenalty), and a shack stops feeling like enough. Every need shows up only as a line on someone's
 * mood; there's no separate comfort score.
 */
export const NEED_KEYS = ['shelter', 'food', 'fire', 'meals', 'variety', 'health', 'evenings', 'surroundings', 'fresh', 'drink', 'warmth'] as const;
/** kinds of need, for pointing the player at what meets them (see ui/needs.ts) */
export type NeedKey = typeof NEED_KEYS[number];
export const STANDINGS = ['Camp', 'Settlement', 'Village'] as const;
/** 0 camp, 1 settlement, 2 village: one step per charter granted */
export const standingOf = (w: World) => Math.min(STANDINGS.length - 1, w.chartersDone.length);
/** raw foods that count as fresh in spring */
const FRESH: ResourceId[] = ['berries', 'apples', 'fish'];
/** distinct meals eaten in the last few hours */
const mealKinds = (w: World, c: Colonist, hours: number) => new Set((c.ate ?? []).filter(a => a.h >= w.hour - hours && MEALS.includes(a.r)).map(a => a.r)).size;
/** strain rise per day at the colony's current size and day (before boons) */
export function strainPerDay(w: World) {
  const d = day(w) - 1 + (hourOfDay(w) - 6) / 24;
  return START.strain.rate * Math.sqrt(alive(w).length) * (1 + Math.max(0, d) / START.strain.rampDays) * (hasPerk(w, 'ironWill') ? 0.65 : 1) * (hasPerk(w, 'openRoad') ? 1.1 : 1) * (hasPerk(w, 'crownsFavour') ? 1.15 : 1);
}

/** what happened in the last 24 hours, from the running flow totals */
export function lastDay(w: World): Record<string, number> {
  const log = w.flowLog ?? [];
  const then = log.length ? log[0] : {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(w.flows)) { const d = v - (then[k] ?? 0); if (Math.abs(d) > 1e-6) out[k] = d; }
  return out;
}
/** hours the last-day figures cover (less than 24 early in a run) */
export const lastDayHours = (w: World) => Math.max(1, Math.min(24, (w.flowLog ?? []).length));
// ---------- Seasons ----------
/** the hours work starts and stops today */
export const workHours = (w: World) => START.seasons.work[seasonOf(w).season];
/** how much a building turns out this season, against normal */
/** a building's yield in a season, before a harsher later winter: 1 when the season doesn't touch it */
export const yieldIn = (defId: string, season: Season) => rule(START.seasons.yield[defId] ?? {}, season, 1);
export const seasonYield = (w: World, defId: string) => {
  const t = START.seasons.yield[defId]; if (!t) return 1;
  const s = seasonOf(w), y = rule(t, s.season, 1);
  return s.season === 'winter' && s.winter >= 2 ? y * START.seasons.harshYield : y;
};
/**
 * What a sensible colony puts by for winter: food and wood to get everyone through most of it (what's still gathered
 * covers the rest). Ramps up through late summer and autumn; in winter, what's left of it. Zero the rest of the year.
 */
export function winterStores(w: World): { food: number; wood: number } {
  const s = seasonOf(w), n = START.seasons.days, p = START.seasons.prep;
  const ramp = s.season === 'winter' ? (n - s.dayOf + 1) / n : Math.max(0, Math.min(1, (p.from - s.toWinter) / Math.max(1, p.from - p.full)));
  if (ramp <= 0) return { food: 0, wood: 0 };
  const pop = alive(w).length;
  const harsh = s.season === 'winter' ? s.winter >= 2 : s.winter >= 1;
  return { food: Math.round(pop * 1.3 * n * p.share * ramp), wood: Math.round((homeFuelPerDay(w, harsh) * n * p.fuel + 15) * ramp) };
}
/** wood a home burns a day this season (0 outside winter) */
export function homeFuel(w: World, defId: string) {
  const s = seasonOf(w); const base = START.seasons.homeFuel[defId] ?? 0;
  return s.season !== 'winter' ? 0 : base * (s.winter >= 2 ? START.seasons.harsh : 1) * (hasPerk(w, 'hearthkeepers') ? 0.5 : 1);
}
/** wood the lived-in homes alone will burn in a full winter day (not the hearth, which burns all year) */
export function homeFuelPerDay(w: World, harsh = seasonOf(w).winter >= 1) {
  const homes = built(w).filter(b => bdef(b).beds && alive(w).some(c => c.bed === b.uid));
  return homes.reduce((n, b) => n + (START.seasons.homeFuel[b.def] ?? 0), 0) * (harsh ? START.seasons.harsh : 1) * (hasPerk(w, 'hearthkeepers') ? 0.5 : 1);
}
/** wood every lived-in home will burn in a full winter day, now or in the coming winter */
export function winterFuelPerDay(w: World, harsh = seasonOf(w).winter >= 1) {
  const homes = built(w).filter(b => bdef(b).beds && alive(w).some(c => c.bed === b.uid));
  const hb = START.hearth, pop = alive(w).length;
  const hearth = 12 * Math.min(1, hb.base + hb.perPerson * pop) * (START.seasons.hearth.winter ?? 1) * (hasPerk(w, 'warmHearth') ? 0 : 1);
  return homes.reduce((n, b) => n + (START.seasons.homeFuel[b.def] ?? 0), 0) * (harsh ? START.seasons.harsh : 1) + hearth;
}
/** in winter, homes burn wood; anyone without a bed, or in a home whose fire is out, is cold */
function heatHomes(w: World) {
  const winter = seasonOf(w).season === 'winter';
  const heated = new Set<number>();
  if (winter) for (const b of built(w)) {
    if (!bdef(b).beds || !alive(w).some(c => c.bed === b.uid)) continue;
    const need = homeFuel(w, b.def) / 24;
    if (onHand(w, 'wood') >= need) { useUp(w, 'wood', need, 'homes'); heated.add(b.uid); }
  }
  for (const c of alive(w)) c.cold = winter && (c.bed == null || !heated.has(c.bed));
}
/** the morning news: a new season, the harvest home when winter comes, winter chills */
function seasonDawn(w: World) {
  const s = seasonOf(w), sc = START.seasons;
  if (s.dayOf === 1 && day(w) > 1) {
    const lines: Record<string, string> = {
      spring: 'Spring. The snow goes, the mud arrives, and the fish are running. Travellers will be on the road again.',
      summer: 'Summer. Long days, ripe berries, and everyone wants a cold drink.',
      autumn: `Autumn. The harvest is in, food spoils faster, and winter is ${sc.days} days off. Lay in wood before the snow.`,
      winter: s.winter >= 2 ? 'Winter, and a harder one than last. The fields and orchards sleep, foraging is thin, every home burns wood, and the cold gets into people.' : 'Winter. The fields and orchards sleep, foraging is thin, every home burns wood, and the cold gets into people.',
    };
    addLog(w, lines[s.season], s.season === 'winter' ? 'bad' : 'neutral');
    collectRent(w);
    offerCornerstone(w, 'season');
    if (s.season === 'winter') {
    }
  }
  if (s.season === 'winter') {
    for (const c of alive(w)) if (!c.illness && nextRand(w) < chillChance(w, c)) {
      fallIll(w, c, 'chill'); addLog(w, `${first(c)} woke up with a winter chill.`, 'bad');
    }
  }
}

export const hasCoat = (c: Colonist) => (c.coatHours ?? 0) > 0 && c.coatStoredAt == null;
export function chillChance(w: World, c: Colonist) {
  const s = seasonOf(w), sc = START.seasons;
  return (c.cold ? sc.chill.cold : sc.chill.warm) * (s.winter >= 2 ? sc.harsh : 1) * (hasCoat(c) ? CLOTHING.chillRiskMultiplier : 1);
}

function hourly(w: World) {
  for (const c of alive(w)) if (hasCoat(c)) {
    c.coatHours = Math.max(0, c.coatHours! - 1);
    if (!c.coatHours) { addLog(w, `${first(c)}'s coat has worn out. A replacement can be collected from storage.`); flow(w, 'coats:-wornOut', 1); }
  }
  (w.flowLog ??= []).push({ ...w.flows }); if (w.flowLog.length > 24) w.flowLog.shift();
  caravanHour(w);
  storyHour(w);
  for (const b of w.buildings) if (!b.built && (b.def === 'hall' || b.def === 'pavilion')) b.headcount = finaleHeadcount(w);
  tradeHour(w);
  logWork(w);
  const h = Math.round(hourOfDay(w)) % 24;
  const pop = alive(w).length;
  const d = day(w) - 1 + (hourOfDay(w) - 6) / 24;
  const sc = START;
  // strain builds up with the colony's size and the run's length, faster when people's needs go unmet and slower when
  // they're met; relief (charters) brings it back down
  addStrain(w, strainPerDay(w) / 24);
  if (w.patience != null && w.status === 'playing') movePatience(w, -patiencePerDay(w) / 24, 'waiting');
  if (w.charter) w.charterHours++;
  void sc; void d; void pop;

  if (h >= 18 || h < 6) {
    const hb = sc.hearth;
    const burn = (hasPerk(w, 'warmHearth') ? 0 : 1) * Math.min(1, hb.base + hb.perPerson * pop) * rule(sc.seasons.hearth, seasonOf(w).season, 1);
    if (onHand(w, 'wood') >= burn) { useUp(w, 'wood', burn, 'hearth'); w.hearthCold = false; }
    else { everyone(w, 'cold', 'The hearth went cold', -5, 12); w.hearthCold = true; }
  }
  if (hasBuilt(w, 'bathhouse') && h >= 6 && h < 18) useUp(w, 'wood', 0.4, 'bathhouse');
  // food spoils unless it sits somewhere that keeps it fresh (a storehouse)
  const rot = (START.body.spoilPerDay / 24) * rule(sc.seasons.spoil, seasonOf(w).season, 1) * (hasPerk(w, 'rootCellars') && seasonOf(w).season === 'winter' ? 0 : 1) * (knows(w, 'preserving') ? 0.5 : 1);
  for (const r of FOODS) {
    if (r === 'smokedFish' && knows(w, 'salting')) continue;
    let fresh = 0;
    for (const b of storages(w)) if (bdef(b).keepsFresh) fresh += b.stock[r] ?? 0;
    const exposed = Math.max(0, w.res[r] - fresh);
    const rotting = (w.rot ??= {});
    rotting[r] = exposed > 0 ? (rotting[r] ?? 0) + exposed * rot * (r === 'fish' && knows(w, 'salting') ? 1 / 3 : 1) : 0;
    // whole ones are thrown out, from the open stores holding the most
    let gone = Math.min(Math.floor(rotting[r]! + 1e-9), Math.floor(exposed + 1e-9));
    if (gone > 0) {
      rotting[r]! -= gone; w.res[r] -= gone; flow(w, `${r}:-spoiled`, gone);
      for (const b of storages(w).filter(b => !bdef(b).keepsFresh).sort((a, z) => (z.stock[r] ?? 0) - (a.stock[r] ?? 0))) {
        const t = Math.min(b.stock[r] ?? 0, gone); b.stock[r] = (b.stock[r] ?? 0) - t; gone -= t; if (gone <= 0) break;
      }
    }
  }
  heatHomes(w);
  const stage = hasBuilt(w, 'stage');

  if (h === 18) for (const c of alive(w)) { c.hadCompanyLastNight = c.hadCompany; c.hadCompany = false; c.drankTonight = false; }

  for (const c of alive(w)) {
    if (c.activity !== 'sleeping') {
      c.hunger -= (100 / START.body.hungerHours) * (has(c, 'glutton') ? 1.6 : 1) * (hasPerk(w, 'rations') ? 0.7 : 1);
      c.fun -= 2;
      // a job you love is a little fun in itself; the real lifting still happens at the tavern and the stage
      const jb = c.activity === 'working' ? buildingByUid(w, c.job) : undefined;
      if (jb && bdef(jb).job === c.likes) c.fun += 1.5;
    } else c.hunger -= 1.2;
    c.hunger = Math.max(0, c.hunger);
    c.starvingHours = c.hunger <= 0 ? c.starvingHours + 1 : 0;
    if (c.starvingHours === 24) addLog(w, `${first(c)} is starving. Get food into storage.`, 'bad');
    if (c.starvingHours >= 48) { die(w, c, 'hunger'); continue; }
    if (c.hunger < START.body.eatBelow && !c.meal && !c.carrying && c.activity !== 'sleeping') startMeal(w, c);
    if (c.activity === 'leisure' || c.activity === 'sulking' || c.activity === 'idle') {
      const tavern=buildingByUid(w,c.place);
      const atTavern=tavern?.built && tavern.def==='tavern';
      // with drinks near (START.core.comforts), anyone at leisure in the evening has their one drink wherever they are; the
      // tavern's own fun stays the tavern's
      const anywhere = !atTavern && START.core.comforts.drinkAnywhere && h >= 18;
      // One paid serving per evening; later hours are ordinary social time.
      const serving=knows(w,'cellaring')?0.2:0.3;
      if ((atTavern || anywhere) && !c.drankTonight && drinkableTotal(w) + 1e-8 >= serving) {
        const r = takeDrink(w, serving, 'drunk', c); c.fun += atTavern ? 18 : 9;
        if (r) {
          c.drankTonight = true;
          const d = day(w); c.drankOn = [...(c.drankOn ?? []).filter(x => x >= d - 6 && x !== d), d];
          addMemory(w, c, 'ale', `Drank ${goodName(r)}${atTavern ? ' at the tavern' : ' by the fire'}`, (DRINK_MOOD[r] ?? 6) + (has(c, 'tippler') ? 4 : 0) + (knows(w, 'cellaring') ? 2 : 0), 14);
          tasteMemory(w, c, r, 'tasteDrink');
        }
      } else c.fun += (c.activity === 'idle' ? 3 : 9) + (stage && h >= 18 ? 5 : 0) + (hasPerk(w, 'warmHearth') ? 1 : 0);
      if (c.activity === 'leisure' && hasPerk(w, 'warmHearth')) addMemory(w, c, 'hearthWarm', 'Warm evening by the hearth', 2, 6);
    }
    c.fun = Math.max(0, Math.min(100, c.fun));
    if (c.activity !== 'sleeping') c.beauty = c.beauty * 0.85 + beautyAt(w, c.x, c.y) * 0.15;
    c.memories = c.memories.filter(m => m.until > w.hour);
    c.thoughts = computeThoughts(w, c);
    c.moodTarget = Math.max(0, Math.min(100, 50 + c.thoughts.reduce((s, x) => s + x.value, 0)));
    c.mood += Math.max(-6, Math.min(10, c.moodTarget - c.mood));

    moodLadder(w, c);
  }
  // employed colonists finishing the workday drop unstarted tasks
  if (h === 18) for (const c of alive(w)) if (c.task && !c.carrying) c.task = null;

  illnessHourly(w);
  errandHourly(w);
  // eating raw food now and then upsets a stomach
  socialHour(w);
  if (h === 6) dailyRelationships(w);
  if (h === 18 && w.feast?.called) runFeast(w);
  // the Hearth songs boon: an open, staffed tavern eases strain each evening
  if (h === 21 && hasPerk(w, 'hearthSongs') && built(w).some(b => b.def === 'tavern' && workersAt(w, b.uid).length > 0)) w.strain = Math.max(0, w.strain - 1);
  checkCharter(w);
  w.ateOffTable = false; w.ateRaw = false;
  if (h === 6) dawn(w);
  // the first charter comes on the morning of day 2
  if (!w.charterOffered && day(w) >= sc.firstCharterDay && h >= 6) {
    w.charterOffered = true; w.decisions.push(charterDecision(w, 1));
  }
  if (w.hour >= w.nextEventHour && h >= 8 && h <= 20) triggerEvent(w);
  if (w.status === 'playing' && (lost(w) >= sc.collapse.lost || alive(w).length <= sc.collapse.minAlive)) {
    w.status = 'lost'; w.lostTo = 'collapse';
    addLog(w, 'Too many settlers are gone. The Crown revokes the charter. The kettle remains.', 'bad');
  }
  if (w.status === 'playing' && w.patience != null && w.patience <= 0) {
    w.status = 'lost'; w.lostTo = 'patience';
    addLog(w, 'The Crown\u2019s patience has run out. A courier arrives with a recall order and an itemised bill for the kettle.', 'bad');
  }
}

const EULOGIES = ['They will be missed, mostly.', 'Someone carves a very small headstone.', 'The cat sits on their chair for a week.', 'Their stew recipe dies with them, which some call a mercy.', 'Everyone agrees they had a good hat.'];
function die(w: World, c: Colonist, cause: string) {
  c.clinicRequestedAt=bedridden(c)?w.hour:undefined;
  dropTask(w, c);
  const e = w.errands.find(x => x.assignee === c.id); if (e) e.assignee = null;
  c.left = true; c.died = true; c.job = null; c.trade = null; c.meal = null; c.illness = null; c.errand = null; w.stats.deaths++; w.lastLoss = w.hour; spendPatience(w, START.patience.death, 'death');
  addLog(w, `${c.name} has died of ${cause}. ${pick(w, EULOGIES)}`, 'bad');
  const p = colonistById(w, c.partner);
  if (p) { p.partner = null; addMemory(w, p, 'widowed', `${first(c)} died`, -20, 96); }
  c.partner = null;
  for (const o of alive(w)) {
    if (o === p) continue;
    if (opinion(w, o.id, c.id) > 30) addMemory(w, o, `mourn${c.id}`, `Mourning ${first(c)}`, -8, 48);
    else addMemory(w, o, `death${c.id}`, `${first(c)} died`, -3, 24);
  }
  assignBeds(w); w.version++;
}

// ---------- The mood ladder ----------
/** below this for a whole day, they leave */
/** the leaving line at load; the sim reads START.breaks.leaveBelow live */
export const LEAVE_BELOW = START.breaks.leaveBelow;
/** below this, they grumble: slower work, and a drag on housemates and coworkers */
export const GRUMBLE = 35;
/** below this, close to breaking: the roster shows it */
export const BREAKING = 25;
/** below this, they break; stoic and sunny settlers hold on a little longer */
export const breakPoint = (c: Colonist) => (has(c, 'stoic') || has(c, 'sunny') ? 15 : 20);
/** inspired right now, and how */
export const inspired = (w: World, c: Colonist) => (c.inspiredUntil ?? -1) > w.hour ? c.inspiration : undefined;
/** which break their traits lead to */
export function breakKindFor(w: World, c: Colonist): BreakKind {
  if (has(c, 'hothead') && smashTarget(w, c)) return 'smash';
  if ((has(c, 'grumbler') || has(c, 'drama')) && alive(w).some(o => o.id !== c.id && !o.left)) return 'brawl';
  if (has(c, 'glutton')) return 'binge';
  if (c.wants?.includes('tippler') || has(c, 'tippler')) return 'bender';
  if (has(c, 'loner') || has(c, 'butterfly')) return 'wander';
  return 'sulk';
}
function smashTarget(w: World, c: Colonist) {
  const cur = buildingByUid(w, c.job);
  if (cur?.built && bdef(cur).recipes) return cur;
  const t = tradeOf(w, c);
  return built(w).find(b => bdef(b).job === t && bdef(b).recipes);
}
/** once an hour, after their mood: inspiration, breaks, and leaving */
function moodLadder(w: World, c: Colonist) {
  // a break runs its course
  if (c.sulking && w.hour >= (c.breakUntil ?? 0)) {
    c.sulking = false;
    if (c.breakKind === 'wander') {
      if (nextRand(w) < 0.25) { fallIll(w, c, 'ankle'); addLog(w, `${first(c)} limps back out of the woods with a sprained ankle.`, 'bad'); }
      else addLog(w, `${first(c)} wanders back in from the woods, a little calmer.`);
    } else addLog(w, `${first(c)} has calmed down. For now.`);
  }
  if (!c.sulking && c.mood < breakPoint(c) && w.hour - (c.brokeAt ?? -1e9) >= 72 && !bedridden(c)) startBreak(w, c);
  if (c.mood >= 80 && w.hour - (c.inspiredAt ?? -1e9) >= 120) {
    c.inspiredAt = w.hour; c.inspiredUntil = w.hour + 24;
    c.inspiration = has(c, 'diligent') || has(c, 'lazy') ? 'speed' : 'output';
    addLog(w, `${first(c)} is inspired! ${c.inspiration === 'speed' ? 'Working at a gallop for a day.' : 'Every batch they finish today makes one extra.'}`, 'good');
  }
  c.lowMoodHours = c.mood < START.breaks.leaveBelow ? c.lowMoodHours + 1 : 0;
  if (c.lowMoodHours >= START.breaks.leaveHours) {
    // they take a few meals with them, and the strain of it stays behind
    let took = 0;
    for (const r of [...MEALS, ...RAW_FOODS]) while (took < 3 && w.res[r] >= 1) { w.res[r] -= 1; flow(w, `${r}:-left`, 1); took++; }
    addStrain(w, START.breaks.leftStrain);
    for (const o of alive(w)) if (o.id !== c.id && opinion(w, o.id, c.id) > 30) addMemory(w, o, `gone${c.id}`, `${first(c)} left`, -6, 48);
    leave(w, c);
  }
}
const BEST_FIRST = (rs: ResourceId[]) => [...rs].sort((p, q) => TIER_RANK[TIER[q] ?? 'plain'] - TIER_RANK[TIER[p] ?? 'plain']);
/** take up to n of the best goods in store, one at a time; returns how many */
function gorge(w: World, rs: ResourceId[], n: number, why: string) {
  let got = 0;
  for (const r of BEST_FIRST(rs)) while (got < n && w.res[r] >= 1) { w.res[r] -= 1; flow(w, `${r}:-${why}`, 1); got++; }
  return got;
}
function startBreak(w: World, c: Colonist) {
  const kind = breakKindFor(w, c);
  c.brokeAt = w.hour; c.breakKind = kind; c.breakUntil = w.hour + 12 + Math.floor(nextRand(w) * 13);
  addStrain(w, START.breaks.strain);
  dropTask(w, c);
  switch (kind) {
    case 'sulk': c.sulking = true; addLog(w, `${first(c)} is sulking behind the woodpile and refuses to work.`, 'bad'); break;
    case 'binge': {
      const n = gorge(w, MEALS, 4, 'binge'); c.hunger = 100; c.sulking = true; c.breakUntil = w.hour + 12;
      addLog(w, n ? `${first(c)} broke into the larder and ate ${n} of the best meals in one sitting.` : `${first(c)} ransacked an empty larder and is sulking about it.`, 'bad'); break;
    }
    case 'bender': {
      const n = gorge(w, CATEGORIES.drink.members, 4, 'bender');
      if (n) { fallIll(w, c, 'hangover'); addLog(w, `${first(c)} drank ${n} of the colony\u2019s drinks in one night and is now very sorry.`, 'bad'); }
      else { c.sulking = true; addLog(w, `${first(c)} found nothing to drink and is sulking about it.`, 'bad'); }
      break;
    }
    case 'wander': c.sulking = true; c.breakUntil = w.hour + 24; addLog(w, `${first(c)} has stormed off into the woods.`, 'bad'); break;
    case 'brawl': {
      const others = alive(w).filter(o => o.id !== c.id);
      const foe = others.sort((a, b) => opinion(w, c.id, a.id) - opinion(w, c.id, b.id))[0];
      changeOpinion(w, c, foe, -20); changeOpinion(w, foe, c, -20);
      addMemory(w, c, `brawl${foe.id}`, `Fought with ${first(foe)}`, -6, 48); addMemory(w, foe, `brawl${c.id}`, `Attacked by ${first(c)}`, -8, 48);
      fallIll(w, c, 'bruised'); fallIll(w, foe, 'bruised');
      addLog(w, `${first(c)} picked a fight with ${first(foe)}. Both are laid up with black eyes.`, 'bad'); break;
    }
    case 'smash': {
      const b = smashTarget(w, c)!;
      b.inbox = {}; b.outbox = {}; b.batch = undefined;
      b.built = false; b.delivered = { ...costOf(b) } as Building['delivered']; b.progress = siteWork(b) * 0.5;
      for (const o of alive(w)) if (o.job === b.uid) { o.job = null; dropTask(w, o); }
      c.sulking = true;
      addLog(w, `${first(c)} has smashed up the ${bdef(b).name.toLowerCase()}. Everything on its shelves is ruined, and it needs rebuilding.`, 'bad'); w.version++; break;
    }
  }
}

function leave(w: World, c: Colonist, carted = false) {
  dropTask(w, c);
  c.left = true; c.job = null; c.trade = null; c.meal = null; c.illness = null; w.stats.departures++; w.lastLoss = w.hour; spendPatience(w, START.patience.left, 'left');
  const e = w.errands.find(x => x.assignee === c.id); if (e) e.assignee = null;
  c.errand = null;
  if (!carted) addLog(w, `${c.name} packed a sack and wandered off into the woods, muttering.`, 'bad');
  const p = colonistById(w, c.partner);
  if (p) { p.partner = null; addMemory(w, p, 'abandoned', `${first(c)} left me`, -14, 72); }
  c.partner = null;
  for (const o of alive(w)) if (opinion(w, o.id, c.id) > 30) addMemory(w, o, `missing${c.id}`, `Misses ${first(c)}`, -4, 48);
  assignBeds(w);
}

function dawn(w: World) {
  const d = day(w);
  seasonDawn(w);
  // blueprint drafts every few days once the first charter is picked
  if (START.drafts.mode === 'days') { if (w.draftsFrom != null && d > w.draftsFrom && (d - w.draftsFrom) % START.draftEvery === 0) offerDraft(w); }
  else if (w.draftsFrom != null && w.status === 'playing' && d - (w.lastDraftDay ?? w.draftsFrom) >= START.drafts.fallback) offerDraft(w);
  // a charter can't stall on a missing blueprint: its route waits on one, and no draft is open
  else if (START.drafts.blocked > 0 && w.draftsFrom != null && w.charter && w.status === 'playing' && !w.decisions.some(x => x.kind === 'blueprint')
    && d - (w.lastDraftDay ?? w.draftsFrom) >= START.drafts.blocked && draftLinks(w).length) offerDraft(w);
  // recruits: the first offer comes on START.firstRecruitDay, then one every few days (counted from the last offer) while
  // the colony is under the stage's size
  const every = recruitInterval(w);
  const due = d >= START.firstRecruitDay && (w.lastRecruitDay == null || d - w.lastRecruitDay >= every);
  if (every > 0 && due) {
    w.lastRecruitDay = d;
    const names = new Set(w.colonists.map(c => first(c)));
    // without the recruit card (START.core.recruitCard) one newcomer simply turns up
    if (!START.core.recruitCard) {
      const c = makeColonist(w, names);
      c.x = 3 + nextRand(w) * 2; c.y = MAP_SIZE - 4; c.px = c.x; c.py = c.y;
      welcome(w, c, false);
      return;
    }
    const opts = [0, 1, 2].map(() => makeColonist(w, names));
    // now and then one of them is a skilled hand who wants paying
    if (nextRand(w) < START.trade.skilledChance) skilled(w, opts[2]);
    for (const o of opts) { o.x = 3 + nextRand(w) * 2; o.y = MAP_SIZE - 4; o.px = o.x; o.py = o.y; }
    w.decisions.push({ kind: 'recruit', options: opts });
  }
}

/** a newcomer joins; `card` shows them on an arrival card first (they wait there until settled) */
function welcome(w: World, c: Colonist, card: boolean) {
  c.joinedDay = day(w);
  if (card) c.settling = true;
  if (START.drafts.mode === 'settlers' && w.draftsFrom != null) offerDraft(w);
  w.colonists.push(c);
  assignBeds(w);
  const t = c.traits.map(id => TRAIT_BY_ID[id]?.name.toLowerCase()).filter(Boolean);
  addLog(w, card ? `${c.name} arrives with a suspicious amount of luggage.` : `${c.name}${t.length ? `, ${t.join(' and ')},` : ''} turns up at the hearth with a suspicious amount of luggage and stays.`, 'good');
  w.stats.peakPop = Math.max(w.stats.peakPop, alive(w).length);
  // settling in on the card hands them to the foreman; without the card they go straight to it
  if (!card) { w.foremanDue = true; w.version++; }
}

/** the colony this stage is sized for (START.popTargets by charter tier) */
export const popTarget = (w: World) => START.popTargets[Math.min(START.popTargets.length, Math.max(1, w.charterTier)) - 1] + (hasPerk(w, 'openRoad') ? OPEN_ROAD_EXTRA : 0);
/** the Open road boon: offers every day, and each stage's colony is this many bigger */
export const OPEN_ROAD_EXTRA = 2;
/** Open road retains its daily invitations; the taper is deliberately a soft limit. */
export function recruitInterval(w: World): number {
  // the stage's colony is here: no more offers until the next charter tier
  if (alive(w).length >= popTarget(w)) return 0;
  if (hasPerk(w, 'openRoad')) return 1;
  if (START.recruitMode === 'charter') return 1;
  if (START.recruitMode === 'mood' && avgMood(w) < 50) return 0;
  const base = START.seasons.recruitEvery[seasonOf(w).season], taper = START.seasons.recruitTaper;
  if (!taper) return base;
  const pop = alive(w).length;
  return Math.ceil(base * (pop >= taper.later ? taper.laterMultiplier : pop >= taper.from ? taper.multiplier : 1));
}

/** Offer choices only when their subject exists in the colony. */
export const eventFits = (w: World, req?: EventDef['requires']) => !req || (req === 'couple' ? couples(w) > 0 : req === 'crops' ? built(w).some(b => ['field', 'orchard'].includes(b.def)) : req === 'outbreak' ? false : w.strain >= 6);
/** the colony is having a bad time: low mood, a recent death or departure, or nearly out of food */
export function struggling(w: World) {
  const pop = alive(w).length;
  return avgMood(w) < 40 || (w.lastLoss != null && w.hour - w.lastLoss < 72) || edibleTotal(w) < pop * 2;
}
/** threat built up each hour: a base, more as the run goes on and as the colony grows, half while it struggles */
function storyHour(w: World) {
  const st = (w.story ??= { threat: 0, lastMajor: -1e9, counts: { minor: 0, moderate: 0, major: 0 } }), sc = START.story;
  st.threat += (sc.base + sc.perDay * day(w) + sc.perPop * alive(w).length) / 24 * (struggling(w) ? 0.5 : 1);
  if (w.effects?.length) w.effects = w.effects.filter(e => w.hour < e.until);
}
type StoryPick = { kind: 'choice'; def: EventDef } | { kind: 'job'; def: JobEventDef } | { kind: 'outbreak' };
const OUTBREAK = { tier: 'moderate' as Tier, cost: 12 };
/**
 * The storyteller: when an event is due it picks a tier, then an event of that tier that fits the season and the
 * colony. A major event needs the budget, a quiet spell since the last one and a colony that isn't already down; a
 * moderate one needs the budget; otherwise something minor happens. The event's cost comes off the budget.
 */
function triggerEvent(w: World) {
  const st = (w.story ??= { threat: 0, lastMajor: -1e9, counts: { minor: 0, moderate: 0, major: 0 } }), sc = START.story;
  const season = seasonOf(w).season, ob = START.outbreakFrom;
  const last = (st.last ??= {});
  const fits = (t: { id: string; seasons?: string[] }) => (!t.seasons || t.seasons.includes(season)) && w.hour - (last[t.id] ?? -1e9) >= sc.repeatDays * 24;
  const pool = (tier: Tier): (StoryPick & { cost: number })[] => [
    ...EVENTS.filter(e => e.tier === tier && !START.core.off.events.includes(e.id) && fits(e) && eventFits(w, e.requires) && e.cost <= st.threat).map(def => ({ kind: 'choice' as const, def, cost: def.cost })),
    ...JOB_EVENTS.filter(j => j.tier === tier && !START.core.off.events.includes(j.id) && fits(j) && (j.cost ?? 0) <= st.threat).map(def => ({ kind: 'job' as const, def, cost: def.cost ?? 0 })),
    ...(OUTBREAK.tier === tier && OUTBREAK.cost <= st.threat && day(w) >= ob.day && alive(w).length >= ob.pop && fits({ id: 'flu' }) ? [{ kind: 'outbreak' as const, cost: OUTBREAK.cost }] : []),
  ];
  const quiet = w.hour - st.lastMajor >= sc.majorGap * 24 && day(w) >= sc.majorFrom;
  let tier: Tier = 'minor';
  if (quiet && !struggling(w) && pool('major').length && nextRand(w) < sc.majorChance) tier = 'major';
  else if (pool('moderate').length && nextRand(w) < sc.moderateChance) tier = 'moderate';
  // minor choice cards are flavour: only some minor slots may be one (START.story.minorChoices)
  const choicesOk = tier !== 'minor' || nextRand(w) < (sc.minorChoices ?? 1);
  // try the tier's events in a random order: a job that can't happen (a feud with no rivals) gives way to the next
  for (const p of shuffle(w, pool(tier).filter(p => choicesOk || p.kind !== 'choice'))) {
    if (p.kind === 'job' && !spawnErrand(w, p.def)) continue;
    if (p.kind === 'choice') w.decisions.push({ kind: 'event', eventId: p.def.id });
    // the flu comes as a choice first (the 'fever' event): how many catch it is the player's call
    if (p.kind === 'outbreak') w.decisions.push({ kind: 'event', eventId: 'fever' });
    st.threat -= p.cost; st.counts[tier]++; last[p.kind === 'outbreak' ? 'flu' : p.def.id] = w.hour;
    if (tier === 'major') st.lastMajor = w.hour;
    break;
  }
  const gap = Math.max(0.8, 1.8 - w.strain * 0.03) + nextRand(w) * 0.8;
  w.nextEventHour = w.hour + gap * 24;
}

/** what a stock condition counts, in words: a category's name when it's the whole category, otherwise the goods */
const STOCK_PLURAL: Partial<Record<ResourceId, string>> = { pie: 'fruit pies', fishpie: 'fish pies', honeycake: 'honey cakes', supper: 'ploughman\u2019s suppers', harvest: 'harvest suppers', tonic: 'tonics', poultice: 'poultices', cordial: 'cordials' };
export function stockName(goods: ResourceId[]) {
  // a tier and everything above it reads as "good+ meals"; the top tier as "quality drinks" (checked first: with no
  // good drinks, good-and-above and quality are the same two)
  for (const [cat, list] of [['meals', MEALS], ['drinks', CATEGORIES.drink.members]] as const) for (const t of ['quality', 'good'] as GoodTier[]) {
    const tier = atLeast(list, t);
    if (tier.length > 1 && tier.length === goods.length && tier.every(r => goods.includes(r))) return t === 'quality' ? `quality ${cat}` : `${t}+ ${cat}`;
  }
  const cat = Object.values(CATEGORIES).find(c => c.members.length === goods.length && c.members.every(m => goods.includes(m)));
  return cat ? cat.name : goods.map(r => STOCK_PLURAL[r] ?? RESOURCES.find(x => x.id === r)!.name.toLowerCase()).join(' or ');
}
function charterValue(w: World, c: CharterDef): { value: number; target: number; label: string } { return metricValue(w, c.metric, 0); }
/** hours a hold-type condition (a full day with every meal at a table, a full day with nobody sick) has held */
const holdOf = (w: World, slot: number) => w.charterHolds?.[Math.max(0, slot)] ?? 0;
function metricValue(w: World, m: CharterMetric, slot: number): { value: number; target: number; label: string } {
  const held = holdOf(w, slot);
  switch (m.kind) {
    case 'stock': { const v = m.resources.reduce((n, r) => n + w.res[r], 0); return { value: v, target: m.amount, label: `${Math.floor(v)} / ${m.amount} ${stockName(m.resources)}` }; }
    case 'population': { const v = alive(w).length; return { value: v, target: m.amount, label: `${v} / ${m.amount} settlers` }; }
    case 'avgMood': {
      // judged on the average over the last full day, so the dip before breakfast doesn't reset everything
      const log = w.moodLog ?? [];
      const avg = log.length ? log.reduce((a, b) => a + b, 0) / log.length : avgMood(w);
      const full = log.length >= m.hours;
      const value = full && avg >= m.amount ? 1 : Math.min(0.99, (avg / m.amount) * Math.min(1, log.length / m.hours));
      return { value, target: 1, label: `24h average ${Math.round(avg)} / ${m.amount}${full ? '' : ` · ${m.hours - log.length}h to go`}` };
    }
    case 'allTable': return { value: held, target: m.hours, label: `${held}h / ${m.hours}h with every meal ${m.cooked ? 'cooked and ' : ''}at a table` };
    case 'variety': {
      // the best `kinds` goods of the category, each counted up to `each`
      const best = CATEGORIES[m.category].members.map(r => Math.min(m.each, Math.floor(w.res[r]))).sort((a, b) => b - a).slice(0, m.kinds);
      const full = best.filter(n => n >= m.each).length;
      return { value: best.reduce((a, b) => a + b, 0), target: m.kinds * m.each, label: `${full} / ${m.kinds} kinds with ${m.each}+ stored` };
    }
    case 'all': {
      const vs = m.parts.map((p, i) => metricValue(w, p, i));
      const done = vs.every(v => v.value >= v.target);
      const ratio = Math.min(...vs.map(v => Math.min(1, v.value / v.target)));
      return { value: done ? 1 : Math.min(0.99, ratio), target: 1, label: vs.map(v => (v.value >= v.target ? '✓ ' : '') + v.label).join(' · ') };
    }
    case 'built': { const v = built(w).filter(b => b.def === m.def).length; return { value: v, target: m.amount, label: `${v} / ${m.amount} ${BUILDING_BY_ID[m.def].name.toLowerCase()}s` }; }
    case 'everyoneBed': { const a = alive(w); const v = a.filter(c => c.bed != null).length; return { value: v, target: Math.max(1, a.length), label: `${v} / ${a.length} in a bed` }; }
    case 'healthy': return { value: held, target: m.hours, label: `${held}h / ${m.hours}h with nobody sick or hurt` };
    case 'monument': {
      const b = w.buildings.find(x => x.def === m.def); const stages = BUILDING_BY_ID[m.def].stages?.length ?? 1;
      if (!b) return { value: 0, target: stages, label: `${BUILDING_BY_ID[m.def].name} not placed yet` };
      if (b.built) return { value: stages, target: stages, label: `${BUILDING_BY_ID[m.def].name} finished` };
      const st = BUILDING_BY_ID[m.def].stages?.[b.stage ?? 0];
      const left = remainingCost(b);
      const part = Object.keys(left).length ? 0.5 * (1 - sum(left) / Math.max(1, sum(costOf(b)))) : 0.5 + 0.5 * b.progress / siteWork(b);
      return { value: (b.stage ?? 0) + part, target: stages, label: `stage ${(b.stage ?? 0) + 1} of ${stages}${st ? `, ${st.label.toLowerCase()}` : ''}${Object.keys(left).length ? ` · needs ${Object.entries(left).map(([k, n]) => `${Math.ceil(n ?? 0)} ${inputName(k as InputKey)}`).join(', ')}` : ' · building'}` };
    }
    case 'tally': {
      const v = tallyOf(w, m.how, m.resources);
      return { value: v, target: m.amount, label: `${Math.floor(v)} / ${m.amount} ${stockName(m.resources)} ${m.how}` };
    }
    case 'renown': {
      const { points, kinds } = renownOf(w, m.category, m.min, m.how);
      // both have to be there: the renown, and enough kinds that each had a real share
      const value = m.amount * Math.min(points / m.amount, kinds.length / m.kinds);
      return { value: Math.min(m.amount, value), target: m.amount, label: m.how === 'made' ? `${Math.min(kinds.length, m.kinds)} / ${m.kinds} kinds with ${m.min ?? RENOWN_KIND_MIN}+ made` : `${Math.floor(points)} / ${m.amount} renown · ${Math.min(kinds.length, m.kinds)} / ${m.kinds} kinds` };
    }
    case 'longTable': {
      if (w.feast?.done) return { value: 1, target: 1, label: 'The founders\u2019 feast was a triumph' };
      const pav = pavilionOf(w);
      if (!pav) return { value: 0, target: 1, label: 'Place the feast pavilion' };
      if (!pav.built) {
        // stocking: how full the larder is; raising the marquee counts for the first tenth
        const need = costOf(pav), left = remainingCost(pav), total = sum(need), got = (pav.stage ?? 0) >= 1 ? total - sum(left) : 0;
        const larder = larderOf(pav), meals = FEAST_MEALS.reduce((n, r) => n + (larder[r] ?? 0), 0), drinks = FEAST_DRINKS.reduce((n, r) => n + (larder[r] ?? 0), 0);
        return { value: (pav.stage ?? 0) >= 1 ? 0.1 + 0.85 * got / Math.max(1, total) : 0.05, target: 1,
          label: (pav.stage ?? 0) >= 1 ? `larder ${Math.floor(meals)} / ${m.pop} good meals, ${Math.floor(drinks)} / ${m.pop} quality drinks` : 'raising the feast pavilion' };
      }
      const f = feastCheck(w);
      return { value: Math.min(0.99, Math.min(f.served, m.pop) / m.pop * (f.ok ? 1 : 0.95)), target: 1, label: `${f.served} / ${m.pop} would be served · ${f.seats} seats${f.sulkers ? ` · ${f.sulkers} sulking` : ''}${w.feast?.called ? ' · called for dusk' : ''}` };
    }
  }
}


/** the founders' feast serves good meals and quality drinks (several kinds, so tastes can be met) */
export const FEAST_MEALS = atLeast(MEALS, 'good'), FEAST_DRINKS = atLeast(CATEGORIES.drink.members, 'quality');
/** the feast pavilion: placed, raised, stocking its larder, or stocked and ready as the feast hall */
export const pavilionOf = (w: World) => w.buildings.find(b => b.def === 'pavilion');
/** what's in the pavilion's larder: goods delivered while it's being stocked, kept when it's ready */
export const larderOf = (b: Building | undefined): Partial<Record<ResourceId, number>> => (b && (b.built || (b.stage ?? 0) >= 1) ? b.delivered : {});
/**
 * One serving for a guest from the larder: a whole one, favourites first, then anything they don't mind, and one they
 * dislike only when that's all that's left. At the founders' feast nobody turns down a quality drink; they just enjoy
 * it less (see runFeast). Returns the main good served, and takes it from the larder only when `take`.
 */
function serving(larder: Partial<Record<ResourceId, number>>, c: Colonist, goods: ResourceId[], take: boolean): ResourceId | undefined {
  const ok = [...goods].filter(r => (larder[r] ?? 0) > 1e-9).sort((a, b) => taste(c, b) - taste(c, a) || (larder[b] ?? 0) - (larder[a] ?? 0));
  if (ok.reduce((n, r) => n + (larder[r] ?? 0), 0) < 1 - 1e-6) return undefined;
  const main = ok.find(r => (larder[r] ?? 0) >= 1 - 1e-6) ?? ok[0];
  if (take) { let need = 1; for (const r of [main, ...ok.filter(x => x !== main)]) { const t = Math.min(need, larder[r] ?? 0); larder[r] = (larder[r] ?? 0) - t; need -= t; if (need <= 1e-9) break; } }
  return main;
}
/** guests the feast pavilion's larder, topped up from storage, still couldn't give a quality drink: it's short */
export function feastUnservedDrinks(w: World): Colonist[] {
  const pav = pavilionOf(w);
  const pool: Partial<Record<ResourceId, number>> = {};
  for (const r of FEAST_DRINKS) pool[r] = (pav?.delivered[r] ?? 0) + w.res[r];
  return alive(w).filter(c => !c.sulking && !bedridden(c)).filter(c => !serving(pool, c, FEAST_DRINKS, true));
}
/** guests the larder, topped up from storage, still couldn't give a good meal: someone who arrived after it was stocked */
export function feastUnservedMeals(w: World): Colonist[] {
  const pav = pavilionOf(w);
  const pool: Partial<Record<ResourceId, number>> = {};
  for (const r of FEAST_MEALS) pool[r] = (pav?.delivered[r] ?? 0) + w.res[r];
  return alive(w).filter(c => !c.sulking && !bedridden(c)).filter(c => !serving(pool, c, FEAST_MEALS, true));
}
/** the founders' feast seats everyone who can walk to it, and at least the number the charter asks for: a sulker staying away sinks it */
const feastTarget = (w: World) => Math.max((charterDef(w.charter)?.metric as { pop?: number } | undefined)?.pop ?? FINALE_COLONISTS, alive(w).filter(c => !bedridden(c)).length);
/** a dry run of the founders' feast: who would come, and who would get a good meal and a quality drink from the larder */
export function feastCheck(w: World) {
  const people = alive(w).filter(c => !bedridden(c));
  const sulkers = people.filter(c => c.sulking).length;
  const guests = people.filter(c => !c.sulking);
  const pav = pavilionOf(w), ready = !!pav?.built;
  const seats = ready ? bdef(pav!).feastSeats ?? 0 : 0;
  const stock = { ...larderOf(pav) };
  let served = 0; const hungry: Colonist[] = [];
  for (const c of guests) {
    if (serving(stock, c, FEAST_MEALS, false) && serving(stock, c, FEAST_DRINKS, false)) { serving(stock, c, FEAST_MEALS, true); serving(stock, c, FEAST_DRINKS, true); served++; } else hungry.push(c);
  }
  const target = feastTarget(w);
  const seated = Math.min(served, seats);
  return { guests: guests.length, sulkers, seats, served: seated, hungry: hungry.length, ready, ok: ready && seated >= target };
}
function runFeast(w: World) {
  const f = w.feast!; f.called = false;
  const pav = pavilionOf(w);
  if (!pav?.built) { addLog(w, 'The founders\u2019 feast is off: the pavilion\u2019s larder isn\u2019t stocked.', 'bad'); return; }
  const larder = pav.delivered, seats = bdef(pav).feastSeats ?? 0;
  const guests = alive(w).filter(c => !bedridden(c) && !c.sulking);
  const sulkers = alive(w).filter(c => !bedridden(c)).length - guests.length;
  let served = 0, unserved = 0;
  for (const c of guests) {
    const can = served < seats && !!serving(larder, c, FEAST_MEALS, false) && !!serving(larder, c, FEAST_DRINKS, false);
    const meal = can ? serving(larder, c, FEAST_MEALS, true) : undefined, drink = can ? serving(larder, c, FEAST_DRINKS, true) : undefined;
    if (meal && drink) {
      flow(w, `${meal}:-feast`, 1); flow(w, `${drink}:-feast`, 1); served++;
      // favourites please most; a disliked meal or drink still counts, but it's remembered as the one thing wrong
      const fav = taste(c, meal) > 0 && taste(c, drink) > 0, grim = taste(c, meal) < 0 || taste(c, drink) < 0;
      addMemory(w, c, 'feast', fav ? 'A feast of my favourites' : grim ? 'The founders\u2019 feast, shame about the cup' : 'The founders\u2019 feast', fav ? 10 : grim ? 4 : 7, 48);
    } else { unserved++; addMemory(w, c, 'feast', 'Went without at the feast', -5, 24); }
  }
  for (const r of Object.keys(larder) as ResourceId[]) if ((larder[r] ?? 0) < 1e-6) delete larder[r];
  const target = feastTarget(w);
  if (served >= target) { f.done = true; f.last = 'triumph'; addLog(w, `The founders\u2019 feast: ${served} settlers at one long table in the pavilion, every plate a quality one. The Crown\u2019s envoy cries a little.`, 'good'); return; }
  const short: string[] = [];
  if (sulkers) short.push(`${sulkers} sulked behind the woodpile instead`);
  if (unserved) short.push(`${unserved} found the larder empty by the time they sat down`);
  short.push(`only ${served} of the ${target} the Crown asked for sat down to eat`);
  f.readyAt = w.hour + 72; f.last = short.join('; ');
  // what's left stays in the larder, and the pavilion goes back to stocking
  pav.built = false; pav.stage = 1; pav.progress = 0; w.version++;
  addLog(w, `The founders\u2019 feast fell short: ${short.join('; ')}. Everyone who ate is cheerful, though. Restock the pavilion and call it again in three days.`, 'bad');
}
export function avgBeauty(w: World) { const a = alive(w); return a.length ? a.reduce((s, c) => s + c.beauty, 0) / a.length : 0; }
/** the current charter's conditions one by one (a single condition for a one-part charter): for tools that ask what's holding it up */
export function charterParts(w: World): { kind: string; value: number; target: number; label: string; met: boolean }[] {
  const c = charterDef(w.charter); if (!c) return [];
  const parts = c.metric.kind === 'all' ? c.metric.parts : [c.metric];
  return parts.map((p, i) => { const v = metricValue(w, p, i); return { kind: p.kind, ...v, met: v.value >= v.target }; });
}
/**
 * Earned drafts (START.drafts, mode 'charter'): a charter's steps toward its next blueprint draft. Progress is the
 * average of its parts (each counted up to full), so every part moves it; a draft comes at each third, the last
 * third being the charter itself. null when drafts aren't earned this way or no charter is open.
 */
export function draftSteps(w: World): { ratio: number; earned: number; got: number; nextAt: number | null } | null {
  const c = charterDef(w.charter);
  if (!c || START.drafts.mode !== 'charter') return null;
  const parts = c.metric.kind === 'all' ? c.metric.parts : [c.metric];
  const ratios = parts.map((p, i) => { const x = metricValue(w, p, c.metric.kind === 'all' ? i : 0); return x.target > 0 ? Math.min(1, x.value / x.target) : 1; });
  const how = START.drafts.progress;
  const v = charterValue(w, c);
  const ratio = how === 'mean' ? ratios.reduce((a, b) => a + b, 0) / ratios.length : how === 'parts' ? ratios.filter(r => r >= 1).length / parts.length : Math.min(1, v.value / v.target);
  const earned = how === 'parts' ? Math.min(parts.length - 1, ratios.filter(r => r >= 1).length) : Math.min(2, Math.floor(3 * ratio));
  const got = w.draftMarks ?? 0;
  return { ratio, earned, got, nextAt: got < 2 && how !== 'parts' ? (got + 1) / 3 : null };
}
/**
 * How far the open charter's work has got, 0 to 1: the average of its parts that take making or building (goods,
 * renown, buildings, a monument, the feast), each counted up to full. Head count and mood aren't work, so they count
 * only when a charter has nothing else.
 */
export function workProgress(w: World): number {
  const c = charterDef(w.charter); if (!c) return 0;
  const parts = c.metric.kind === 'all' ? c.metric.parts : [c.metric];
  const ratios = parts.map((p, i) => ({ p, x: metricValue(w, p, c.metric.kind === 'all' ? i : 0) }))
    .filter(({ p }) => p.kind !== 'population' && p.kind !== 'avgMood')
    .map(({ x }) => (x.target > 0 ? Math.min(1, x.value / x.target) : 1));
  if (!ratios.length) return charterProgress(w)?.ratio ?? 0;
  return ratios.reduce((a, b) => a + b, 0) / ratios.length;
}
export function charterProgress(w: World) {
  const c = charterDef(w.charter);
  if (!c) return null;
  const v = charterValue(w, c);
  return { charter: c, ...v, ratio: Math.min(1, v.value / v.target) };
}
/** Presentation of each requirement, using the same counters as completion checks. */
export function charterRequirements(w: World) {
  const c = charterDef(w.charter);
  if (!c) return [];
  return (c.metric.kind === 'all' ? c.metric.parts : [c.metric]).map((metric, i) => {
    const v = metricValue(w, metric, i);
    return { metric, ...v, ratio: Math.min(1, v.value / Math.max(1, v.target)) };
  });
}
function checkCharter(w: World) {
  const c = charterDef(w.charter);
  if (!c || w.status !== 'playing') return;
  const m = c.metric;
  // every part has its own hold counter; the mood log is shared
  const holds = (w.charterHolds ??= []);
  (m.kind === 'all' ? m.parts : [m]).forEach((p, i) => {
    if (p.kind === 'avgMood') { (w.moodLog ??= []).push(avgMood(w)); if (w.moodLog.length > p.hours) w.moodLog.shift(); }
    if (p.kind === 'allTable') holds[i] = w.ateOffTable || (p.cooked && w.ateRaw) ? 0 : (holds[i] ?? 0) + 1;
    if (p.kind === 'healthy') holds[i] = alive(w).some(x => x.illness) ? 0 : (holds[i] ?? 0) + 1;
  });
  const v = charterValue(w, c);
  if (START.drafts.mode === 'standing' && w.draftsFrom != null && (w.standing ?? 0) >= START.drafts.standingEach * ((w.standingDrafts ?? 0) + 1)) {
    w.standingDrafts = (w.standingDrafts ?? 0) + 1; offerDraft(w);
  }
  let owedDrafts = 0;
  if (START.drafts.mode === 'charter' && v.target > 0) {
    // a charter finished in one jump still pays the thirds it skipped, after its celebration, the next charter and the cornerstone
    const marks = draftSteps(w)?.earned ?? 0;
    if (v.value < v.target) while (marks > (w.draftMarks ?? 0)) { w.draftMarks = (w.draftMarks ?? 0) + 1; offerDraft(w); }
    else owedDrafts = Math.max(0, marks - (w.draftMarks ?? 0));
  }
  // the Crown's patience: each third of the way there wins back a little of it
  if (w.patience != null && v.target > 0) {
    const thirds = Math.min(2, Math.floor(3 * workProgress(w)));
    while ((w.patienceThirds ?? 0) < thirds) { w.patienceThirds = (w.patienceThirds ?? 0) + 1; movePatience(w, START.patience.third, 'third'); }
  }
  if (v.value < v.target) return;
  logCharter(w, c.id, 'done');
  w.chartersDone.push(c.id); w.charter = null;
  movePatience(w, START.patience.charter, 'charter');
  // the next stage's newcomers are spread across it: its first recruit offer comes a full interval after this
  w.lastRecruitDay = day(w);
  addLog(w, `Charter complete: ${c.name}! The Crown sends a stiffly worded note of approval.`, 'good');
  // the Crown's approval eases the frontier's wear: a share of current strain, so a colony deep in it climbs back further
  const strainBefore = w.strain;
  const eased = ease(w, START.relief.charter);
  if (eased) addLog(w, `Word of the charter spreads around the hearth. Strain eases by ${eased}.`, 'good');
  if (c.tier === 3) { w.status = 'won'; addLog(w, 'The Crown declares the colony a proper town. Someone makes a banner. It is spelled wrong.', 'good'); return; }
  const stipend = (START.trade.stipend[c.tier - 1] ?? 0) * (hasPerk(w, 'crownsFavour') ? 2 : 1);
  if (stipend) { earn(w, stipend, 'stipend'); addLog(w, `The Crown's courier brings a stipend: ${stipend} gold, and a receipt to sign in triplicate.`, 'good'); }
  // the next charter is offered before the cornerstone, so the cornerstone can be picked to suit it
  // (the cornerstone is rolled first, as before, so the same seed offers the same choices)
  const queued = w.decisions.length;
  offerCornerstone(w, 'charter');
  const cornerstone = w.decisions.splice(queued);
  w.charterTier = c.tier + 1;
  w.decisions.push(charterDecision(w, w.charterTier as 2 | 3), ...cornerstone);
  w.decisions.unshift({ kind: 'charter-complete', charter: c.id, tier: c.tier, gold: stipend, strainBefore, strainAfter: w.strain });
  for (let k = 0; k < owedDrafts; k++) offerDraft(w);
}

// ---------- Gold and the caravan ----------
export function earn(w: World, n: number, why: string) { if (n <= 0) return; w.gold += n; flow(w, `gold:+${why}`, n); }
export function spend(w: World, n: number, why: string) { if (w.gold < n) return false; w.gold -= n; flow(w, `gold:-${why}`, n); return true; }
/** what the caravan pays for one, to a tenth of a gold: a share of its price, more at the autumn fair. A sale pays whole gold, rounded down */
export function sellPrice(w: World, r: ResourceId) {
  const t = START.trade, tr = w.caravan ? TRADER_BY_ID[w.caravan.trader] : undefined;
  // a trader buys only the goods they want; at the autumn fair anything sells, a little cheaper; the pedlar takes anything, cheaply
  const share = tr?.wants.includes(r) ? t.sell : seasonOf(w).season === 'autumn' ? t.fair : tr && !tr.sells.length ? t.pedlar : 0;
  return Math.round(PRICE[r] * share * (hasPerk(w, 'merchantsFavour') ? 1.2 : 1) * 10) / 10;
}
const favour = (w: World, price: number) => Math.max(1, Math.round(price * (hasPerk(w, 'merchantsFavour') ? 0.8 : 1)));
/** rent on the first day of a season: each housed settler pays by the home they sleep in */
function collectRent(w: World) {
  let gold = 0, payers = 0;
  for (const c of alive(w)) { const b = buildingByUid(w, c.bed); const r = b ? START.trade.rent[b.def] ?? 0 : 0; if (r) { gold += r; payers++; } }
  gold *= hasPerk(w, 'rentCollector') ? 2 : 1;
  if (gold) { earn(w, gold, 'rent'); addLog(w, `Rent day: ${payers} settlers pay ${gold} gold between them, with only light grumbling.`); }
}
/** a choice of three cornerstones: at the start of each season and with each charter */
export function offerCornerstone(w: World, why: 'season' | 'charter') {
  if (START.cornerstoneWhen !== 'both' && START.cornerstoneWhen !== why) return;
  const pool = PERKS.filter(p => !w.perks.includes(p.id) && !START.cornerstoneOff.includes(p.id) && !START.core.off.perks.includes(p.id)).map(p => p.id);
  if (pool.length) w.decisions.push({ kind: 'perk', options: shuffle(w, pool).slice(0, 3), why });
}
/** the parts of the current charter */
function charterMetrics(w: World): CharterMetric[] { const m = charterDef(w.charter)?.metric; return !m ? [] : m.kind === 'all' ? m.parts : [m]; }
/** goods some part of the current charter counts (its stock, its kinds, the feast's table, a monument's materials) */
export function charterCounted(w: World): ResourceId[] {
  const out = new Set<ResourceId>();
  for (const p of charterMetrics(w)) {
    if (p.kind === 'stock') p.resources.forEach(r => out.add(r));
    if (p.kind === 'variety') CATEGORIES[p.category].members.forEach(r => out.add(r));
    if (p.kind === 'tally') p.resources.forEach(r => out.add(r));
    if (p.kind === 'renown') (p.category === 'meal' ? MEALS : CATEGORIES.drink.members).filter(r => renownFor(r) > 0).forEach(r => out.add(r));
    if (p.kind === 'longTable') [...FEAST_MEALS, ...FEAST_DRINKS].forEach(r => out.add(r));
    if (p.kind === 'monument') { const b = w.buildings.find(x => x.def === p.def && !x.built); if (b) for (const k of Object.keys(remainingCost(b))) membersOf(k as InputKey).forEach(r => out.add(r)); }
  }
  return [...out];
}
/** what a trader brings: a few of the goods they deal in, a handful of each, and sometimes a blueprint from their trade */
function caravanWares(w: World, trader: string): Pick<Caravan, 'stock' | 'blueprints'> {
  const t = START.trade, def = TRADER_BY_ID[trader], stock: Caravan['stock'] = {};
  const between = ([a, b]: [number, number]) => a + Math.floor(nextRand(w) * (b - a + 1));
  // the pedlar carries anything, a little of it
  const sells = (def.sells.length ? def.sells : RESOURCES.map(r => r.id)).filter(tradeable);
  for (const r of shuffle(w, sells).slice(0, between(t.kinds))) stock[r] = { n: between(t.each), price: favour(w, PRICE[r] * def.markup) };
  const pool = (def.blueprints.length ? def.blueprints : BUILDINGS.filter(d => d.draftable).map(d => d.id)).filter(id => !w.owned.includes(id) && siteOk(w, BUILDING_BY_ID[id]));
  const blueprints = pool.length && nextRand(w) < t.blueprintChance ? [{ id: pick(w, pool), price: favour(w, t.blueprint) }] : [];
  return { stock, blueprints };
}
/** what a trader deals in, for the log */
export function traderGoods(id: string) {
  const d = TRADER_BY_ID[id]; if (!d.sells.length) return 'a bit of everything';
  const names = d.sells.slice(0, 4).map(r => RESOURCES.find(x => x.id === r)!.name.toLowerCase());
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}
/** the next day the caravan comes, from a day on */
function nextCaravanDay(w: World, from: number) {
  for (let d = from; d < from + 60; d++) { const s = seasonOn(d, w.startDate); if (START.trade.visits.includes(s.dayOf) && (s.season !== 'winter' || hasPerk(w, 'pilgrimsRoad'))) return d; }
  return from;
}
function pickTrader(w: World, not?: string) { return pick(w, TRADERS.filter(x => x.id !== not)).id; }
/** the caravan comes on set days of each season (not in winter), parks at the hearth, and leaves at dusk */
function caravanHour(w: World) {
  if (!START.core.caravan) return;
  const t = START.trade, s = seasonOf(w), h = Math.round(hourOfDay(w)) % 24;
  if (w.caravan && w.hour >= w.caravan.leaves) {
    for (const e of w.errands.filter(x => x.def === 'caravan')) finishErrand(w, e, false);
    w.decisions = w.decisions.filter(d => d.kind !== 'trade');
    addLog(w, w.caravan.visited ? 'The caravan creaks off down the road.' : 'The caravan leaves. Nobody went to trade.');
    // word of who's coming next
    w.nextTrader = pickTrader(w, w.caravan.trader);
    addLog(w, `Word on the road: ${TRADER_BY_ID[w.nextTrader].name} is due on day ${nextCaravanDay(w, day(w) + 1)}, dealing in ${traderGoods(w.nextTrader)}.`);
    w.caravan = null;
  }
  // the first word of a trader comes on the first morning
  if (!w.nextTrader && !w.caravan && h === 7) { w.nextTrader = pickTrader(w); addLog(w, `Word on the road: ${TRADER_BY_ID[w.nextTrader].name} is due on day ${nextCaravanDay(w, day(w) + 1)}, dealing in ${traderGoods(w.nextTrader)}.`); }
  if (w.caravan || h !== t.arrive || !t.visits.includes(s.dayOf) || day(w) <= 1) return;
  if (s.season === 'winter' && !hasPerk(w, 'pilgrimsRoad')) return;
  const spot = caravanSpot(w), trader = w.nextTrader ?? pickTrader(w);
  w.caravan = { trader, arrived: w.hour, leaves: w.hour + t.stays, x: spot.x, y: spot.y, ...caravanWares(w, trader), sold: {}, visited: false };
  const name = TRADER_BY_ID[trader].name;
  addLog(w, `${name.charAt(0).toUpperCase() + name.slice(1)} rattles up to the hearth${s.season === 'autumn' ? ' for the harvest fair, paying well' : ''}. The caravan leaves at dusk. Send someone to trade.`, 'good');
  // with errands handed out at once, the caravan is a notice to take up or ignore (its chip sends someone); asked
  // errands keep the old card
  if (START.errands === 'ask') caravanErrand(w);
}
/** someone has to walk to the cart: an errand at its side */
function caravanErrand(w: World) {
  spawnErrand(w, JOB_EVENTS.find(j => j.id === 'caravan')!);
  const e = w.errands[w.errands.length - 1], t = w.caravan;
  if (e?.def === 'caravan' && t) { e.x = t.x + 1; e.y = t.y + 1.6; }
}
/** the nearest two free tiles (side by side along x) to the hearth, clear of doorways */
function caravanSpot(w: World): { x: number; y: number } {
  const g = blockedGrid(w);
  const doors = new Set(w.buildings.filter(b => !bdef(b).walkable).map(b => { const p = spotOf(b); return Math.floor(p.y) * MAP_SIZE + Math.floor(p.x); }));
  const free = (x: number, y: number) => x >= BUILD_MIN && y >= BUILD_MIN && x <= BUILD_MAX && y <= BUILD_MAX && !g[y * MAP_SIZE + x] && terrainAt(w, x, y) === T_GRASS && !doors.has(y * MAP_SIZE + x);
  let best = { x: CENTER - 1, y: CENTER + 2 }, bd = 1e9;
  for (let x = CENTER - 7; x <= CENTER + 6; x++) for (let y = CENTER - 7; y <= CENTER + 7; y++) {
    if (!free(x, y) || !free(x + 1, y) || !free(x, y + 1) || !free(x + 1, y + 1)) continue;
    const d = Math.hypot(x + 1 - CENTER, y + 0.5 - CENTER);
    if (d >= 2 && d < bd) { bd = d; best = { x, y }; }
  }
  return best;
}
function buy(w: World, r: ResourceId, n: number): string | null {
  const t = w.caravan, item = t?.stock[r];
  if (!t || !w.decisions.some(d => d.kind === 'trade')) return 'Nobody is at the caravan.';
  if (!item || item.n < 1) return 'The caravan has none of that.';
  const k = Math.min(Math.floor(n), item.n, Math.floor(w.gold / item.price));
  if (k < 1) return 'Not enough gold.';
  spend(w, k * item.price, 'buy'); item.n -= k;
  w.res[r] += k; flow(w, `${r}:+caravan`, k); reconcileStock(w);
  return null;
}
function sell(w: World, r: ResourceId, n: number): string | null {
  const t = w.caravan;
  if (!t || !w.decisions.some(d => d.kind === 'trade')) return 'Nobody is at the caravan.';
  if (!sellPrice(w, r)) return `${TRADER_BY_ID[t.trader].name.replace(/^./, x => x.toUpperCase())} isn’t buying ${RESOURCES.find(x => x.id === r)!.name.toLowerCase()}.`;
  const k = Math.min(Math.floor(n), Math.floor(w.res[r]), START.trade.sellCap - (t.sold[r] ?? 0));
  if (k < 1) return (t.sold[r] ?? 0) >= START.trade.sellCap ? 'The trader has bought all of that she wants.' : 'Nothing to sell.';
  w.res[r] -= k; flow(w, `${r}:-sold`, k); reconcileStock(w);
  t.sold[r] = (t.sold[r] ?? 0) + k; earn(w, Math.floor(k * sellPrice(w, r) + 1e-9), 'sell');
  return null;
}
function buyBlueprint(w: World, id: string): string | null {
  const t = w.caravan, bp = t?.blueprints.find(b => b.id === id);
  if (!t || !bp || !w.decisions.some(d => d.kind === 'trade')) return 'The caravan doesn’t have that blueprint.';
  if (!spend(w, bp.price, 'blueprint')) return 'Not enough gold.';
  t.blueprints = t.blueprints.filter(b => b !== bp); w.owned.push(id);
  addLog(w, `Blueprint bought from the caravan: ${BUILDING_BY_ID[id].name}.`, 'good');
  return null;
}

// ---------- Tick ----------
function move(w: World, c: Colonist, grid: Uint8Array, dt: number) {
  const goal = goalFor(w, c);
  c.place = goal.uid;
  if (goal.key !== c.goalKey) {
    c.goalKey = goal.key;
    c.path = findPath(w, grid, c.x, c.y, goal.x, goal.y) ?? [];
    c.goalReached = false;
  }
  let step = START.body.walk * dt * (c.carrying ? (knows(w, 'handcarts') ? 1.2 : 0.85) : 1) * (pathAt(w, Math.floor(c.x), Math.floor(c.y)) === 2 ? (knows(w, 'roads') ? 1.5 : PATH_SPEED) : rule(START.seasons.offPath, seasonOf(w).season, 1));
  const pts = [...c.path, { x: goal.x, y: goal.y }];
  while (step > 0 && pts.length) {
    const p = pts[0];
    const dx = p.x - c.x, dy = p.y - c.y, dist = Math.hypot(dx, dy);
    if (dist <= step) { c.x = p.x; c.y = p.y; step -= dist; pts.shift(); if (c.path.length) c.path.shift(); }
    else { c.x += (dx / dist) * step; c.y += (dy / dist) * step; step = 0; }
  }
  const reached = Math.hypot(goal.x - c.x, goal.y - c.y) < 0.05;
  c.inside = reached && goal.inside ? goal.uid : null;
  if (reached && !c.goalReached) { c.goalReached = true; arrive(w, c); }
}

/** Advance one tick (1/TICKS_PER_HOUR of an hour). Does nothing while a decision is pending. */
export function tick(w: World): void {
  if (w.status !== 'playing' || w.decisions.length) return;
  const dt = 1 / TICKS_PER_HOUR;
  const before = Math.floor(w.hour + 1e-6);
  const grid = blockedGrid(w);
  for(const c of alive(w)){
    if(bedridden(c))c.clinicRequestedAt??=w.hour;else c.clinicRequestedAt=undefined;
  }
  for (const c of alive(w)) {
    c.px = c.x; c.py = c.y;
    // Illness can interrupt the trip from the larder to the table. Finish that
    // meal in bed using the existing bedside-feeding rules, including food
    // already collected, rather than leaving it waiting for a table arrival.
    if (bedridden(c) && c.meal && c.meal.until === 0) {
      if (c.meal.got) { c.meal.at = null; c.meal.until = w.hour + 0.5; }
      else startMeal(w, c);
    }
    if (c.meal && c.meal.until > 0 && w.hour >= c.meal.until) finishMeal(w, c);
    const prev = c.activity;
    c.activity = activityFor(w, c);
    if (prev !== c.activity) c.goalKey = '';
    move(w, c, grid, dt);
    const hod = hourOfDay(w);
    if (hod >= 6 && hod < 18) flow(w, `time:${c.job == null ? 'laborer' : 'worker'}:${c.activity === 'working' && !c.goalReached ? 'walking' : c.activity}`, dt);
  }
  produce(w, dt);
  reconcileStock(w);
  w.hour = Math.round((w.hour + dt) * TICKS_PER_HOUR) / TICKS_PER_HOUR;
  if (Math.floor(w.hour + 1e-6) !== before) {
    hourly(w);
    if (w.foreman && w.status === 'playing' && (w.foremanDue || Math.floor(w.hour + 1e-6) % FOREMAN.every === 0)) runForeman(w);
  }
}

export function runHours(w: World, hours: number) { for (let i = 0; i < hours * TICKS_PER_HOUR; i++) tick(w); }

/** raise frontier strain (up to 100); nothing when the game is played without it (START.core.strain) */
function addStrain(w: World, n: number) { if (START.core.strain) w.strain = Math.min(100, w.strain + n); }

/** ease strain by a share of what it is now (boons can add to the share); returns the amount, rounded, for the log */
function ease(w: World, share: number): number {
  const s = Math.min(0.9, share + (hasPerk(w, 'postRider') ? 0.2 : 0));
  const amount = w.strain * s;
  w.strain = Math.max(0, w.strain - amount);
  return Math.round(amount);
}

/** testing: skip the research and recruiting a check isn't about — unlock every researched building and add settlers */
export function debugGrow(w: World, settlers: number) {
  for (const r of RESEARCH) { if (!w.research.done.includes(r.id)) w.research.done.push(r.id); for (const id of r.unlocks) if (!w.owned.includes(id)) w.owned.push(id); }
  const names = new Set(w.colonists.map(c => first(c)));
  while (alive(w).length < settlers) { const c = makeColonist(w, names); c.joinedDay = day(w); w.colonists.push(c); }
  w.stats.peakPop = Math.max(w.stats.peakPop, alive(w).length);
  assignBeds(w);
}
/** debugging: start a specific event job or an outbreak right now */
export function debugEvent(w: World, id: string) {
  if (id === 'flu') return outbreak(w);
  if (EVENTS.some(e => e.id === id)) { w.decisions.push({ kind: 'event', eventId: id }); return; }
  const def = JOB_EVENTS.find(j => j.id === id);
  if (def) spawnErrand(w, def);
}
