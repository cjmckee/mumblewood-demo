// DOM overlay: HUD, bottom sheet, decision modals. Talks to the sim only through commands.
import { LORE_BOOST, EventNeed, EventOption, BUILDINGS, membersOf, isGroup, BUILDING_BY_ID, EVENTS, RESEARCH, RESEARCH_BY_ID, BRANCHES_AFTER, JOB_NAMES, WANT_BY_ID, WantId, TRADE_NAMES, TRADE_ICON, PERK_BY_ID, TRADER_BY_ID, RESOURCES, TRAIT_BY_ID, ResourceId, SKILL_NAMES, JOB_KINDS, JobKind, WORK_KINDS, WorkKind, WORK_LABEL, WORK_ICON, Recipe, InputKey, inputName, recipeRate, batchHours, Stars, CATEGORIES } from '../sim/content';
import {
  World, Command, Decision, Colonist, prioOf, seasonYield, alive, avgMood, beds, buildingByUid, charterProgress, colonistById,
  day, hourOfDay, opinion, workersAt, MAX_DEPARTURES, sites, siteWork, remainingCost, storageCap, stored,
  keepsFresh, findSpot, canPlace, laborers, centerOf, built, Building, efficiencyAt, pathAt, MAP_SIZE, blockedReason, Errand, patientsAt, clinicAdmissions, lost, bedridden, spoilingFood, accepts, roomIn, FOODS, GOODS,
  recipesOf, recipeOn, optionOn, optionsOf, currentRecipe, orderedRecipes, INPUT_CAPACITY, OUTBOX_CAP, siteOk, rerollCost, REROLL_STEP, stockOf, recipeReach, charterHelpers, charterDef,
  costOf, researchLeft, researchStillNeeds, desks, feastCheck, mealTotal, drinkTotal,
  strainPerDay, footprint, standingOf, yieldIn, BREAKING, GRUMBLE, breakPoint, breakKindFor, inspired, STANDINGS, NeedKey, winterFuelPerDay,
  sellPrice, renownOf, pavilionOf, larderOf, FEAST_MEALS, charterCounted, charterRequirements, basicsDone, researchOpen, edibleTotal, storePrio, colonyName, nameFrom, NAME_MAX, wantMet, wantPenalty, wantSupported, wantGap, tradeOf, TRADE_DEFS, workPrio, hasWork,
  comfortsOf, frontierWear, draftSteps, patiencePerDay, patienceDaysLeft, canAbandon, runAccount,
} from '../sim/world';
import { charterPreview, metricRoutes, Route, draftLeadsTo, finalePlan } from '../sim/charterplan';
import { START, SEASONS, Season } from '../sim/scenario';
import { assess, rankForPlayer, Ranked, defsOf } from '../sim/advisor';
import { economy, Account } from '../sim/economy';
import type { IsoView, Picked } from '../render/iso';
import { icon } from './icons';
import { avatar } from './avatars';
import { buildingStatus, saleQuantity } from './status';
import { replaceMarkup, escapeHtml as esc } from './dom';
import { installTooltips } from './tooltips';
import { charterCompletionCard } from './charter-celebration';
import { finalCelebrationCard } from './final-celebration';
import { animateCharterScene } from './charter-scene';
import { NEED_NAMES, NEED_BUILD } from './needs';
import { Destination, buildingDestination, fixDestination, producers } from './navigation';
import { seasonOf, SEASON_NAMES } from '../sim/seasons';

const first = (c: Colonist) => c.name.split(' ')[0];
const sum = (o: Partial<Record<string, number>>) => Object.values(o).reduce<number>((n, v) => n + (v ?? 0), 0);
const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;
const goodLabel = (k: InputKey) => inputName(k);
/** how an ingredient option stands for a workshop: "have" (in stock, or something built makes it), "can" (could be made
 *  after building or drafting), "never" (nothing on this map makes it) */
function optionState(w: World, b: Building, r: ResourceId): 'have' | 'can' | 'never' {
  if (w.res[r] >= 1 || (b.inbox[r] ?? 0) >= 1 || built(w).some(x => recipesOf(x).some(q => q.output === r))) return 'have';
  return BUILDINGS.some(d => siteOk(w, d) && (d.recipes ?? []).some(q => q.output === r)) ? 'can' : 'never';
}
/** a good or a category with its icon, optionally with a count in front: "[icon]3 planks"; returns HTML */
const goodHtml = (k: InputKey, n?: number | string, label = goodLabel(k)) => `<span class="gd">${icon(k)}${n != null ? `${n} ` : ''}${esc(label)}</span>`;
const costHtml = (cost: Partial<Record<InputKey, number>>, w?: World) =>
  Object.entries(cost).map(([r, n]) => `<span class="${w && stockOf(w,r as InputKey) < n! ? 'cost-short' : ''}">${goodHtml(r as InputKey, n)}${w && stockOf(w,r as InputKey) < n! ? ' !' : ''}</span>`).join(', ') || 'free';
/** "2 [wood] + 1 [clay] → [bricks]" as HTML */
const recipeHtml = (r: Recipe) => `${Object.keys(r.take).length ? `${Object.entries(r.take).map(([k, n]) => goodHtml(k as InputKey, n)).join(' + ')} → ` : ''}${goodHtml(r.output, r.make > 1 ? r.make : undefined)}`;

function timeOfDay(h: number) {
  if (h < 6) return 'Night'; if (h < 12) return 'Morning'; if (h < 18) return 'Afternoon'; if (h < 22) return 'Evening'; return 'Night';
}
function activityText(w: World, c: Colonist) {
  const job = buildingByUid(w, c.job);
  switch (c.activity) {
    case 'sleeping': return 'Asleep';
    case 'dressing': return c.coatAction === 'store' ? 'Storing a warm coat' : 'Collecting a warm coat';
    case 'sulking': return 'Sulking';
    case 'working': return job ? BUILDING_BY_ID[job.def].name : 'Working';
    case 'idle': return 'Idle at the hearth';
    case 'leisure': return c.place != null && buildingByUid(w, c.place)?.def === 'tavern' ? 'At the tavern' : 'At the hearth';
    case 'eating': {
      if (c.meal && !c.meal.got) { const src = buildingByUid(w, c.meal.from); return `Fetching food${src ? ` from the ${BUILDING_BY_ID[src.def].name.toLowerCase()}` : ''}`; }
      const at = buildingByUid(w, c.meal?.at ?? null); return at && BUILDING_BY_ID[at.def].seats ? 'Eating in the dining hall' : 'Eating standing up';
    }
    case 'building': { const t = c.task; if (t?.kind === 'pave') return 'Laying a path'; const b = t && 'site' in t ? buildingByUid(w, t.site) : undefined; return b ? `Building the ${BUILDING_BY_ID[b.def].name.toLowerCase()}` : 'Building'; }
    case 'cleaning': return 'Cleaning the dining hall';
    case 'sick': { const at = buildingByUid(w, c.place); return `${c.illness?.name ?? 'Sick'} · ${at && BUILDING_BY_ID[at.def].patients ? 'at the clinic' : 'resting in bed'}`; }
    case 'errand': { const e = w.errands.find(x => x.id === c.errand); return e ? `Errand: ${e.title.toLowerCase()}` : 'On an errand'; }
    case 'hauling': {
      const t = c.task; if (!t) return 'Hauling';
      const r = RESOURCES.find(x => x.id === (t as { res: ResourceId }).res)?.name.toLowerCase() ?? 'goods';
      if (t.kind === 'supply') { const b = buildingByUid(w, t.to); return c.carrying ? `Carrying ${r} to the ${b ? BUILDING_BY_ID[b.def].name.toLowerCase() : 'workshop'}` : `Fetching ${r} for the ${b ? BUILDING_BY_ID[b.def].name.toLowerCase() : 'workshop'}`; }
      if (t.kind === 'deliver') { const b = buildingByUid(w, t.site); return c.carrying ? `Carrying ${r} to the ${b ? BUILDING_BY_ID[b.def].name.toLowerCase() : 'site'}` : `Fetching ${r} for the ${b ? BUILDING_BY_ID[b.def].name.toLowerCase() : 'site'}`; }
      return c.carrying ? `Carrying ${r} to storage` : `Collecting ${r}`;
    }
  }
}
const skillKinds = (c: Colonist) => (Object.keys(c.skills) as JobKind[]);
function topSkills(c: Colonist) { return [...skillKinds(c)].sort((a, b) => c.skills[b] - c.skills[a]).slice(0, 2).map(k => `${SKILL_NAMES[k].toLowerCase()} ${Math.floor(c.skills[k])}`).join(', '); }
function moodClass(m: number, sulking: boolean) { return sulking ? 'sulk' : m < BREAKING ? 'bad breaking' : m >= 60 ? 'good' : m >= 35 ? 'warn' : 'bad'; }

const personLink = (c: Colonist, portrait = true) => `<button type="button" class="text-link" data-act="colonist" data-arg="${c.id}">${portrait ? avatar(c,'avatar-mini') : ''}${esc(c.name)} →</button>`;
const moodDirection = (c: Colonist) => c.moodTarget > c.mood + 1 ? '↑' : c.moodTarget < c.mood - 1 ? '↓' : '↔';
const meter = (value: number, label: string) => `<meter min="0" max="100" value="${Math.max(0,Math.min(100,value))}" aria-label="${esc(label)}">${Math.round(value)}%</meter>`;
function matchesPerson(c: Colonist, filter: string) { return filter === 'ill' ? !!c.illness : filter === 'hungry' ? c.hunger < 25 : filter === 'unhoused' ? c.bed == null : filter === 'sulking' ? c.sulking : filter === 'free' ? c.job == null : true; }
const BREAK_LABEL: Record<string, string> = { sulk: '☁ Sulking', binge: '☁ Sulking after a binge', bender: '☁ On a bender', wander: '☁ Wandered off', brawl: '☁ After a brawl', smash: '☁ Smashed the workshop' };
function personState(c: Colonist, hour: number) {
  return [c.illness ? `✚ ${c.illness.name}` : '', c.hunger < 25 ? '⚠ Hungry' : '', c.bed == null ? '⌂ No bed' : '',
    c.sulking ? BREAK_LABEL[c.breakKind ?? 'sulk'] ?? '☁ Sulking' : '',
    !c.sulking && c.mood < BREAKING ? '⚡ Near breaking' : '', (c.inspiredUntil ?? -1) > hour ? '★ Inspired' : '',
  ].filter(Boolean).join(' · ');
}
function buildingGroup(id: string) { const d = BUILDING_BY_ID[id]; return d.storage ? 'storage' : d.beds || d.seats || d.decor || d.patients || ['hearth','tavern','stage','bathhouse'].includes(id) ? 'comfort' : d.job === 'cooking' || d.job === 'brewing' || d.job === 'foraging' || d.job === 'fishing' ? 'food' : 'work'; }

function logText(w: World, text: string) {
  const entities = [...w.colonists.map(c=>({name:c.name,act:'colonist',arg:String(c.id)})), ...BUILDINGS.map(b=>({name:b.name,act:'workplaces',arg:b.id}))].sort((a,b)=>b.name.length-a.name.length);
  let html = '', cursor = 0;
  while (cursor < text.length) {
    let found: typeof entities[number] | undefined, at = text.length;
    for (const e of entities) { const i = text.indexOf(e.name,cursor); if (i >= 0 && i < at) { found = e; at = i; } }
    html += esc(text.slice(cursor,at));
    if (!found) break;
    html += `<button type="button" class="text-link" data-act="${found.act}" data-arg="${found.arg}">${esc(found.name)}</button>`;
    cursor = at + found.name.length;
  }
  return html;
}

type Tab = 'colonists' | 'build' | 'buildings' | 'research' | 'ledger' | 'log' | 'menu';
const TABS: Tab[] = ['colonists', 'build', 'buildings', 'research', 'ledger', 'log', 'menu'];
type Detail = { kind: 'colonist' | 'building'; id: number } | null;
type GuideState = { state: 'new' | 'on' | 'off' | 'done'; seen: string[]; seed?: number };
/** every line the guide shows, in one place for review: short, plain words, no semicolons */
export const GUIDE_TEXT = {
  welcome: {
    title: 'Welcome to Mumblewood',
    lines: ['Your settlers have reached the frontier. Today, make camp.', 'Tomorrow the Crown sends your first charter. Finish three charters to win.'],
    go: 'Show me', skip: 'Skip tour',
  },
  items: { desk: 'Place a research desk', meet: 'Meet a settler', work: 'See their work', research: 'Start research' },
  place: 'Pick a spot. Settlers bring the wood and build it.',
  wants: 'Each settler wants a few things. Meet their wants to lift their mood.',
  mood: 'Happy settlers work well. Unhappy ones stop working, and very unhappy ones leave.',
  work: 'The foreman gives everyone work the charter needs. 1 comes first. Tap a number to set it yourself.',
  research: 'Research adds new buildings. Pick one.',
  play: 'Press play to let them build it.',
  study: 'Choose who studies at the desk.',
  ready: 'Camp is ready. The first charter comes tomorrow morning.',
  blueprint: 'Pick a new building for your town. Working on a charter earns you more.',
  charter: 'This is your goal. Each third you finish brings a new blueprint.',
};

const goodName = (r: ResourceId) => RESOURCES.find(x => x.id === r)!.name.toLowerCase();
/** Help chips are separate controls, so inspecting one never recruits a settler. */
const helpChip = (cls: string, label: string, kind: string, name: string, body: string, note = '') => `<button type="button" class="${cls} help-chip" data-help-kind="${esc(kind)}" data-help-name="${esc(name)}" data-help-body="${esc(body)}" data-help-note="${esc(note)}">${esc(label)}</button>`;
function wantChips(w: World, c: Colonist) {
  return (c.wants ?? []).map(id => {
    const d = WANT_BY_ID[id], met = wantMet(w, c, id);
    return helpChip(`want ${met ? 'met' : 'unmet'}`, `${d.name} ${met ? `✓ +${START.wants.met}` : `−${wantPenalty(w)}`}`, 'Personal want', d.name, d.desc, met ? `Met · +${START.wants.met} mood` : `Unmet · −${wantPenalty(w)} mood`);
  }).join('');
}
const GOOD_TRAITS = ['sunny', 'diligent', 'stoic'];
const BAD_TRAITS = ['grumbler', 'lazy', 'drama', 'hummer', 'vain', 'picky', 'glutton'];
const traitTone = (t: string) => GOOD_TRAITS.includes(t) ? 'good' : BAD_TRAITS.includes(t) ? 'bad' : 'plain';
const bestSkills = (c: Colonist, n = 3) => [...skillKinds(c)].sort((a, b) => c.skills[b] - c.skills[a] || Number(b === c.likes) - Number(a === c.likes)).slice(0, n);
const skillBar = (c: Colonist, k: JobKind) => `<div class="rc-skill${k === c.likes ? ' fav' : ''}">${icon(TRADE_ICON[k])}<span>${SKILL_NAMES[k]}${k === c.likes ? ' ♥' : ''}</span><i><b style="width:${c.skills[k] * 10}%"></b></i><em>${Math.floor(c.skills[k])}</em></div>`;
function recruitWant(w: World, id: WantId) {
  const d = WANT_BY_ID[id], ok = wantSupported(w, id);
  const later = START.wants.unmet[START.wants.unmet.length - 1];
  const note = `${ok ? 'Can be met here' : `Needs ${wantGap(w, id)}`} · mood +${START.wants.met} if met, −${wantPenalty(w)} if not${wantPenalty(w) < later ? ` (later −${later})` : ''}`;
  return helpChip(`rc-want ${ok ? 'ok' : 'no'}`, `${ok ? '✓' : '✗'} ${d.name}`, 'Personal want', d.name, d.desc, note);
}
const traitChip = (t: string) => helpChip(`rc-trait ${traitTone(t)}`, TRAIT_BY_ID[t].name, 'Trait', TRAIT_BY_ID[t].name, TRAIT_BY_ID[t].desc);
const feeChip = (w: World, c: Colonist) => c.fee ? `<em class="fee">${icon('gold')}${c.fee} gold${w.gold < c.fee ? ` · you have ${Math.floor(w.gold)}` : ''}</em>` : '';
/** Option A: a stat sheet with skill bars, want readiness and tinted traits. */
function recruitA(w: World, c: Colonist, i: number) {
  return `<article class="recruit rc">
    <b class="rc-head">${avatar(c)}<span class="rname">${esc(c.name)}</span>${feeChip(w, c)}</b>
    <div class="rc-skills">${bestSkills(c).map(k => skillBar(c, k)).join('')}</div>
    ${(c.wants ?? []).length ? `<div class="rc-row"><small>Wants</small>${(c.wants ?? []).map(id => recruitWant(w, id)).join('')}</div>` : ''}
    <div class="rc-row"><small>Traits</small>${c.traits.map(traitChip).join('')}</div>
    <small class="rc-foot">× ${esc(SKILL_NAMES[c.dislikes])}${tasteLine(c, false)}</small>
    <button type="button" class="act rc-take" data-act="resolve" data-arg="${i}" ${(c.fee ?? 0) > w.gold ? 'disabled' : ''}>${(c.fee ?? 0) > w.gold ? 'Not enough gold' : `Invite ${esc(c.name.split(' ')[0])}`}</button>
  </article>`;
}
const tasteLine = (c: Colonist, bold = true) => {
  const b = (r: ResourceId) => (bold ? `<b>${goodHtml(r)}</b>` : goodHtml(r));
  return c.tastes.loves.map((r, i) => ` · favourite ${b(r)}, not ${b(c.tastes.dislikes[i])}`).join('');
};
/** "", "needs an orchard hut (not drafted yet)" or "no honey on this map", for a recipe line */
function reachText(w: World, r: Recipe, forDraft: boolean) {
  const x = recipeReach(w, r);
  if (x.state === 'ready') return forDraft ? 'ready' : '';
  if (x.state === 'never') return `no ${inputName(x.input!)} on this map`;
  const b = BUILDING_BY_ID[x.via!].name.toLowerCase();
  return `needs ${/^[aeiou]/.test(b) ? 'an' : 'a'} ${b}`;
}
/** filled stars in the accent colour, missing ones dimmed, so ★★ reads as two of three */
const starHtml = (n: Stars) => `<span class="stars" aria-label="${n} of 3 stars">${'★'.repeat(n)}<s>${'★'.repeat(3 - n)}</s></span>`;

/** the panel's tabs: a glyph over a short name; counts sit on the glyph */
const TAB_NAME: Record<Tab, string> = { colonists: 'Settlers', build: 'Build', buildings: 'Buildings', research: 'Research', ledger: 'Stores', log: 'Log', menu: 'Menu' };
/** small stroke glyphs for the charter chips, route tiles and tabs */
const svg = (d: string, w = 2) => `<svg class="glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const PERSON_GLYPH = svg('<circle cx="12" cy="8" r="3.6"/><path d="M5 20c0-3.9 3.1-6.5 7-6.5s7 2.6 7 6.5"/>');
const MOOD_GLYPH = svg('<circle cx="12" cy="12" r="8.5"/><path d="M8.5 14.2c1 1.3 2.2 1.9 3.5 1.9s2.5-.6 3.5-1.9"/><path d="M9 9.6h.01M15 9.6h.01" stroke-width="2.6"/>');
const ROUTE_GLYPH: Record<'build' | 'study' | 'draft' | 'never', string> = {
  build: svg('<path d="M14 4l6 6M11 7l6 6M13 11l-9 9"/>', 3),
  study: svg('<path d="M4 5h6a2 2 0 0 1 2 2v13a2 2 0 0 0-2-2H4zM20 5h-6a2 2 0 0 0-2 2v13a2 2 0 0 1 2-2h6z"/>', 3),
  draft: svg('<rect x="6" y="3" width="12" height="18" rx="2"/>', 3),
  never: svg('<path d="M6 6l12 12M18 6 6 18"/>', 3.4),
};
const TAB_GLYPH: Record<Tab, string> = {
  colonists: svg('<circle cx="9" cy="8" r="3.2"/><path d="M3 19c0-3.4 2.7-5.6 6-5.6s6 2.2 6 5.6"/><path d="M16 5.2a3 3 0 0 1 0 5.6M18 13.8c1.8.7 3 2.4 3 5.2"/>'),
  build: svg('<path d="M14 4l6 6M11 7l6 6M13 11l-9 9"/>'),
  ledger: svg('<path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M9 9h6M9 13h6"/>'),
  buildings: svg('<path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-5h4v5"/>'),
  research: svg('<path d="M4 5h6a2 2 0 0 1 2 2v13a2 2 0 0 0-2-2H4zM20 5h-6a2 2 0 0 0-2 2v13a2 2 0 0 1 2-2h6z"/>'),
  log: svg('<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>'),
  menu: svg('<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3.5 17.5a1.8 1.8 0 0 0 2.5 2.5l5.8-5.8a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.3-.3-.3-2.3z"/>'),
};
const LABORER_GLYPH = svg('<path d="M4 8l8-4 8 4v9l-8 4-8-4z"/><path d="M4 8l8 4 8-4M12 12v9"/>');
const HEARTH_GLYPH = svg('<path d="M12 3c1 3 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3.5 2-4.5.3 1.5 1 2.5 2 3 0-3-1-5 1-8.5z"/><path d="M5 21h14"/>');
const MOOD_TREND: Record<string, string> = { '↑': '▲', '↓': '▼', '↔': '' };
const CATALOG_GROUP = { food: 'Food & drinks', work: 'Production', comfort: 'Homes & comfort', storage: 'Storage' };
const SPOIL_GLYPH = svg('<circle cx="12" cy="13" r="7.5"/><path d="M12 9v4l2.5 2M9 3h6"/>');
const FRESH_GLYPH = svg('<path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9"/>');
const EYE_GLYPH = svg('<path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>');
const STAFF_GLYPH = svg('<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/>', 3);
const CLOCK_GLYPH = svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>');
const STRAIN_GLYPH = svg('<path d="M3 18 9 9l4 5 3-4 5 8z"/>');
const CHEVRON_UP = svg('<path d="M6 15l6-6 6 6"/>', 2.6);
const CHEVRON_DOWN = svg('<path d="M6 9l6 6 6-6"/>', 2.6);
const ARROW_GLYPH = svg('<path d="M5 12h13M13 6l6 6-6 6"/>', 2.4);
const TARGET_GLYPH = svg('<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.5"/>');
const CHECK_GLYPH = svg('<path d="M5 12.5 10 17 19 7"/>', 3.4);
const LOCK_GLYPH = svg('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>', 2.6);
/** what each study is about, as an icon: the building it unlocks or speeds up */
const RESEARCH_ICON: Record<string, string> = {
  cookery: 'kitchen', messhall: 'dining', physick: 'clinic', warehousing: 'storehouse', gardening: 'flowerbed', masonry: 'bench',
  smoking: 'dock', salting: 'smokedFish', rotation: 'field', milling: 'mill', malting: 'brewery', cellaring: 'tavern',
  joinery: 'sawmill', roads: 'lantern', handcarts: 'stockpile', foraging: 'forager', preserving: 'cellar', herblore: 'herbgarden', quarantine: 'clinic',
};
const STAR_GLYPH = '<svg class="glyph" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2l3 7 7 .6-5.3 4.6 1.7 7.3L12 17.8 5.6 21.5l1.7-7.3L2 9.6 9 9z"/></svg>';
const BOX_GLYPH = svg('<path d="M4 8l8-4 8 4v9l-8 4-8-4z"/><path d="M4 8l8 4 8-4M12 12v9"/>');
const TROPHY_GLYPH = svg('<path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M9 20h6"/>');
const SKULL_GLYPH = svg('<circle cx="12" cy="11" r="7"/><path d="M9 11h.01M15 11h.01M10 18v3M14 18v3"/>');
const SAVE_GLYPH = svg('<path d="M5 4h11l3 3v13H5z"/><path d="M8 4v5h7V4M8 20v-6h8v6"/>');
const PLUS_GLYPH = svg('<path d="M12 5v14M5 12h14"/>', 2.4);
const HELP_GLYPH = svg('<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17h.01"/>');
const LABEL_GLYPH = svg('<path d="M4 7h10l4 5-4 5H4z"/>');
const MOTION_GLYPH = svg('<path d="M3 12h4l3-7 4 14 3-7h4"/>');
const DICE_GLYPH = svg('<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M9 9h.01M15 15h.01M15 9h.01M9 15h.01M12 12h.01" stroke-width="2.8"/>');
const CATEGORY_MEMBERS = { meal: membersOf('meal'), drink: membersOf('drink'), fine: membersOf('fine'), remedy: membersOf('remedy'), rawFood: membersOf('rawFood') };
/** a cornerstone's icon: the building or good it's about, where there is one */
const CORNERSTONE_ICON: Record<string, string> = {
  communalPot: 'stew', warmHearth: 'wood', hearthSongs: 'tavern', homesteaders: 'cottage', hearthkeepers: 'wood', lumberGuild: 'woodcutter',
  rentCollector: 'gold', pilgrimsRoad: 'caravan', rootCellars: 'cellar', merchantsFavour: 'caravan', openRoad: 'leanto',
  brewersGuild: 'brewery', fishingRights: 'dock', masonsLodge: 'sawmill', bakersRow: 'bakery', crownsFavour: 'gold', barnRaising: 'carpenter', ironWill: 'statue',
};
const PREFS_KEY = 'mumblewood.ui.prefs.v1';
type Prefs = { labels: 'all' | 'selected'; calm: boolean };
function loadPrefs(): Prefs { try { return { labels: 'all', calm: false, ...JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') }; } catch { return { labels: 'all', calm: false }; } }
const CHARTER_DISPLAY_KEY = 'mumblewood.ui.charter-collapsed.v1';
function initialCharterCollapsed() {
  try {
    const preference = localStorage.getItem(CHARTER_DISPLAY_KEY);
    if (preference === 'true' || preference === 'false') return preference === 'true';
  } catch { /* UI preferences are optional when storage is unavailable. */ }
  return window.matchMedia('(max-width: 600px)').matches;
}

/** the night skip's mark on the speed button */
const MOON = '<svg class="moon" viewBox="0 0 16 16" aria-hidden="true"><path d="M10.5 2.2a6 6 0 1 0 3.3 9.6A5 5 0 0 1 10.5 2.2z" fill="currentColor"/></svg>';

export class UI {
  tab: Tab = 'colonists';
  open = false;
  detail: Detail = null;
  speed = 1;
  /** everyone is asleep and the night is running faster (main.ts) */
  nightSkip = false;
  private charterCollapsed = initialCharterCollapsed();
  private lastHud = ''; private lastSheet = ''; private lastModal = ''; private lastPlaceBar = ''; private lastPeekBar = '';
  /** a pointer is down on a panel: the routine refresh waits, so the button under it isn't swapped out mid-tap */
  private pressing = false;
  onSpeed: (s: number) => void = () => {};
  onRestart: () => void = () => {};
  /** run history from this browser, shown on the end screen */
  profile: { runs: { result: string; day: number; charters: number; at?: string; name?: string }[]; guide?: GuideState; /** browser checks only: colonies start without the tour */ noTour?: boolean } = { runs: [] };
  /** the profile changed and should be saved (the guide moved on) */
  onProfile: () => void = () => {};
  private lastCoach = '';
  private picking: number | null = null; // errand id whose colonist picker is open
  /** the pavilion whose larder release is waiting for a second tap */
  private releaseArm: number | null = null;
  /** the abandon-charter button has been tapped once and asks again */
  private abandonArm = false;
  /** a saved run was found on boot: the game waits on the welcome-back card */
  resumeOpen = false;
  resumeSavedAt = '';
  onResume: () => void = () => {};
  /** "start a new colony" asks once before throwing away the run in progress */
  private confirmNew = false;
  private strainOpen = false;
  private help: string | null = null;
  private dialogKey = '';
  private celebrationStarted = new WeakMap<Decision, number | null>();
  private finaleStarted = new WeakMap<World, number | null>();
  private finalePeeking = new WeakSet<World>();
  /** Reloading a finished settlement shows the completed illustration, without replaying the win. */
  resumeFinale(w: World) { if (w.status === 'won') this.finaleStarted.set(w, null); }
  resetForNewSettlement() {
    this.detail = null; this.open = false; this.resumeOpen = false;
    this.strainOpen = false; this.help = null; this.picking = null;
    this.confirmNew = false; this.peeking = false;
    this.nameInit = ''; this.nameDraft = null; this.nameSeed = -1;
    this.lastModal = ''; this.lastSheet = ''; this.lastPlaceBar = ''; this.lastPeekBar = ''; this.dialogKey = '';
  }
  private colonistFilter = 'all';
  /** the decision card is hidden so the player can look at the colony; play stays paused until they choose */
  private peeking = false;
  /** settings from the Menu tab, kept in this browser apart from the save */
  prefs: Prefs = loadPrefs();
  /** naming the colony after the first charter: the suggested name shown, and what's typed */
  private nameInit = ''; private nameDraft: string | null = null; private nameSeed = -1;
  /** the trade order being put together: amounts to buy and sell, and blueprints, for the caravan that's here */
  private order: { key: string; buy: Record<string, number>; sell: Record<string, number>; bps: string[] } = { key: '', buy: {}, sell: {}, bps: [] };
  /** the research tree's selected project */
  private researchPick: string | null = null;
  /** the recipe input whose options are open under its row, as "building:recipe:input" */
  private optsOpen: string | null = null;
  /** Issues: rows opened to show their evidence and other fixes; every row shown, not the first five; the last order */
  private allIssues = false;
  private issueOrder: string[] = [];
  private issueSig = '';
  private peekKey = '';
  /** the HUD shows every good, not the grouped totals */
  allGoods = false;
  /** the colonists tab: the roster, or everyone's work grid */
  private colonistView: 'list' | 'work' = 'list';
  private buildingFilter = 'all';
  private catalogGroup = 'all';
  private destination: Destination | null = null;
  private peopleFilter: number[] | null = null;
  private resource: InputKey | 'gold' | null = null;
  private anchor: string | null = null;
  private sheetKey = '';
  private sheetScroll = new Map<string, number>();
  private returnFocus: { act: string; arg: string } | null = null;
  get blocksSimulation() { const w0 = this.getWorld(); return this.guideWelcome(w0) || (w0.status === 'playing' && !w0.decisions.length && alive(w0).some(c => c.settling)) || this.strainOpen || this.picking != null || this.help != null || this.naming(this.getWorld()); }
  /** the first charter is picked and the colony hasn't been named yet */
  private naming(w: World) { return w.status === 'playing' && !w.named && !!(w.charter || w.chartersDone.length) && !this.resumeOpen; }

  private dismissDialog() {
    if (this.getWorld().decisions.length || this.resumeOpen || this.getWorld().status !== 'playing') return;
    this.strainOpen = false; this.picking = null; this.help = null;
    this.render(true);
  }

  private keyboard(e: KeyboardEvent) {
    const modal = this.root.querySelector<HTMLElement>('#modal')!;
    if (modal.hidden) {
      if (e.key === 'Escape' && this.peeking) { this.peeking = false; this.render(true); return; }
      if (e.key === 'Escape') { this.view.placing = null; this.view.pathMode = false; this.open = false; this.detail = null; this.render(true); }
      return;
    }
    if (e.key === 'Escape') { e.preventDefault(); this.dismissDialog(); }
    if (e.key !== 'Tab') return;
    const controls = [...modal.querySelectorAll<HTMLElement>('button:not(:disabled), summary, select, input:not(:disabled), [tabindex="0"]')].filter(el => el.getClientRects().length);
    const at = controls.indexOf(document.activeElement as HTMLElement);
    if (!controls.length) { e.preventDefault(); modal.focus(); }
    else if (e.shiftKey && at <= 0) { e.preventDefault(); controls[controls.length - 1].focus(); }
    else if (!e.shiftKey && (at === controls.length - 1 || at < 0)) { e.preventDefault(); controls[0].focus(); }
  }

  constructor(private root: HTMLElement, private getWorld: () => World, private send: (c: Command) => string | null, private view: IsoView) {
    currentUI = this;
    installTooltips(root);
    // the colony name being typed: kept without redrawing the card; Enter founds it
    root.addEventListener('input', e => { const t = e.target as HTMLElement; if (t instanceof HTMLInputElement && t.dataset.nameInput != null) this.nameDraft = t.value; });
    root.addEventListener('keydown', e => { const t = e.target as HTMLElement; if (e.key === 'Enter' && t instanceof HTMLInputElement && t.dataset.nameInput != null) { e.preventDefault(); (root.querySelector('[data-act=name-ok]') as HTMLElement | null)?.click(); } });
    root.addEventListener('click', e => { if (!(e.target instanceof HTMLSelectElement) && !(e.target instanceof HTMLInputElement)) this.click(e); });
    // a tap is press then release on the same element; a redraw in between replaces it and the click never lands
    root.addEventListener('pointerdown', e => { if ((e.target as HTMLElement).closest?.('#hud,#sheet,#placebar,#modal,#peekbar')) this.pressing = true; }, true);
    // the guide's line follows its target as panels scroll and the window changes size
    root.addEventListener('scroll', () => this.placeGuide(), true);
    window.addEventListener('resize', () => this.placeGuide());
    const release = () => { if (this.pressing) setTimeout(() => { this.pressing = false; }, 0); };
    window.addEventListener('pointerup', release, true); window.addEventListener('pointercancel', release, true);
    window.addEventListener('keydown', e => this.keyboard(e));
    root.addEventListener('change', e => {
      const input=e.target;if(!(input instanceof HTMLInputElement)||!input.hasAttribute('data-production-limit')){this.click(e);return;}
      const raw=input.value.trim(),limit=raw===''?null:Number(raw);
      const err=this.send({type:'productionLimit',building:Number(input.dataset.building),output:input.dataset.output as ResourceId,limit});
      if(err)this.toast(err);this.render(true);
    });
    view.onPick = p => this.picked(p);
    view.onPathTap = (x, y) => {
      const w = this.getWorld();
      const cur = pathAt(w, x, y);
      if (cur === 2) { this.toast('There\u2019s already a path here.'); return; }
      const err = this.send({ type: 'path', x, y, on: cur === 0 });
      if (err) this.toast(err);
      this.render(true);
    };
  }

  private panel(tab: Tab) {
    if (tab === 'colonists') this.colonistFilter = 'all';
    this.tab = tab; this.open = true; this.detail = null; this.view.selected = null;
    this.destination = null; this.peopleFilter = null; this.resource = null;
    this.strainOpen = false; this.picking = null; this.help = null;
  }

  private navigate(d: Destination) {
    this.panel(d.kind === 'people' ? 'colonists' : d.kind === 'food' ? 'ledger' : d.kind === 'research' ? 'research' : d.kind === 'catalog' ? 'build' : 'buildings');
    if (d.kind === 'building') this.picked({ kind: 'building', id: d.id });
    else if (d.kind === 'food') this.anchor = 'food-rules';
    else if (d.kind !== 'research') this.destination = d;
  }

  /** the alerts on the map: two or three words each, with the faces of who it's about; tap goes to the fix */
  private renderAlerts(w: World, force: boolean) {
    let el = this.root.querySelector<HTMLElement>('#alerts');
    if (!el) { el = document.createElement('div'); el.id = 'alerts'; el.setAttribute('role', 'region'); el.setAttribute('aria-label', 'Alerts'); this.root.querySelector('#sheet')!.before(el); }
    const all = this.started(w) ? this.rankedIssues(w).filter(c => c.id !== 'slack') : [];
    const max = this.allIssues ? all.length : 4;
    const pill = (c: Ranked) => {
      const ppl = c.personIds.map(id => colonistById(w, id)).filter((p): p is Colonist => !!p);
      const fix = c.fixes[0] ? fixDestination(w, c.fixes[0]).label : c.id === 'stretched' ? 'Laborers' : ppl.length ? 'See who' : 'Stores';
      const title = c.title.replace(/^\d+\s+/, '').replace(/^./, ch => ch.toUpperCase());
      return `<button type="button" class="alert ${c.level}" data-act="alert" data-arg="${c.id}" aria-label="${esc(`${title}. ${fix}`)}">
        <span class="al">${alertLabel(c)}</span>${ppl.length ? `<span class="faces">${ppl.slice(0, 3).map(p => avatar(p, 'avatar-mini')).join('')}${ppl.length > 3 ? `<em>+${ppl.length - 3}</em>` : ''}</span>` : ''}
        <span class="atip" aria-hidden="true"><b>${esc(title)}</b><span>${esc(c.evidence)}</span>${concernFacts(w, c) ? `<span class="ifacts">${concernFacts(w, c)}</span>` : ''}<i>${esc(fix)} →</i></span></button>`;
    };
    const html = all.slice(0, max).map(pill).join('')
      + (all.length > 4 ? `<button type="button" class="alert more" data-act="issues-all" aria-expanded="${this.allIssues}">${this.allIssues ? 'Fewer' : `+${all.length - max} more`}</button>` : '');
    if (force || html !== this.lastAlerts) {
      replaceMarkup(el, html); this.lastAlerts = html;
      const ids = new Set(all.map(c => c.id));
      for (const b of el.querySelectorAll<HTMLElement>('.alert[data-act=alert]')) if (!this.alertIds.has(b.dataset.arg!)) b.classList.add('enter');
      this.alertIds = ids;
    }
    el.hidden = !all.length;
  }
  private lastAlerts = '';
  private flash: number | null = null;
  private alertIds = new Set<string>();
  /** alerts wait until the camp is up and the first settlers have settled in */
  private started(w: World) { return !this.naming(w) && !alive(w).some(c => c.settling); }

  /** the player's concerns in a steady order: re-sorted only when one appears, goes or changes colour */
  rankedIssues(w: World): Ranked[] {
    const r = rankForPlayer(w);
    const sig = r.map(c => c.id + c.level).sort().join(',');
    if (sig !== this.issueSig) { this.issueSig = sig; this.issueOrder = r.map(c => c.id); }
    return this.issueOrder.map(id => r.find(c => c.id === id)).filter((c): c is Ranked => !!c);
  }



  private destinationList(w: World) {
    const d = this.destination;
    if (!d) return '';
    if (d.kind === 'workplaces') return `<button type="button" class="ghost" data-act="tab" data-arg="buildings">← Buildings</button><h3>${esc(d.label)}</h3><div class="rows">${w.buildings.filter(b => d.defs.includes(b.def)).map((b, i, all) => { const same = all.filter(x => x.def === b.def); const n = same.length > 1 ? ` ${same.indexOf(b) + 1}` : ''; const crew = workersAt(w, b.uid);
        return `<button type="button" class="row compact" data-act="building" data-arg="${b.uid}"><span class="who"><b>${icon(b.def)} ${esc(BUILDING_BY_ID[b.def].name)}${n}</b><small>${buildingStatus(w, b).warning ? '⚠ ' : ''}${esc(buildingStatus(w, b).label)}</small></span><span class="crew">${crew.map(c => avatar(c, 'avatar-mini')).join('')}→</span></button>`; }).join('') || `<p class="empty">No buildings here yet.</p><button type="button" class="ghost" data-act="catalog-help" data-arg="${d.defs[0]}">Find blueprint →</button>`}</div>`;
    if (d.kind === 'catalog') {
      const def = BUILDING_BY_ID[d.def];
      const available = w.owned.includes(d.def);
      return `<button type="button" class="ghost" data-act="tab" data-arg="build">← Build</button><h2>${icon(d.def)} ${esc(def.name)}</h2><p>${esc(def.blurb)}</p><p>${costHtml(def.cost,w)}</p>${available ? `<button type="button" class="act" data-act="build" data-arg="${d.def}">Place</button>` : `<p class="warnline">Needs a blueprint.</p>`}`;
    }
    return '';
  }

  private picked(p: Picked | null) {
    this.view.selected = p;
    if (!p) { this.detail = null; this.render(true); return; }
    this.detail = { kind: p.kind, id: p.id };
    const subject = p.kind === 'building' ? buildingByUid(this.getWorld(), p.id) : colonistById(this.getWorld(), p.id);
    if (subject) { const at = p.kind === 'building' ? centerOf(subject as Building) : subject; this.view.focus(at.x, at.y); }
    this.tab = p.kind === 'building' ? 'buildings' : 'colonists';
    this.open = true;
    this.render(true);
  }

  toast(text: string) {
    const t = this.root.querySelector('#toast') as HTMLElement;
    t.textContent = text; t.hidden = false; t.classList.remove('enter'); void t.offsetWidth; t.classList.add('enter');
    clearTimeout((t as any)._h); (t as any)._h = setTimeout(() => (t.hidden = true), 2600);
  }

  private click(e: Event) {
    const el = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
    if (!el) return;
    const act = el.dataset.act!, arg = el instanceof HTMLSelectElement ? el.value : el.dataset.arg ?? '';
    const w = this.getWorld();
    switch (act) {
      case 'charter-toggle':
        this.charterCollapsed = !this.charterCollapsed;
        try { localStorage.setItem(CHARTER_DISPLAY_KEY, String(this.charterCollapsed)); } catch { /* Keep the session preference. */ }
        break;
      case 'help': this.help = arg; this.abandonArm = false; break;
      case 'abandon': {
        if (!this.abandonArm) { this.abandonArm = true; this.lastModal = ''; break; }
        this.abandonArm = false;
        const err = this.send({ type: 'abandonCharter' });
        if (err) this.toast(err); else { this.help = null; this.toast('Charter abandoned. Pick another.'); }
        break;
      }
      case 'guide-start': this.guideSet('on'); this.speed = 0; this.onSpeed(0); break; // the tour runs paused; the player presses play when there's building to do
      case 'guide-skip': this.guideSet('off'); break;
      case 'guide-next': this.guideSee(arg); break;
      case 'guide-replay': this.guideSet('new', true); this.open = false; this.detail = null; break;
      case 'help-close': this.help = null; break;
      case 'colonist-filter': this.colonistFilter = arg; break;
      case 'colonist-view': this.colonistView = arg === 'work' ? 'work' : 'list'; break;
      case 'prio': { const [cid, k] = arg.split(':'); const c = colonistById(this.getWorld(), Number(cid)); if (c) { const cur = prioOf(this.getWorld(), c, k as WorkKind); this.send({ type: 'prio', colonist: c.id, work: k as WorkKind, level: cur === 0 ? 1 : cur === 4 ? 0 : cur + 1 }); if (this.guideActive(this.getWorld())) this.guideSee('work'); } break; }
      case 'settle': this.send({ type: 'settle', colonist: Number(arg) }); break;
      case 'building-filter': this.buildingFilter = arg; break;
      case 'catalog-group': this.catalogGroup = arg; break;
      case 'jobs': this.anchor = 'person-jobs'; break;
      case 'review-jobs': this.panel('colonists'); break;
      case 'speed': this.speed = Number(arg); this.onSpeed(this.speed); break;
      case 'tab':
        if (this.tab === arg && this.open && !this.detail && !this.destination && !this.peopleFilter) this.open = false;
        else { this.tab = arg as Tab; this.open = true; }
        this.detail = null; this.destination = null; this.peopleFilter = null; this.view.selected = null; break;
      case 'close': this.open = false; this.detail = null; this.view.selected = null; break;
      case 'back': this.detail = null; this.view.selected = null; break;
      case 'colonist': this.picked({ kind: 'colonist', id: Number(arg) }); break;
      case 'building': this.picked({ kind: 'building', id: Number(arg) }); break;
      case 'fix': { const [id, index] = arg.split(':'); const fix = rankForPlayer(w).find(c => c.id === id)?.fixes[Number(index)]; if (fix) this.navigate(fixDestination(w, fix)); break; }
      case 'issue-people': { const people = rankForPlayer(w).find(c => c.id === arg)?.personIds ?? []; this.panel('colonists'); this.peopleFilter = people; break; }
      case 'workplaces': { const defs = arg.split(','); this.navigate({ kind: 'workplaces', defs, label: defs.length === 1 ? BUILDING_BY_ID[defs[0]]?.name ?? 'Workplaces' : 'Workplaces' }); break; }
      case 'construction': this.panel('buildings'); this.buildingFilter = 'sites'; break;
      case 'catalog-help': this.navigate(buildingDestination(w, arg)); break;
      case 'source': {
        const defs = producers(arg as InputKey), existing = w.buildings.filter(b => defs.includes(b.def));
        if (existing.length) this.navigate({ kind: 'workplaces', defs, label: `Sources of ${inputName(arg as InputKey)}` });
        else { const def = defs.find(d => w.owned.includes(d)) ?? defs[0]; if (def) this.navigate(buildingDestination(w, def)); }
        break;
      }
      case 'resource': this.panel('ledger'); this.resource = arg as InputKey | 'gold'; this.anchor = `${arg === 'gold' || !RESOURCES.some(r => r.id === arg) ? 'account' : 'resource'}-${arg}`; break;
      case 'pref': { const [k, v] = arg.split(':'); if (k === 'labels') this.prefs.labels = v as Prefs['labels']; if (k === 'calm') this.prefs.calm = !!v;
        try { localStorage.setItem(PREFS_KEY, JSON.stringify(this.prefs)); } catch { /* optional */ } this.applyPrefs(); break; }
      case 'name-roll': this.nameInit = nameFrom((Math.random() * 2 ** 32) >>> 0); this.nameDraft = null; this.lastModal = ''; break;
      case 'name-ok': this.send({ type: 'name', name: this.nameDraft ?? this.nameInit }); this.nameDraft = null; this.nameInit = ''; this.lastModal = ''; break;
      case 'all-goods': this.allGoods = !this.allGoods; break;
      case 'issues-all': this.allIssues = !this.allIssues; break;
      case 'ledger-laborers': this.panel('colonists'); this.colonistView = 'work'; this.anchor = 'laborers'; break;
      case 'research-open': this.panel('research'); this.researchPick = null; break;
      case 'alert': {
        // an alert goes where it can be fixed: its first fix, or the people it's about
        const c = rankForPlayer(w).find(x => x.id === arg); if (!c) break;
        if (c.fixes[0]) this.navigate(fixDestination(w, c.fixes[0]));
        else if (c.id === 'stretched' || c.id === 'slack') { this.panel('colonists'); this.colonistView = 'work'; this.anchor = 'laborers'; }
        else if (c.personIds.length) { this.panel('colonists'); this.peopleFilter = c.personIds; }
        else this.panel('ledger');
        break;
      }
      case 'research-pick': this.researchPick = this.researchPick === arg ? null : arg; break;
      case 'study': { const err = this.send({ type: 'study', id: arg }); if (err) this.toast(err); this.lastModal = ''; break; }
      case 'peek': this.peeking = true; this.lastModal = ''; break;
      case 'peek-back': this.peeking = false; this.lastModal = ''; break;
      case 'finale-peek': this.finalePeeking.add(w); this.lastModal = ''; break;
      case 'finale-back': this.finalePeeking.delete(w); this.lastModal = ''; break;
      case 'storage-help': this.navigate(buildingDestination(w, 'storehouse', true)); break;
      case 'food-rules': this.navigate({ kind: 'food', label: 'Food rules' }); break;
      case 'need': { const def = arg === 'table' ? 'dining' : NEED_BUILD[arg as NeedKey]; this.navigate(buildingDestination(w, def, !['shelter', 'surroundings', 'warmth'].includes(arg))); break; }
      case 'build': this.startPlacing(arg); break;
      case 'place-confirm': {
        const pl = this.view.placing; if (!pl) break;
        const err = this.send({ type: 'place', def: pl.def, x: pl.x, y: pl.y, rot: pl.rot ?? 0 });
        if (err) { this.toast(err); break; }
        this.view.placing = null;
        this.toast(laborers(w).length ? 'Placed. Laborers will build it.' : 'Placed · no laborers free');
        break;
      }
      case 'place-cancel': this.view.placing = null; break;
      case 'place-rotate': this.rotatePlacing(); break;
      case 'paths': this.view.pathMode = true; this.view.placing = null; this.open = false; this.detail = null; break;
      case 'paths-done': this.view.pathMode = false; this.open = true; this.tab = 'build'; this.detail = null; break;
      case 'release-stash': {
        // a second tap confirms: the larder goes back to storage
        const uid = Number(arg);
        if (this.releaseArm !== uid) { this.releaseArm = uid; this.lastSheet = ''; break; }
        this.releaseArm = null; const err = this.send({ type: 'releaseStash', building: uid }); if (err) this.toast(err); else this.toast('The larder is back in storage.'); break;
      }
      case 'cancel-site': { const err = this.send({ type: 'cancel', building: Number(arg) }); if (err) this.toast(err); this.detail = null; this.view.selected = null; break; }
      case 'assign': { const [cid, bid] = arg.split(':').map(x => (x === 'none' ? null : Number(x))); const err = this.send({ type: 'assign', colonist: cid!, building: bid }); if (err) this.toast(err); else if (bid != null) this.flash = cid; break; }
      case 'store-preset': { const [bid, m] = arg.split(':'); this.send({ type: 'storageFilter', building: Number(bid), allow: m === 'food' ? FOODS : m === 'goods' ? GOODS : null }); break; }
      case 'recipe-priority': { const [building,recipe,delta]=arg.split(':').map(Number);this.send({type:'recipePriority',building,recipe,delta:delta as -1|1});break; }
      case 'recipe-options': { this.optsOpen = this.optsOpen === arg ? null : arg; this.lastSheet = ''; break; }
      case 'option-toggle': { const [bid, k, g] = arg.split(':'); const b = buildingByUid(w, Number(bid)); if (!b) break; this.send({ type: 'toggleOption', building: b.uid, key: k as InputKey, good: g as ResourceId, on: !optionOn(b, k as InputKey, g as ResourceId) }); break; }
      case 'recipe-toggle': { const [bid, i] = arg.split(':').map(Number); const b = buildingByUid(w, bid); if (!b) break; this.send({ type: 'toggleRecipe', building: bid, recipe: i, on: !recipeOn(b, i) }); break; }
      case 'trade': { const [cid, t] = arg.split(':'); const err = this.send({ type: 'trade', colonist: Number(cid), trade: t === 'none' ? null : t as JobKind }); if (err) this.toast(err); break; }
      case 'pause': { const [bid, on] = arg.split(':').map(Number); this.send({ type: 'pause', building: bid, paused: on === 1 }); break; }
      case 'work-prio': { const [bid, m] = arg.split(':').map(Number); this.send({ type: 'workPriority', building: bid, prio: m as 0 | 1 | 2 }); break; }
      case 'store-prio': { const [bid, m] = arg.split(':').map(Number); this.send({ type: 'storagePriority', building: bid, prio: m as 0 | 1 | 2 }); break; }
      case 'store-item': {
        const [bid, r] = arg.split(':'); const b = buildingByUid(w, Number(bid)); if (!b) break;
        const cur = b.allow ?? RESOURCES.map(x => x.id);
        const next = cur.includes(r as ResourceId) ? cur.filter(x => x !== r) : [...cur, r as ResourceId];
        if (!next.length) { this.toast('Storage has to take something.'); break; }
        this.send({ type: 'storageFilter', building: b.uid, allow: next }); break;
      }
      case 'food': { const f = arg as ResourceId; this.send({ type: 'foodRule', food: f, allowed: w.forbidden.includes(f) }); break; }
      case 'auto': this.send({ type: 'autoAssign' }); this.toast(w.foreman ? 'Work reset. The foreman has everyone again.' : 'Work reset.'); break;
      case 'foreman': this.send({ type: 'foreman', on: arg === 'on' }); this.toast(arg === 'on' ? 'The foreman is back at work.' : 'The foreman steps aside. Work is all yours.'); break;
      case 'hand-back': {
        const [k, id] = arg.split(':');
        if (k === 'all') { for (const c of alive(w)) if (c.handSet) this.send({ type: 'handBack', colonist: c.id }); for (const b of w.buildings) if (b.handPrio || b.handRecipes) this.send({ type: 'handBack', building: b.uid }); }
        else this.send(k === 'c' ? { type: 'handBack', colonist: Number(id) } : { type: 'handBack', building: Number(id) });
        this.toast('Handed back to the foreman.'); break;
      }
      case 'resolve': this.send({ type: 'resolve', option: Number(arg) }); this.lastModal = ''; break;
      case 'reroll': { const err = this.send({ type: 'reroll' }); if (err) this.toast(err); this.lastModal = ''; break; }
      case 'trade-buy': { const [r, n] = arg.split(':'); const err = this.send({ type: 'buy', res: r as ResourceId, n: Number(n) }); if (err) this.toast(err); this.lastModal = ''; break; }
      case 'tq': { const [side, r, d] = arg.split(':'); const book = side === 'buy' ? this.order.buy : this.order.sell; const t = w.caravan;
        const max = side === 'buy' ? t?.stock[r as ResourceId]?.n ?? 0 : saleQuantity(START.trade.sellCap, Math.floor(w.res[r as ResourceId]), START.trade.sellCap - (t?.sold[r as ResourceId] ?? 0));
        book[r] = Math.max(0, Math.min(max, (book[r] ?? 0) + Number(d))); if (!book[r]) delete book[r]; this.lastModal = ''; break; }
      case 'tq-bp': { const o = this.order; o.bps = o.bps.includes(arg) ? o.bps.filter(x => x !== arg) : [...o.bps, arg]; this.lastModal = ''; break; }
      case 'trade-go': {
        // sell first so the gold is there, then buy, then blueprints; the order empties
        const o = this.order, errs: string[] = [];
        for (const [r, q] of Object.entries(o.sell)) { const e = this.send({ type: 'sell', res: r as ResourceId, n: q }); if (e) errs.push(e); }
        for (const [r, q] of Object.entries(o.buy)) { const e = this.send({ type: 'buy', res: r as ResourceId, n: q }); if (e) errs.push(e); }
        for (const id of o.bps) { const e = this.send({ type: 'buyBlueprint', id }); if (e) errs.push(e); }
        this.order = { key: o.key, buy: {}, sell: {}, bps: [] };
        if (errs.length) this.toast(errs[0]); this.lastModal = ''; break; }
      case 'trade-sell': { const [r, n] = arg.split(':'); const err = this.send({ type: 'sell', res: r as ResourceId, n: Number(n) }); if (err) this.toast(err); this.lastModal = ''; break; }
      case 'trade-bp': { const err = this.send({ type: 'buyBlueprint', id: arg }); this.toast(err ?? `${BUILDING_BY_ID[arg].name} unlocked.`); this.lastModal = ''; break; }
      case 'caravan-visit': { const err = this.send({ type: 'visitCaravan' }); this.toast(err ?? 'Pick who goes.'); break; }
      case 'restart':
        // from the end screen it's immediate; with a run in progress it asks first
        if (w.status === 'playing' && !this.confirmNew) { this.confirmNew = true; this.lastModal = ''; this.lastSheet = ''; break; }
        this.confirmNew = false; this.onRestart(); break;
      case 'restart-cancel': this.confirmNew = false; this.lastModal = ''; this.lastSheet = ''; break;
      case 'resume': this.confirmNew = false; this.onResume(); break;
      case 'desk': this.navigate(buildingDestination(w, 'desk', true)); break;
      case 'feast': { const err = this.send({ type: 'callFeast' }); this.toast(err ?? 'Feast at dusk.'); break; }
      case 'errand-open': this.picking = Number(arg); break;
      case 'errand-close': this.picking = null; break;
      case 'errand-send': { const [eid, cid] = arg.split(':').map(Number); const d0 = w.decisions[0];
        if (d0?.kind === 'errand' && d0.errandId === eid) this.send({ type: 'resolve', option: cid });
        else { const err = this.send({ type: 'sendOnErrand', errand: eid, colonist: cid }); if (err) this.toast(err); }
        this.picking = null; this.lastModal = ''; break; }
      case 'errand-later': this.send({ type: 'resolve', option: 0 }); this.lastModal = ''; break;
      case 'strain-open': this.strainOpen = true; this.lastModal = ''; break;
      case 'strain-close': this.strainOpen = false; this.lastModal = ''; break;
    }
    this.render(true);
  }

  render(force = false) {
    if (this.pressing && !force) return;
    const w = this.getWorld();
    this.root.classList.toggle('panel-open', this.open);
    this.renderHud(w, force);
    this.renderSheet(w, force);
    this.renderAlerts(w, force);
    this.renderModal(w, force);
    this.renderPlaceBar(w);
    (this.root.querySelector('#sheet') as HTMLElement).hidden = !!this.view.placing || this.view.pathMode;
    this.renderGuide(w);
  }

  // ---------- the guide: a welcome card, the day-1 "Make camp" checklist, and the first charter's tips ----------
  /** where the guide stands for this colony: 'new' shows the welcome card, 'on' runs the steps, 'off' was skipped,
   *  'done' finished. Every new colony starts the tour again (Skip tour is always there). A save from before the guide,
   *  already past day 1, starts with it off. */
  private get guide(): GuideState {
    const p = this.profile, w = this.getWorld();
    if (!p.guide || p.guide.seed !== w.seed) p.guide = { state: day(w) <= 1 && !p.noTour ? 'new' : 'off', seen: [], seed: w.seed };
    return p.guide;
  }
  private guideSet(state: GuideState['state'], reset = false) {
    const g = this.guide; g.state = state; if (reset) g.seen = []; this.onProfile(); this.lastModal = ''; this.lastHud = '';
  }
  private guideSee(key: string) { const g = this.guide; if (!g.seen.includes(key)) { g.seen.push(key); this.onProfile(); this.lastHud = ''; } }
  private guideWelcome(w: World) { return this.guide.state === 'new' && w.status === 'playing' && !this.resumeOpen; }
  private guideActive(w: World) { return this.guide.state === 'on' && w.status === 'playing' && !this.resumeOpen; }
  /** the checklist runs until the first charter is offered: after that only the charter tips are left */
  private campItems(w: World): { id: string; label: string; done: boolean }[] | null {
    if (w.charterOffered || w.charter || w.chartersDone.length) return null;
    const seen = this.guide.seen, desks = w.buildings.filter(b => b.def === 'desk');
    const studying = !!w.research?.done.length || (!!w.research?.current && desks.some(b => b.built && workersAt(w, b.uid).length));
    return [
      { id: 'desk', label: GUIDE_TEXT.items.desk, done: desks.length > 0 },
      { id: 'meet', label: GUIDE_TEXT.items.meet, done: seen.includes('mood') },
      { id: 'work', label: GUIDE_TEXT.items.work, done: seen.includes('work') },
      { id: 'research', label: GUIDE_TEXT.items.research, done: studying },
    ].filter(i => START.core.research || (i.id !== 'desk' && i.id !== 'research'));
  }
  /**
   * The guide's next step: what to light up and, when it's the thing being taught, one line beside it. Taps to get
   * there (a tab, Build new) only pulse. A line with `next` waits for a tap on its button; the others finish when the
   * player does the thing. `modal` lines go inside the decision card.
   */
  private guideStep(w: World): { sel: string; text?: string; next?: string; modal?: boolean } | null {
    if (!this.guideActive(w)) return null;
    const seen = this.guide.seen, d = w.decisions[0];
    const items = this.campItems(w);
    const open = (id: string) => items ? items.find(i => i.id === id && !i.done) : undefined;
    if (d) {
      if (this.peeking) return null;
      if (d.kind === 'research' && items) return { sel: '#modal', text: GUIDE_TEXT.research, modal: true };
      if (d.kind === 'blueprint' && (!seen.includes('blueprint') || this.guideCard === d)) { this.guideCard = d; this.guideSee('blueprint'); return { sel: '#modal', text: GUIDE_TEXT.blueprint, modal: true }; }
      return null;
    }
    if (this.naming(w) || alive(w).some(c => c.settling)) return null;
    const colonists = !this.open || this.tab !== 'colonists' || this.destination || this.detail?.kind === 'building' ? '#sheet [data-act=tab][data-arg=colonists]' : '';
    const person = this.detail?.kind === 'colonist';
    if (open('desk')) {
      if (this.view.placing?.def === 'desk') return { sel: '#placebar', text: GUIDE_TEXT.place };
      return { sel: !this.open || this.tab !== 'build' || this.detail || this.destination ? '#sheet [data-act=tab][data-arg=build]' : '#sheet [data-act=build][data-arg=desk]' };
    }
    if (!seen.includes('mood')) {
      if (person) return seen.includes('wants') || !this.root.querySelector('#sheet .wants')
        ? { sel: '#sheet .thoughts', text: GUIDE_TEXT.mood, next: 'mood' } : { sel: '#sheet .wants', text: GUIDE_TEXT.wants, next: 'wants' };
      return { sel: colonists || '#sheet [data-act=colonist]' };
    }
    if (!seen.includes('work')) {
      // with the foreman on, the step is to see it, not to take someone over: it finishes on Next
      const next = w.foreman ? { next: 'work' } : {};
      if (person) return { sel: '#sheet .prow', text: GUIDE_TEXT.work, ...next };
      if (!colonists && this.colonistView === 'work') return { sel: '#sheet .wgrid', text: GUIDE_TEXT.work, ...next };
      return { sel: colonists || '[data-act=colonist-view][data-arg=work]' };
    }
    if (open('research')) {
      const desk = w.buildings.find(b => b.def === 'desk' && b.built);
      // the desk needs building: the tour is paused, so point at play
      if (!desk || !w.research?.current) return this.speed === 0 && !desk ? { sel: '#hud [data-act=speed][data-arg="1"]', text: GUIDE_TEXT.play } : null;
      if (this.detail?.kind === 'building' && this.detail.id === desk.uid) return { sel: `#sheet [data-act=assign][data-arg$=":${desk.uid}"]`, text: GUIDE_TEXT.study };
      return { sel: this.open && this.tab === 'research' && !this.detail ? '.rcur [data-act=desk]' : '#sheet [data-act=tab][data-arg=research]' };
    }
    if (items) return null;
    if (w.charter && !seen.includes('charter')) return { sel: '#hud .status .meter', text: GUIDE_TEXT.charter, next: 'charter' };
    return null;
  }
  private guideCard: Decision | null = null;
  /** pulse the step's target and pin its line beside it */
  private renderGuide(w: World) {
    for (const el of this.root.querySelectorAll('.coach')) el.classList.remove('coach');
    let tip = this.root.querySelector<HTMLElement>('#guide-tip');
    if (this.guideActive(w) && w.charter && this.guide.seen.includes('charter')) this.guideSet('done');
    const step = this.guideStep(w);
    if (!step || step.modal) { if (tip) tip.hidden = true; return; }
    let el = this.root.querySelector<HTMLElement>(step.sel);
    if (!el || !el.offsetParent) { if (tip) tip.hidden = true; return; }
    if (!step.text) el.classList.add('coach');
    // an instant scroll: the panels redraw often, and a smooth one gets cut short
    if (step.sel !== this.lastCoach) { this.lastCoach = step.sel; el.scrollIntoView({ block: step.text ? 'center' : 'nearest' }); }
    if (!step.text) { if (tip) tip.hidden = true; return; }
    if (!tip) { tip = document.createElement('div'); tip.id = 'guide-tip'; tip.setAttribute('role', 'status'); this.root.appendChild(tip); }
    const html = `<p>${esc(step.text)}</p><div class="gt-acts">${step.next ? `<button type="button" class="act" data-act="guide-next" data-arg="${step.next}">${step.next === 'charter' ? 'Got it' : 'Next'}</button>` : ''}<button type="button" class="ghost" data-act="guide-skip">Skip tour</button></div>`;
    if (tip.dataset.key !== step.sel + step.text) { tip.innerHTML = html; tip.dataset.key = step.sel + step.text; }
    tip.hidden = false;
    el.classList.add('guided');
    this.guideTarget = el;
    this.placeGuide();
  }
  private guideTarget: HTMLElement | null = null;
  /** the line sits below its target, or above when there's no room, and never covers it */
  placeGuide() {
    const tip = this.root.querySelector<HTMLElement>('#guide-tip'), el = this.guideTarget;
    for (const g of this.root.querySelectorAll('.guided')) if (g !== el) g.classList.remove('guided');
    if (!tip || tip.hidden || !el || !el.isConnected) { if (tip && el && !el.isConnected) tip.hidden = true; return; }
    const r = el.getBoundingClientRect(), box = this.root.getBoundingClientRect(), t = tip.getBoundingClientRect();
    const gap = 10, below = r.bottom + gap + t.height <= box.bottom - 8;
    const top = below ? r.bottom + gap : Math.max(box.top + 8, r.top - gap - t.height);
    const left = Math.min(Math.max(box.left + 8, r.left + r.width / 2 - t.width / 2), box.right - t.width - 8);
    tip.style.top = `${top - box.top}px`; tip.style.left = `${left - box.left}px`;
    tip.classList.toggle('above', !below);
    tip.style.setProperty('--arrow', `${Math.min(Math.max(16, r.left + r.width / 2 - left), t.width - 16)}px`);
  }
  private welcomeCard() {
    return `<div class="card-wrap welcome"><p class="eyebrow">A new colony</p><h2>${esc(GUIDE_TEXT.welcome.title)}</h2>
      ${GUIDE_TEXT.welcome.lines.map(l => `<p class="lede">${esc(l)}</p>`).join('')}
      <div class="opts"><button type="button" class="opt" data-act="guide-start"><b>${esc(GUIDE_TEXT.welcome.go)}</b></button></div>
      <button type="button" class="ghost skip" data-act="guide-skip">${esc(GUIDE_TEXT.welcome.skip)}</button></div>`;
  }
  /** the checklist in the charter bar while there's no charter yet */
  private campList(items: { id: string; label: string; done: boolean }[]) {
    const next = items.find(i => !i.done);
    return `<ol class="camp">${items.map(i => `<li class="${i.done ? 'done' : i === next ? 'next' : ''}"><span class="cb" aria-hidden="true">${i.done ? CHECK_GLYPH : ''}</span>${esc(i.label)}</li>`).join('')}</ol>
      ${next ? '<button type="button" class="ghost text-link" data-act="guide-skip">Skip tour</button>' : `<p class="ch-label">${esc(GUIDE_TEXT.ready)}</p>`}`;
  }

  // ---------- HUD ----------
  private renderHud(w: World, force: boolean) {
    const h = hourOfDay(w);
    const hh = String(Math.floor(h)).padStart(2, '0');
    const prog = charterProgress(w);
    // with earned drafts the bar shows the parts' average, the progress the drafts follow (START.drafts)
    const steps = draftSteps(w), pct = steps ? steps.ratio : prog?.ratio ?? 0;
    const camp = this.guideActive(w) || this.guideWelcome(w) ? this.campItems(w) : null, campDone = camp?.filter(i => i.done).length ?? 0, campNext = camp?.find(i => !i.done);
    const title = prog?.charter.name ?? (w.status === 'won' ? 'Town charter granted' : camp ? (campNext ? 'Make camp' : 'Camp is ready') : 'No charter yet');
    const sc = START;
    const pips = Array.from({ length: sc.collapse.lost }, (_, i) => `<i class="pip${i < lost(w) ? ' on' : ''}"></i>`).join('');
    const ch = charterDef(w.charter);
    const feastBtn = ch?.metric.kind === 'longTable' && !w.feast?.done ? (() => {
      const f = feastCheck(w); const wait = Math.max(0, Math.ceil((w.feast?.readyAt ?? 0) - w.hour));
      return w.feast?.called ? '<span class="chip feast on">Feast called for dusk</span>' : wait ? `<span class="chip feast">Next feast in ${wait}h</span>`
        : !f.ready ? (pavilionOf(w) ? `<button type="button" class="chip feast" data-act="catalog-help" data-arg="pavilion">${icon('pavilion')}Stock the pavilion</button>` : `<button type="button" class="chip feast" data-act="catalog-help" data-arg="pavilion">${icon('pavilion')}Place the pavilion</button>`)
        : `<button type="button" class="chip feast${f.ok ? ' ready' : ''}" data-act="feast">${f.ok ? 'Call the feast' : 'Call the feast anyway'}</button>`;
    })() : '';
    const strain = Math.round(w.strain);
    const sea = seasonOf(w);
    const cap = storageCap(w), st = stored(w);
    const spoiling = spoilingFood(w) >= 5 && w.owned.includes('storehouse');
    const storeChip = `<button type="button" data-act="workplaces" data-arg="stockpile,storehouse" class="chip store${st >= cap ? ' full' : ''}" title="Storage used">${icon('stockpile')}<b>${Math.floor(st)}/${cap}</b><span class="nm"> stored</span></button>`
      + (spoiling ? '<button type="button" data-act="storage-help" class="chip spoil" title="Food spoils on stockpiles. A storehouse keeps it fresh."><span class="nm">food </span>spoiling →</button>' : '');
    // on a phone the names drop and the icons carry them; they stay for screen readers and on hover
    const goldChip = `<button type="button" data-act="resource" data-arg="gold" class="chip gold" title="Gold" aria-label="${Math.floor(w.gold)} gold">${icon('gold')}<b>${Math.floor(w.gold)}</b><span class="nm"> gold</span></button>`;
    // goods grouped: wood on its own, then raw food, meals, drinks, fine materials and remedies as totals (each opens its
    // breakdown), then whatever the charter counts on its own; "+N" shows every good
    const chip = (arg: string, ico: string, n: number, name: string, cls = '') => `<button type="button" data-act="resource" data-arg="${arg}" class="chip${cls}" title="${esc(name)}" aria-label="${Math.floor(n)} ${esc(name)}">${icon(ico)}<b>${Math.floor(n)}</b><span class="nm"> ${esc(name)}</span></button>`;
    const total = (k: InputKey) => membersOf(k).reduce((n, r) => n + w.res[r], 0);
    const groups = (['rawFood', 'meal', 'drink', 'fine', 'remedy'] as InputKey[]).filter(k => k === 'rawFood' || k === 'meal' || total(k) >= 0.5);
    const grouped = new Set<string>(['wood', ...groups.flatMap(k => membersOf(k))]);
    const pinned = [...new Set(charterRequirements(w).flatMap(r => (r.metric.kind === 'stock' || r.metric.kind === 'tally') && r.metric.resources.length <= 2 ? r.metric.resources : []))].filter(r => r !== 'wood');
    const rest = RESOURCES.filter(r => w.res[r.id] >= 0.5 && r.id !== 'wood' && !(pinned as string[]).includes(r.id) && (this.allGoods || !grouped.has(r.id)));
    const res = goldChip + storeChip + chip('wood', 'wood', w.res.wood, 'Wood')
      + groups.map(k => chip(k, k, total(k), inputName(k).replace(/^./, c => c.toUpperCase()), ' grp')).join('')
      + pinned.map(r => chip(r, r, w.res[r], RESOURCES.find(x => x.id === r)!.name, ' pin')).join('')
      + (this.allGoods ? rest.map(r => chip(r.id, r.id, w.res[r.id], r.name)).join('') : '')
      + (rest.length || this.allGoods ? `<button type="button" class="chip more" data-act="all-goods" aria-pressed="${this.allGoods}" title="${this.allGoods ? 'Fewer goods' : 'Every good'}">${this.allGoods ? '−' : `+${rest.length}`}</button>` : '');
    const html = `
      <div class="bar">
        <div class="clock"><span class="day">Day ${day(w)}</span><span class="when"><span class="time">${hh}:00<span class="phase"> · ${timeOfDay(h)}</span></span><button type="button" data-act="help" data-arg="season" class="season s-${sea.season}" title="${SEASON_NAMES[sea.season]}, day ${sea.dayOf} of ${START.seasons.days}${sea.season !== 'winter' ? `; winter in ${sea.toWinter} days` : ''}">${sea.season === 'autumn' ? `❄ Winter in ${sea.toWinter}d` : `${sea.season === 'winter' ? '❄ ' : ''}${SEASON_NAMES[sea.season]} ${sea.dayOf}/${START.seasons.days}`}</button></span></div>
        <div class="speeds" role="group" aria-label="Game speed">
          ${[['0', 'Pause'], ['1', '1×'], ['2', '2×'], ['3', '3×']].map(([s, l]) => { const on = this.speed === Number(s), night = on && this.nightSkip && s !== '0'; return `<button type="button" data-act="speed" data-arg="${s}" class="${on ? 'on' : ''}${night ? ' night' : ''}" aria-pressed="${on}"${night ? ` title="Everyone's asleep: ${Number(s) * 4}× until someone wakes"` : ''}>${night ? `${MOON}${Number(s) * 4}×` : l}</button>`; }).join('')}
        </div>
      </div>
      <div class="res">${res}</div>
      <section class="status${this.charterCollapsed ? ' is-collapsed' : ''}" aria-label="Charter and colony status">
        <button type="button" class="status-toggle" data-act="charter-toggle" aria-expanded="${!this.charterCollapsed}" aria-controls="colony-status-details" aria-label="${this.charterCollapsed ? 'Expand' : 'Collapse'} charter details: ${esc(title)}">
          <span class="status-heading"><span class="ch-name">${esc(title)}</span><span class="ch-tier">${prog ? `Charter ${w.chartersDone.length + 1}/3 · ${Math.round(pct * 100)}%` : camp ? (campNext ? `${campDone}/${camp.length} · Next: ${esc(campNext.label)}` : 'First charter tomorrow') : 'Colony status'}${w.patience != null ? (() => { const left = patienceDaysLeft(w) ?? 0; return `<span class="ch-patience${left < 3 ? ' low' : ''}"> · Crown\u2019s patience ${Math.ceil(w.patience)}${left < 30 ? ` (${left < 1 ? '<1' : Math.floor(left)}d)` : ''}</span>`; })() : ''}</span></span>
          <svg class="status-chevron" viewBox="0 0 20 20" aria-hidden="true"><path d="m5 12 5-5 5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>
        ${prog ? `<div class="meter" role="progressbar" aria-label="Charter progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(pct * 100)}"><i style="width:${(pct * 100).toFixed(1)}%"></i>${steps ? '<b class="tick" style="left:33.3%"></b><b class="tick" style="left:66.7%"></b>' : ''}</div>` : ''}
        <div id="colony-status-details" class="status-details" ${this.charterCollapsed ? 'hidden' : ''}>
        <div class="charter">
          ${prog ? `
          ${this.requirementChips(w)}${feastBtn}` : camp ? this.campList(camp) : w.research && !w.charterOffered ? `<div class="ch-label">First charter on day ${sc.firstCharterDay}</div>` : ''}
        </div>
        <div class="threats">
          ${w.patience != null ? (() => { const left = patienceDaysLeft(w) ?? 0, low = left < 3; return `<button type="button" class="patience${low ? ' low' : ''}" data-act="help" data-arg="patience" title="The Crown recalls the colony when its patience runs out"><span>Patience</span><b>${Math.ceil(w.patience)}</b><small class="rate">${left >= 30 ? '' : `${left < 1 ? '<1' : Math.floor(left)}d left`}</small></button>`; })() : ''}
          ${START.core.strain ? `<button type="button" class="strain" data-act="strain-open" title="Strain lowers everyone's mood"><span>Strain</span><b>${strain}</b><small class="rate">▲ ${strainPerDay(w).toFixed(1)}/day</small></button>` : ''}
          <button type="button" data-act="help" data-arg="loss" class="leavers" title="The colony falls at ${sc.collapse.lost} lost"><span>Lost</span><span class="pips">${pips}</span></button>
          ${prog ? draftLine(steps) : ''}
        </div>
        </div>
      </section>
      ${w.errands.length || this.caravanChip(w) || this.effectChips(w) ? `<div class="errands">${this.caravanChip(w)}${w.errands.map(e => this.errandChip(w, e)).join('')}${this.effectChips(w)}</div>` : ''}`;
    if (force || html !== this.lastHud) {
      const hud = this.root.querySelector<HTMLElement>('#hud')!;
      const scroll = hud.querySelector('.res')?.scrollLeft ?? 0;
      replaceMarkup(hud, html); this.lastHud = html;
      hud.querySelector('.res')!.scrollLeft = scroll;
      // fade the row's right edge while there are more goods to scroll to
      const row = this.root.querySelector('#hud .res') as HTMLElement | null;
      if (row) { const more = () => row.classList.toggle('more', row.scrollLeft + row.clientWidth < row.scrollWidth - 2); more(); row.addEventListener('scroll', more, { passive: true }); }
    }
  }

  /** the charter while it's under way: one chip per condition (icon, have/need, green when met), then the buildings its
   *  goods still need as tiles marked build / study / draft; chips and build or study tiles go where it can be fixed */
  private requirementChips(w: World) {
    const tile = (s: Route['steps'][number]) => {
      const name = BUILDING_BY_ID[s.def].name;
      const label = s.how === 'build' ? `Build ${name}` : s.how === 'study' ? `Study ${RESEARCH_BY_ID[s.research!].name}` : `Needs a ${name.toLowerCase()} blueprint`;
      const inner = `${icon(s.def)}<i class="rb ${s.how}">${ROUTE_GLYPH[s.how]}</i>`;
      return s.how === 'draft' ? `<span class="rtile draft" title="${esc(label)}" role="img" aria-label="${esc(label)}">${inner}</span>`
        : `<button type="button" class="rtile ${s.how}" data-act="catalog-help" data-arg="${s.def}" title="${esc(label)}" aria-label="${esc(label)}">${inner}</button>`;
    };
    const routes = (rs: { good?: InputKey; route: Route }[]) => rs.filter(x => x.route.state !== 'ready').map(x =>
      `<span class="rgroup">${x.good ? icon(x.good) : ''}${x.route.state === 'never' ? `<span class="rtile never" title="Not on this map" role="img" aria-label="Not on this map">${ROUTE_GLYPH.never}</span>` : x.route.steps.map(tile).join('')}</span>`).join('');
    const log = w.moodLog ?? [];
    const mood = Math.round(log.length ? log.reduce((a, b) => a + b, 0) / log.length : avgMood(w));
    return `<div class="req-chips">${charterRequirements(w).map(r => {
      const m = r.metric, met = r.ratio >= 1;
      const act = m.kind === 'stock' || m.kind === 'variety' || m.kind === 'tally' || m.kind === 'renown' ? 'resource' : m.kind === 'built' || m.kind === 'monument' ? 'catalog-help' : m.kind === 'everyoneBed' || m.kind === 'healthy' || m.kind === 'allTable' || m.kind === 'longTable' ? 'need' : 'tab';
      const arg = m.kind === 'stock' || m.kind === 'tally' ? m.resources[0] : m.kind === 'variety' || m.kind === 'renown' ? m.category : m.kind === 'built' || m.kind === 'monument' ? m.def : m.kind === 'everyoneBed' ? 'shelter' : m.kind === 'healthy' ? 'health' : m.kind === 'allTable' || m.kind === 'longTable' ? 'table' : 'colonists';
      const cat = m.kind === 'stock' || m.kind === 'tally' ? Object.entries(CATEGORY_MEMBERS).find(([, ms]) => ms.length === m.resources.length && ms.every(x => m.resources.includes(x)))?.[0] : undefined;
      const [ico, text] = m.kind === 'population' ? [PERSON_GLYPH, `${r.value}/${r.target}`]
        : m.kind === 'avgMood' ? [MOOD_GLYPH, `${mood}/${m.amount}`]
        : m.kind === 'stock' ? [icon(cat ?? m.resources[0]), `${Math.floor(r.value)}/${r.target}`]
        : m.kind === 'variety' ? [icon(m.category), `${CATEGORY_MEMBERS[m.category].filter(x => w.res[x] >= m.each).length}/${m.kinds}`]
        : m.kind === 'tally' ? [icon(cat ?? m.resources[0]), `${Math.floor(r.value)}/${r.target}`]
        : m.kind === 'renown' ? [icon(m.category) + STAR_GLYPH, m.how === 'made' ? `${Math.floor(r.value)}/${r.target}` : `${Math.floor(renownOf(w, m.category, m.min, m.how).points)}/${m.amount}`]
        : m.kind === 'built' ? [icon(m.def), `${r.value}/${r.target}`]
        : m.kind === 'everyoneBed' ? [icon('leanto'), `${r.value}/${r.target}`]
        : m.kind === 'allTable' ? [icon('dining'), `${r.value}/${r.target}h`]
        : m.kind === 'healthy' ? [icon('clinic'), `${r.value}/${r.target}h`]
        : m.kind === 'monument' ? [icon(m.def), `${Math.min(Math.floor(r.value), r.target)}/${r.target}`]
        : m.kind === 'longTable' ? [icon('pavilion'), w.feast?.done ? '✓' : pavilionOf(w)?.built ? `${feastCheck(w).served}/${m.pop}` : `${Math.floor(FEAST_MEALS.reduce((n, x) => n + (larderOf(pavilionOf(w))[x] ?? 0), 0))}/${m.pop}`]
        : ['', esc(r.label)];
      const chip = `<button type="button" class="rchip${met ? ' met' : ''}" data-act="${act}" data-arg="${arg}" title="${esc(r.label)}" aria-label="${esc(r.label)}">${ico}<b>${text}</b></button>`;
      const tiles = met ? '' : routes(metricRoutes(w, m));
      return tiles ? `<span class="req">${chip}<span class="rarrow" aria-hidden="true">›</span>${tiles}</span>` : `<span class="req">${chip}</span>`;
    }).join('')}</div>`;
  }

  /** the feast pavilion's "release the larder" button, which asks once more before it empties the larder */
  private releaseButton(w: World, b: Building) {
    if (b.def !== 'pavilion' || !Object.values(larderOf(b)).some(n => (n ?? 0) >= 1)) return '';
    const armed = this.releaseArm === b.uid;
    void w;
    return `<button type="button" class="ghost${armed ? ' danger' : ''}" data-act="release-stash" data-arg="${b.uid}">${armed ? 'Tap again to empty' : 'Empty larder'}</button>`;
  }

  private helpCard(w: World) {
    const sea = seasonOf(w);
    let title = 'Colony help', body = '';
    if (this.help === 'season') {
      title = `${SEASON_NAMES[sea.season]} · day ${sea.dayOf}/${START.seasons.days}`;
      const next = SEASONS[(SEASONS.indexOf(sea.season) + 1) % 4], left = START.seasons.days - sea.dayOf + 1;
      body = `<p class="lede">${SEASON_NAMES[next]} in ${left} day${left === 1 ? '' : 's'}.</p>${seasonEffects(w, sea.season, 'Now')}${seasonEffects(w, next, 'Next')}`;
    } else if (this.help === 'patience' && w.patience != null) {
      const p = START.patience, left = patienceDaysLeft(w) ?? 0, why = canAbandon(w), ch = charterDef(w.charter);
      title = `Crown\u2019s patience ${Math.ceil(w.patience)}`;
      body = `<p class="lede">${left < 1 ? 'Under a day' : `About ${Math.floor(left)} day${Math.floor(left) === 1 ? '' : 's'}`} left if nothing gets done. At 0 the Crown recalls the colony.</p>
        <ul class="thoughts">
          <li><span>Each day</span><b>−${patiencePerDay(w).toFixed(1)}${p.ramp > 0 ? ', rising' : ''}</b></li>
          <li><span>Each third of a charter done</span><b>+${p.third}</b></li>
          <li><span>A charter finished</span><b>${p.charter >= 100 ? 'back to full' : `+${p.charter}`}</b></li>
          <li><span>A settler dies</span><b>−${p.death}</b></li>
          <li><span>A settler leaves</span><b>−${p.left}</b></li>
          <li><span>A charter abandoned</span><b>−${p.abandon}</b></li>
        </ul>
        ${accountList(w, 'So far this run')}
        ${ch ? `<p class="hint">Stuck on ${esc(ch.name)}? Give it up and the Crown sends a different charter of the same rank. Progress on this one is lost.</p>
        <button type="button" class="ghost${this.abandonArm ? ' danger' : ''}" data-act="abandon"${why ? ` disabled title="${esc(why)}"` : ''}>${why ? esc(why) : this.abandonArm ? `Tap again: −${p.abandon} patience` : `Abandon ${esc(ch.name)}`}</button>` : ''}`;
    } else if (this.help === 'loss') {
      title = `${lost(w)}/${START.collapse.lost} settlers lost`;
      body = `<p class="lede">The colony falls at ${START.collapse.lost} lost, or ${START.collapse.minAlive} left.</p><ul class="thoughts">${w.colonists.filter(c => c.left).map(c=>`<li><span>${esc(c.name)}</span><b>${c.died ? 'Died' : 'Left'}</b></li>`).join('') || '<li>No settlers lost.</li>'}</ul>`;
    } else {
      title = 'Recipes'; body = '<p class="lede">↑↓ sets the order. ★ is efficiency. Turn a recipe off to keep its ingredients.</p>';
    }
    return `<div class="card-wrap"><p class="eyebrow">Help</p><h2>${title}</h2>${body}<button type="button" class="ghost skip" data-act="help-close">Close</button></div>`;
  }

  private strainCard(w: World) {
    const sea = seasonOf(w);
    const seasonLine = sea.season === 'winter' ? `Winter: homes and the hearth burn ~${Math.round(winterFuelPerDay(w))} wood a day.`
      : sea.season === 'autumn' ? `Winter in ${sea.toWinter} day${sea.toWinter === 1 ? '' : 's'}: homes will burn ~${Math.round(winterFuelPerDay(w, true))} wood a day.` : '';
    return `<div class="card-wrap event"><p class="eyebrow">Strain</p><h2>Strain ${Math.round(w.strain)} · +${strainPerDay(w).toFixed(1)}/day</h2>
      <p class="lede">Lowers every settler's mood. Each finished charter cuts it ${Math.round(START.relief.charter * 100)}%.</p>
      ${seasonLine ? `<p class="terms">${esc(seasonLine)}</p>` : ''}
      <div class="opts"><button type="button" class="ghost skip" data-act="strain-close">Close</button></div>`;
  }


  /** passing troubles from events (a drought, a blight, a frozen well), with how long they have left */
  private effectChips(w: World) {
    return (w.effects ?? []).filter(e => w.hour < e.until).map(e => `<button type="button" class="errand effect" data-act="workplaces" data-arg="${e.defs.join(',')}"><b>⚠ ${esc(e.label)}</b><small>−${Math.round((1 - e.mult) * 100)}% output · ${Math.ceil((e.until - w.hour) / 24)}d →</small></button>`).join('');
  }

  /** the caravan at the hearth once nobody is on the way: a way to send someone (back) over */
  private caravanChip(w: World) {
    const t = w.caravan;
    if (!t || w.errands.some(e => e.def === 'caravan') || w.decisions.some(d => d.kind === 'trade')) return '';
    const left = Math.max(0, Math.ceil(t.leaves - w.hour));
    const nm = TRADER_BY_ID[t.trader].name;
    return `<button type="button" class="errand caravan" data-act="caravan-visit"><b>${icon('caravan')}${esc(nm.charAt(0).toUpperCase() + nm.slice(1))}</b><small>${t.visited ? 'Trade again' : 'Send someone to trade'} · leaves in ${left}h</small></button>`;
  }

  private errandChip(w: World, e: Errand) {
    const c = colonistById(w, e.assignee);
    const left = Math.max(0, Math.ceil(e.deadline - w.hour));
    return `<button type="button" class="errand${c ? '' : ' unassigned'}" data-act="errand-open" data-arg="${e.id}"><b>${esc(e.title)}</b><small>${c ? `${esc(first(c))} · ${Math.round((e.done / e.hours) * 100)}%` : 'Nobody assigned'} · ${left}h left</small>${c ? meter(e.done / e.hours * 100,'Errand progress') : '<span class="warn">⚠ Assign</span>'}</button>`;
  }

  private errandPicker(w: World, e: Errand, fromDecision: boolean) {
    const ok = alive(w).filter(c => !bedridden(c));
    const rank = (c: Colonist) => (e.skill ? c.skills[e.skill] * 2 : 0) + (c.job == null ? 3 : 0) + (e.def === 'feud' && c.traits.includes('sunny') ? 8 : 0) - (e.pair?.includes(c.id) ? 20 : 0);
    const rows = ok.sort((a, b) => rank(b) - rank(a)).map(c => {
      const job = buildingByUid(w, c.job);
      const note = [e.skill ? `${SKILL_NAMES[e.skill]} ${Math.floor(c.skills[e.skill])}` : '', job ? `from ${BUILDING_BY_ID[job.def].name.toLowerCase()}` : 'laborer', e.def === 'feud' && c.traits.includes('sunny') ? 'sunny, twice as persuasive' : '', e.pair?.includes(c.id) ? 'part of the feud' : ''].filter(Boolean).join(' · ');
      return `<button type="button" class="row${c.id === e.assignee ? ' chosen' : ''}" data-act="errand-send" data-arg="${e.id}:${c.id}">${avatar(c)}<span class="who"><b>${esc(c.name)}</b><small>${esc(note)}</small></span><span class="add">${c.id === e.assignee ? 'Sent' : 'Send'}</span></button>`;
    }).join('');
    const def = { hours: e.hours, left: Math.max(0, Math.ceil(e.deadline - w.hour)) };
    return `<div class="card-wrap event"><p class="eyebrow">Errand</p><h2>${esc(e.title)}</h2><p class="lede">${esc(e.text)}</p>
      <p class="terms">${def.hours}h of work · ${def.left}h left${e.skill ? ` · ${SKILL_NAMES[e.skill].toLowerCase()} helps` : ''}</p>
      <div class="rows picker">${rows}</div>
      ${fromDecision ? `<button type="button" class="ghost skip" data-act="errand-later">Decide later</button>` : `<button type="button" class="ghost skip" data-act="errand-close">Close</button>`}</div>`;
  }

  // ---------- Bottom sheet ----------
  private renderSheet(w: World, force: boolean) {
    const pop = alive(w);
    const tabs = `<nav class="tabs">
      ${TABS.filter(t => t !== 'research' || START.core.research).map(t => { const badge = t === 'colonists' ? `<em>${pop.length}</em>` : t === 'research' ? this.researchBadge(w) : '';
        // a detail page belongs to its tab: a settler to Settlers, a building to Buildings
        const on = this.open && (this.detail ? (this.detail.kind === 'colonist' ? 'colonists' : 'buildings') === t : this.tab === t);
        return `<button type="button" data-act="tab" data-arg="${t}" class="${on ? 'on' : ''}"${on ? ' aria-current="page"' : ''}><span class="tico">${TAB_GLYPH[t]}${badge}</span><span class="tl">${TAB_NAME[t]}</span></button>`; }).join('')}
      ${this.open ? `<button type="button" class="x" data-act="close" aria-label="Close panel">×</button>` : ''}
    </nav>`;
    let body = '';
    if (this.open) {
      if (this.detail?.kind === 'colonist') body = this.colonistDetail(w, this.detail.id);
      else if (this.detail?.kind === 'building') body = this.buildingDetail(w, this.detail.id);
      else if (this.tab === 'colonists') body = this.colonistList(w);
      else if (this.tab === 'build') body = this.destination ? this.destinationList(w) : this.catalogList(w);
      else if (this.tab === 'buildings') body = this.destination ? this.destinationList(w) : this.buildingsList(w);
      else if (this.tab === 'research') body = this.researchView(w);
      else if (this.tab === 'ledger') body = ledger(w, this.resource) + foodRules(w);
      else if (this.tab === 'menu') body = this.menuView(w);
      else body = this.logList(w);
    }
    const html = tabs + (this.open ? `<div class="sheet-body">${body}</div>` : '');
    const el = this.root.querySelector('#sheet') as HTMLElement;
    if (force || html !== this.lastSheet) {
      const scroller = el.querySelector('.sheet-body');
      if (this.sheetKey) this.sheetScroll.set(this.sheetKey, scroller?.scrollTop ?? 0);
      const key = this.detail ? `${this.detail.kind}:${this.detail.id}` : `${this.tab}:${JSON.stringify(this.destination)}:${this.peopleFilter?.join(',') ?? ''}:${this.colonistFilter}:${this.colonistView}:${this.buildingFilter}:${this.catalogGroup}:${this.resource}`;
      const changed = key !== this.sheetKey;
      replaceMarkup(el, html, !changed); this.lastSheet = html; this.sheetKey = key;
      if (changed) el.querySelector('.sheet-body')?.classList.add('enter');
      const s2 = el.querySelector('.sheet-body'); if (s2) s2.scrollTop = this.sheetScroll.get(key) ?? 0;
    }
    if (this.open && !el.classList.contains('open')) { el.classList.remove('opening'); void el.offsetWidth; el.classList.add('opening'); }
    el.classList.toggle('open', this.open);
    // the settler just assigned glows once in the list
    if (this.flash != null) { el.querySelector(`.sheet-body [data-act=colonist][data-arg="${this.flash}"]`)?.closest('.row, .worker, li, div')?.classList.add('flash'); this.flash = null; }
    if (this.anchor) { const target = el.querySelector<HTMLElement>(`#${this.anchor}`); target?.closest('details')?.setAttribute('open', ''); if (target) { const scroller = el.querySelector('.sheet-body')!; scroller.scrollTop = target.offsetTop - (scroller as HTMLElement).offsetTop; } this.anchor = null; }
  }

  private colonistList(w: World) {
    if (this.colonistView === 'work') return this.workGrid(w);
    const rows = alive(w).filter(c => (!this.peopleFilter || this.peopleFilter.includes(c.id)) && matchesPerson(c, this.colonistFilter)).sort((a, b) => a.mood - b.mood || a.id - b.id).map(c => {
      const partner = colonistById(w, c.partner);
      const job = buildingByUid(w, c.job), state = personState(c, w.hour);
      return `<button type="button" class="row person" data-act="colonist" data-arg="${c.id}" aria-label="${esc(`${c.name}, ${job ? BUILDING_BY_ID[job.def].name : 'laborer'}, mood ${Math.round(c.mood)}${state ? `, ${state}` : ''}`)}">
        ${avatar(c)}
        <span class="who"><b>${esc(c.name)}${partner ? ' <i class="heart" aria-hidden="true">♥</i>' : ''}</b><small class="job-line">${job ? `${icon(job.def)}${esc(BUILDING_BY_ID[job.def].name)}` : `${LABORER_GLYPH}Laborer`}</small></span>
        ${state ? `<span class="flag" title="${esc(state)}">${esc(state.split(' ')[0])}</span>` : '<span></span>'}
        <span class="mood ${moodClass(c.mood, c.sulking)}"><b><span class="trend">${MOOD_TREND[moodDirection(c)]}</span>${Math.round(c.mood)}</b><i style="width:${c.mood}%"></i></span>
      </button>`;
    }).join('');
    return `<div class="list-head"><span class="stats"><span title="Settlers">${PERSON_GLYPH}${alive(w).length}</span><span title="Beds">${icon('leanto')}${beds(w)}</span><span title="Laborers: build, haul, clean">${LABORER_GLYPH}${laborers(w).length}</span><span title="Average mood">${MOOD_GLYPH}${Math.round(avgMood(w))}</span></span>
      <button type="button" class="ghost" data-act="auto">Reset work</button></div>
      <div class="segs two">${(['list', 'work'] as const).map(v => `<button type="button" class="seg${this.colonistView === v ? ' on' : ''}" data-act="colonist-view" data-arg="${v}" aria-pressed="${this.colonistView === v}">${v === 'list' ? 'People' : 'Work'}</button>`).join('')}</div>
      ${this.settlerChips(w)}${this.peopleFilter ? '<button type="button" class="ghost" data-act="tab" data-arg="colonists">Show everyone</button>' : ''}<div class="rows">${rows || '<p class="empty">Nobody matches.</p>'}</div>`;
  }

  /** filter chips: Everyone, then only the filters someone matches, with how many */
  private settlerChips(w: World) {
    const all = alive(w);
    const opts = ([['ill', 'Ill'], ['hungry', 'Hungry'], ['unhoused', 'No bed'], ['sulking', 'Sulking'], ['free', 'No job']] as const).map(([k, label]) => ({ k, label, n: all.filter(c => matchesPerson(c, k)).length })).filter(o => o.n);
    if (this.colonistFilter !== 'all' && !opts.some(o => o.k === this.colonistFilter)) this.colonistFilter = 'all';
    if (!opts.length) return '';
    const chip = (k: string, label: string, n = 0) => `<button type="button" class="fchip${this.colonistFilter === k ? ' on' : ''}" data-act="colonist-filter" data-arg="${k}" aria-pressed="${this.colonistFilter === k}">${label}${n ? ` <b>${n}</b>` : ''}</button>`;
    return `<div class="chips" role="group" aria-label="Show settlers">${chip('all', 'Everyone')}${opts.map(o => chip(o.k, o.label, o.n)).join('')}</div>`;
  }

  /** the Research tab's badge: how far the study is, or ! when it's stalled */
  private researchBadge(w: World) {
    // during the tour, the research tab stays quiet until the research step
    const camp = this.guideActive(w) || this.guideWelcome(w) ? this.campItems(w) : null;
    if (camp && camp.find(i => !i.done)?.id !== 'research') return '';
    const r = w.research, cur = r?.current ? RESEARCH_BY_ID[r.current] : undefined;
    if (!cur) return r && researchOpen(w).length ? '<em class="warn">!</em>' : '';
    const stalled = Object.keys(researchStillNeeds(w)).length > 0 || !desks(w).some(b => workersAt(w, b.uid).length);
    return stalled ? '<em class="warn">!</em>' : `<em class="pct">${Math.floor((r!.progress / cur.hours) * 100)}%</em>`;
  }

  private colonistDetail(w: World, id: number) {
    const c = colonistById(w, id);
    if (!c || c.left) return `<p class="empty">This settler has left.</p><button type="button" class="ghost" data-act="back">Back</button>`;
    const traits = c.traits.map(t => `<div class="trait"><b>${TRAIT_BY_ID[t].name}</b><span>${esc(TRAIT_BY_ID[t].desc)}</span></div>`).join('');
    const thoughts = [...c.thoughts].sort((a, b) => a.value - b.value).map(t => `<li class="${t.value >= 0 ? 'pos' : 'neg'}${t.label.startsWith('The frontier') ? ' wear' : ''}"><span>${logText(w,t.label)}</span><b>${t.value > 0 ? '+' : '−'}${Math.abs(Math.round(t.value))}</b></li>`).join('');
    const others = alive(w).filter(o => o.id !== c.id).map(o => ({ o, v: opinion(w, c.id, o.id) }));
    const friends = others.filter(x => x.v > 25).sort((a, b) => b.v - a.v).slice(0, 3);
    const rivals = others.filter(x => x.v < -25).sort((a, b) => a.v - b.v).slice(0, 3);
    const partner = colonistById(w, c.partner);
    const rel = [
      partner ? `<button type="button" class="rel love" data-act="colonist" data-arg="${partner.id}">${avatar(partner,'avatar-mini')} ♥ ${esc(first(partner))} →</button>` : '',
      ...friends.map(x => `<button type="button" class="rel friend" data-act="colonist" data-arg="${x.o.id}">${avatar(x.o,'avatar-mini')} ♥ ${esc(first(x.o))} →</button>`),
      ...rivals.map(x => `<button type="button" class="rel rival" data-act="colonist" data-arg="${x.o.id}">${avatar(x.o,'avatar-mini')} × ${esc(first(x.o))} →</button>`),
    ].join('') || '<span class="muted">No friends or rivals yet.</span>';
    const job = buildingByUid(w, c.job), trade = tradeOf(w, c);
    const illness = c.illness ? `<section class="urgent"><b>✚ ${esc(c.illness.name)} · ${Math.round(c.illness.severity)}/100</b>${meter(c.illness.severity, 'Illness severity')}<div class="actions"><button type="button" class="ghost" data-act="need" data-arg="health">${esc(buildingDestination(w, 'clinic', true).label)} →</button></div><small>${c.illness.contagious ? 'At 100, this illness can be fatal.' : 'At 100, leaves for treatment.'}</small></section>` : '';
    const top = this.rankedIssues(w).find(issue => issue.personIds.includes(c.id));
    const alertLine = top ? `<div class="p-alert ${top.level}"><span>${alertLabel(top)}</span>${top.fixes.length ? `<button type="button" class="ghost" data-act="fix" data-arg="${top.id}:0">${esc(fixDestination(w, top.fixes[0]).label)} →</button>` : ''}</div>` : '';
    return `<div class="detail">
      <div class="d-head"><button type="button" class="ghost back" data-act="back">← Settlers</button></div>
      <div class="who-big">${avatar(c,'avatar-large')}<div><h2>${esc(c.name)}</h2><p>${esc(activityText(w, c))}</p></div>
        <div class="mood-big ${moodClass(c.mood, c.sulking)}" title="Mood ${Math.round(c.mood)}, heading to ${Math.round(c.moodTarget)}"><b>${Math.round(c.mood)}</b>${MOOD_TREND[moodDirection(c)] ? `<small>${MOOD_TREND[moodDirection(c)]} ${Math.round(c.moodTarget)}</small>` : ''}</div></div>
      ${breakingBanner(w, c)}${illness}${alertLine}
      <div class="actions">${job ? `<button type="button" class="ghost" data-act="building" data-arg="${job.uid}">${icon(job.def)} ${esc(BUILDING_BY_ID[job.def].name)} →</button>` : ''}${c.bed != null ? `<button type="button" class="ghost" data-act="building" data-arg="${c.bed}">⌂ Home →</button>` : '<button type="button" class="ghost" data-act="need" data-arg="shelter">⌂ Find a bed →</button>'}<button type="button" class="ghost" data-act="jobs">⚒ Work ↓</button></div>
      <p class="prefs">${icon('coats')} ${(c.coatHours ?? 0) > 0 ? `${c.coatStoredAt != null ? 'Coat stored' : 'Warm coat'} · ${Math.ceil(c.coatHours! / 24)} days of wear` : 'No coat'} <button type="button" class="text-link" data-act="source" data-arg="coats">Coat supply →</button></p>
      <h3 id="person-jobs">Work <small class="muted">· now ${esc(nowDoing(w, c))}</small></h3>${prioRow(w, c)}<p class="muted hint">1 first · 4 last · blank never${w.foreman ? (c.handSet ? ` · ${HAND_GLYPH} set by you <button type="button" class="text-link" data-act="hand-back" data-arg="c:${c.id}">Hand back to the foreman</button>` : ' · the foreman sets this; tap a number to set it yourself') : ''}</p>
      ${(c.wants ?? []).length ? `<h3>Wants</h3><p class="traits wants">${wantChips(w, c)}</p>` : ''}
      <h3>Mood <small class="muted">→ ${Math.round(c.moodTarget)}</small></h3><ul class="thoughts">${thoughts || '<li class="muted">Nothing on their mind.</li>'}</ul>${START.core.strain || START.core.wear.on ? comfortLine(w, c) : ''}
      <details data-key="skills"><summary>Skills</summary><p class="prefs">♥ ${JOB_NAMES[c.likes]} · × ${JOB_NAMES[c.dislikes]}${tasteLine(c)} · hunger ${Math.round(c.hunger)} · fun ${Math.round(c.fun)}</p><div class="skills">${skillKinds(c).map(k => `<div class="skill${k === c.likes ? ' fav' : ''}"><span>${SKILL_NAMES[k]}</span><i><b style="width:${c.skills[k] * 10}%"></b></i><em>${Math.floor(c.skills[k])}</em></div>`).join('')}</div></details>
      <details data-key="traits"><summary>Traits · joined day ${c.joinedDay}</summary><div class="traits">${traits}</div></details>
      <details data-key="relationships"><summary>Friends & rivals</summary><div class="rels">${rel}</div></details>
    </div>`;
  }

  /** everyone's work grid at once: a row per settler, a column per kind of work */
  private workGrid(w: World) {
    const people = alive(w).slice().sort((a, b) => a.name.localeCompare(b.name));
    const head = `<div class="wg-row wg-head"><span></span>${WORK_KINDS.map(k => `<span title="${WORK_LABEL[k]}">${icon(WORK_ICON[k])}<small>${WORK_LABEL[k]}</small></span>`).join('')}</div>`;
    const rows = people.map(c => `<div class="wg-row"><button type="button" class="wg-who" data-act="colonist" data-arg="${c.id}" title="${esc(c.name)} · ${esc(nowDoing(w, c))}${w.foreman && c.handSet ? ' · set by you' : ''}">${avatar(c, 'avatar-mini')}<small>${w.foreman && c.handSet ? HAND_GLYPH : ''}${esc(first(c))}</small></button>${WORK_KINDS.map(k => prioCell(w, c, k)).join('')}</div>`).join('');
    return `<div class="segs two">${(['list', 'work'] as const).map(v => `<button type="button" class="seg${this.colonistView === v ? ' on' : ''}" data-act="colonist-view" data-arg="${v}" aria-pressed="${this.colonistView === v}">${v === 'list' ? 'People' : 'Work'}</button>`).join('')}</div>
      ${foremanLine(w)}
      <div class="wgrid">${head}${rows}</div>
      <p class="muted hint">1 first · 4 last · blank never · ♥ loves · × hates · corner: skill${w.foreman ? ` · ${HAND_GLYPH} set by you` : ''}</p>
      <button type="button" class="ghost" data-act="auto">Reset work</button>${laborBlock(w)}`;
  }

  /** every building in the colony, one row per kind; construction sites on top, problems first */
  private buildingsList(w: World) {
      const test: Record<string, (b: Building) => boolean> = {
        all: () => true,
        problems: b => b.built && buildingStatus(w, b).warning,
        unstaffed: b => b.built && BUILDING_BY_ID[b.def].slots > workersAt(w, b.uid).length,
        sites: b => !b.built,
      };
      const filter = test[this.buildingFilter] && (this.buildingFilter === 'all' || w.buildings.some(test[this.buildingFilter])) ? this.buildingFilter : 'all';
      const chips = `<div class="chips" role="group" aria-label="Show buildings">${([['all', 'All'], ['problems', 'Problems'], ['unstaffed', 'Open jobs'], ['sites', 'Building']] as const).map(([k, label]) => {
        const n = k === 'all' ? 0 : w.buildings.filter(test[k]).length;
        return k === 'all' || n ? `<button type="button" class="fchip${filter === k ? ' on' : ''}" data-act="building-filter" data-arg="${k}" aria-pressed="${filter === k}">${label}${n ? ` <b>${n}</b>` : ''}</button>` : '';
      }).join('')}</div>`;
      const buildings = w.buildings.filter(test[filter]).sort((a,b) => Number(buildingStatus(w,b).warning) - Number(buildingStatus(w,a).warning));
      // one row per kind of building: count, workers or capacity, and the worst problem first; sites on top
      const sites = buildings.filter(b => !b.built);
      const groups = new Map<string, Building[]>();
      for (const b of buildings.filter(b => b.built)) groups.set(b.def, [...(groups.get(b.def) ?? []), b]);
      const rows = [...groups].map(([def, bs]) => {
        const d = BUILDING_BY_ID[def], st = bs.map(b => buildingStatus(w, b)), warn = st.find(x => x.warning);
        const workers = d.slots ? bs.reduce((n, b) => n + workersAt(w, b.uid).length, 0) : 0;
        const summary = d.slots ? `${workers}/${d.slots * bs.length}` : d.beds ? `${d.beds * bs.length} beds` : d.storage ? st.length === 1 ? st[0].label : `${bs.reduce((n, b) => n + Math.floor(Object.values(b.stock).reduce((m, x) => m + (x ?? 0), 0)), 0)}/${d.storage * bs.length}` : d.seats ? `${d.seats * bs.length} seats` : '';
        return { def, bs, warn, html: `<button type="button" class="row bgroup${warn ? ' has-warn' : ''}" ${bs.length === 1 ? `data-act="building" data-arg="${bs[0].uid}"` : `data-act="workplaces" data-arg="${def}"`}>
          <span class="bg-ico">${icon(def) || (def === 'hearth' ? HEARTH_GLYPH : '')}</span><span class="who"><b>${esc(d.name)}${bs.length > 1 ? ` <em>×${bs.length}</em>` : ''}</b>${warn ? `<small class="warnlabel">⚠ ${esc(warn.label)}${st.filter(x => x.warning).length > 1 ? ` ×${st.filter(x => x.warning).length}` : ''}</small>` : ''}</span>
          <span class="bg-sum">${d.slots ? `${PERSON_GLYPH}` : ''}${esc(summary)}</span></button>` };
      }).sort((a, b) => Number(!!b.warn) - Number(!!a.warn) || BUILDINGS.findIndex(x => x.id === a.def) - BUILDINGS.findIndex(x => x.id === b.def));
      return chips + `${sites.length ? `<div class="rows">${sites.map(b => this.siteRow(w, b)).join('')}</div>` : ''}<div class="rows">${rows.map(r => r.html).join('') || (sites.length ? '' : '<p class="empty">Nothing here.</p>')}</div>`;
  }

  /** what can be built: the unlocked buildings by group, paths, and what's still locked */
  private catalogList(w: World) {
    const matches = (d: typeof BUILDING_BY_ID[string]) => this.catalogGroup === 'all' || buildingGroup(d.id) === this.catalogGroup;
    const short = (def: typeof BUILDING_BY_ID[string]) => Object.entries(def.cost).some(([k, n]) => stockOf(w, k as InputKey) < (n ?? 0));
    const outputs = (def: typeof BUILDING_BY_ID[string]) => [...new Set((def.recipes ?? []).map(r => r.output))].map(o => icon(o)).join('');
    const card = (def: typeof BUILDING_BY_ID[string]) => `<div class="bp compact${short(def) ? ' short' : ''}"><details data-key="catalog-${def.id}"><summary><span class="bp-ico">${icon(def.id,'bico')}</span><span class="bp-main"><b>${esc(def.name)}${snowChip(def.id)}</b><small class="cost">${costHtml(def.cost,w)}${outputs(def) ? `<span class="outs" aria-label="makes">${outputs(def)}</span>` : ''}</small></span></summary><p>${esc(def.blurb)}</p></details><button type="button" class="place" data-act="build" data-arg="${def.id}" aria-label="Place ${esc(def.name)}">${ROUTE_GLYPH.build}</button></div>`;
    const missing = BUILDINGS.filter(d => !w.owned.includes(d.id) && matches(d)).map(d => {
      const r = researchLeft(w).find(r => r.unlocks.includes(d.id));
      return `<button type="button" class="row compact" data-act="catalog-help" data-arg="${d.id}"><span class="who"><b>${icon(d.id)} ${esc(d.name)}</b><small>${r ? `Research ${esc(r.name)}` : 'Blueprint needed'}</small></span><span>→</span></button>`;
    }).join('');
    return `${(['food','work','comfort','storage'] as const).map(g => { const defs = w.owned.map(id => BUILDING_BY_ID[id]).filter(d => buildingGroup(d.id) === g); return defs.length ? `<h3 class="group">${CATALOG_GROUP[g]}</h3><div class="bps">${defs.map(card).join('')}</div>` : ''; }).join('')}<h3>Paths</h3><div class="bp"><div><b>Paths</b><small>+25% walking · 1 wood/tile</small></div><button type="button" class="act" data-act="paths">Plan</button></div><details data-key="missing-buildings"><summary>Locked</summary><div class="rows">${missing}</div></details>`;
  }

  private siteRow(w: World, b: Building) {
    const def = BUILDING_BY_ID[b.def];
    const left = remainingCost(b);
    const need = Object.keys(left).length;
    const pct = Math.round((b.progress / siteWork(b)) * 100);
    const stage = def.stages ? `Stage ${(b.stage ?? 0) + 1} of ${def.stages.length}: ${def.stages[b.stage ?? 0].label.toLowerCase()} · ` : '';
    const status = stage + (need ? `Needs ${Object.entries(left).map(([r, n]) => `${Math.ceil(n ?? 0)} ${goodLabel(r as InputKey)}`).join(', ')}` : `Building · ${pct}%`);
    const ratio = need ? 1 - sum(left) / Math.max(1, sum(costOf(b))) : b.progress / siteWork(b);
    return `<button type="button" class="row compact site" data-act="building" data-arg="${b.uid}"><span class="who"><b>${icon(def.id)} ${esc(def.name)}</b><small>${esc(status)}</small></span><span class="mini ${need ? 'haul' : ''}"><i style="width:${Math.round(ratio * 100)}%"></i></span></button>`;
  }

  startPlacing(defId: string) {
    const w = this.getWorld();
    const c = this.view.viewCenter();
    const spot = findSpot(w, defId, c.x, c.y, false) ?? { x: Math.round(c.x), y: Math.round(c.y) };
    this.view.placing = { def: defId, x: spot.x, y: spot.y, rot: 0 };
    this.view.focus(spot.x + BUILDING_BY_ID[defId].w / 2, spot.y + BUILDING_BY_ID[defId].h / 2, 0.55);
    this.open = false; this.detail = null; this.view.selected = null;
    this.render(true);
  }

  /** turn the blueprint being placed a quarter-turn, keeping it centred where it was */
  rotatePlacing() {
    const pl = this.view.placing; if (!pl) return;
    const a = footprint(pl.def, pl.rot ?? 0), rot = ((pl.rot ?? 0) + 1) % 4, b = footprint(pl.def, rot);
    this.view.placing = { ...pl, rot, x: Math.round(pl.x + a.w / 2 - b.w / 2), y: Math.round(pl.y + a.h / 2 - b.h / 2) };
    this.render(true);
  }

  private renderPlaceBar(w: World) {
    const el = this.root.querySelector('#placebar') as HTMLElement;
    if (this.view.pathMode) {
      const planned = w.paths.filter(p => p === 1).length;
      const html = `<div class="pb-text"><b>Paths</b><small>Tap tiles · 1 wood each · ${planned} planned${planned > w.res.wood ? ` · only ${Math.floor(w.res.wood)} wood` : ''}</small></div>
        <button type="button" class="act" data-act="paths-done">Done</button>`;
      if (html !== this.lastPlaceBar) { replaceMarkup(el, html); this.lastPlaceBar = html; }
      el.classList.add('two'); el.hidden = false; return;
    }
    el.classList.remove('two');
    const pl = this.view.placing;
    if (!pl) { el.hidden = true; el.innerHTML = ''; this.lastPlaceBar = ''; return; }
    const def = BUILDING_BY_ID[pl.def];
    const chk = canPlace(w, pl.def, pl.x, pl.y, pl.rot ?? 0);
    const eff = def.needs ? efficiencyAt(w, pl.def, pl.x, pl.y, pl.rot ?? 0) : null;
    const effText = eff && chk.ok ? `${eff.label} · ${Math.round(eff.eff * 100)}%` : '';
    const html = `<div class="pb-text"><b>${icon(def.id)} ${esc(def.name)}</b><small class="cost">${costHtml(def.cost,w)}</small><small${eff && chk.ok && eff.eff < 0.6 ? ' class="low"' : ''}>${chk.ok ? (effText ? esc(effText) : def.decor ? 'Tap to move · adds beauty' : 'Tap to move · arrow is the door') : esc(chk.reason)}</small>${eff ? meter(eff.eff * 100, 'Site efficiency') : ''}</div>
      <button type="button" class="ghost rotate" data-act="place-rotate" aria-label="Rotate" title="Rotate (R)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12a7 7 0 1 1-2.05-4.95" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path d="M18.6 3.6v4.6H14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>Rotate</button>
      <button type="button" class="ghost" data-act="place-cancel">Cancel</button>
      <button type="button" class="act" data-act="place-confirm" ${chk.ok ? '' : 'disabled'}>Place here</button>`;
    if (html !== this.lastPlaceBar) { replaceMarkup(el, html); this.lastPlaceBar = html; }
    el.hidden = false;
  }

  private buildingDetail(w: World, uid: number) {
    const b = buildingByUid(w, uid); if (!b) return '';
    const def = BUILDING_BY_ID[b.def];
    if (!b.built) {
      const builders = alive(w).filter(c => c.task && 'site' in c.task && c.task.site === b.uid);
      const mats = Object.entries(costOf(b)).map(([r, n]) => {
        const ms = membersOf(r as InputKey), got = ms.reduce((m, x) => m + (b.delivered[x] ?? 0), 0);
        const mix = ms.length > 1 ? ms.filter(x => (b.delivered[x] ?? 0) >= 0.5).map(x => `${Math.floor(b.delivered[x] ?? 0)} ${goodName(x)}`).join(', ') : '';
        const label = inputName(r as InputKey);
        return `<li><button type="button" class="text-link" data-act="source" data-arg="${r}">${icon(r)}${label.charAt(0).toUpperCase() + label.slice(1)}${mix ? ` (${mix})` : ''} →</button><b>${Math.floor(got)} / ${n}</b></li>`;
      }).join('');
      return `<div class="detail"><div class="d-head"><button type="button" class="ghost back" data-act="back">← Buildings</button></div>
        <h2 class="bh">${icon(def.id, 'hico')}${esc(def.name)}</h2><p class="blurb">${def.stages ? `${esc(def.blurb)}</p><p class="prefs">Stage <b>${(b.stage ?? 0) + 1} of ${def.stages.length}</b>: ${esc(def.stages[b.stage ?? 0].label)}. Then: ${esc(def.stages.slice((b.stage ?? 0) + 1).map(x => x.label.toLowerCase()).join(', ') || 'done')}.` : 'Under construction.'}</p>
        ${def.moodGate ? `<p class="${alive(w).filter(c => c.mood >= def.moodGate!).length ? 'prefs' : 'warnline'}">${alive(w).filter(c => c.mood >= def.moodGate!).length}/${alive(w).length} settlers at mood ${def.moodGate}+ will build it${laborers(w).filter(c => c.mood >= def.moodGate!).length ? '' : ' · none are laborers'}</p>` : ''}
        <h3>Materials</h3><ul class="thoughts">${mats || '<li><span>No materials needed</span></li>'}</ul>
        <h3>Work</h3><p class="prefs">${Math.floor(b.progress / siteWork(b) * 100)}% built · ${builders.length ? `${builders.map(c => personLink(c)).join(', ')} on it` : laborers(w).length ? 'waiting for a laborer' : 'no laborers free'}</p>
        <button type="button" class="ghost" data-act="review-jobs">Settlers →</button>${this.releaseButton(w, b)}<button type="button" class="ghost danger" data-act="cancel-site" data-arg="${b.uid}">Cancel</button></div>`;
    }
    const workers = workersAt(w, b.uid);
    const recs = recipesOf(b), cur = currentRecipe(w, b);
    // whether a recipe's ingredients can come from anywhere: a building owned now, one that could be drafted, or nowhere on this map
    const reach = (r: Recipe) => reachText(w, r, false);
    // one row per recipe, in the order they're tried: order arrows, stars, inputs → output, the stock target, and a checkbox.
    // The one being made is tinted; one that's waiting rings the missing input and shows what would make it.
    const blocked0 = blockedReason(w, b);
    let recipe = !recs.length ? '' : `<h3>Recipes</h3>${w.foreman && recs.length > 1 ? `<p class="muted hint">${b.handRecipes ? `${HAND_GLYPH} Set by you. <button type="button" class="text-link" data-act="hand-back" data-arg="b:${b.uid}">Hand back to the foreman</button>` : 'Set by the foreman for the charter. Change one to set them yourself.'}</p>` : ''}<div class="recipes">${orderedRecipes(b).map(({r, i}, position) => {
          const on = recipeOn(b, i), now = on && r === cur && !blocked0;
          const missing = Object.keys(r.inputs).filter(k => on && optionsOf(b, k as InputKey).reduce((n, x) => n + w.res[x] + (b.inbox[x] ?? 0), 0) < (r.take[k as InputKey] ?? 0)) as InputKey[];
          const waiting = on && (missing.length > 0 || (r === cur && !!blocked0));
          const route = missing.length ? metricRoutes(w, { kind: 'stock', resources: membersOf(missing[0]), amount: 1 })[0]?.route : undefined;
          const tiles = route && route.state !== 'ready' ? route.state === 'never' ? `<span class="rtile never" title="Not on this map" role="img" aria-label="Not on this map">${ROUTE_GLYPH.never}</span>` : route.steps.map(st => { const name = BUILDING_BY_ID[st.def].name; const label = st.how === 'build' ? `Build ${name}` : st.how === 'study' ? `Study ${RESEARCH_BY_ID[st.research!].name}` : `Draft a ${name.toLowerCase()}`;
            const inner = `${icon(st.def)}<i class="rb ${st.how}">${ROUTE_GLYPH[st.how]}</i>`;
            return st.how === 'draft' ? `<span class="rtile draft" title="${esc(label)}" role="img" aria-label="${esc(label)}">${inner}</span>` : `<button type="button" class="rtile ${st.how}" data-act="catalog-help" data-arg="${st.def}" title="${esc(label)}" aria-label="${esc(label)}">${inner}</button>`; }).join('') : '';
          // a single good links to where it comes from; a category or slot shows its options and opens them below
          const ins = Object.entries(r.take).map(([k, n]) => {
            const miss = missing.includes(k as InputKey) ? ' missing' : '', amt = `<b>${n ?? 0}</b>`;
            if (!isGroup(k)) return `<button type="button" class="rin${miss}" data-act="source" data-arg="${k}" title="${esc(inputName(k as InputKey))}: where it comes from">${icon(k)}${amt}</button>`;
            const key = `${b.uid}:${i}:${k}`, open = this.optsOpen === key, shown = optionsOf(b, k as InputKey).filter(x => optionState(w, b, x) !== 'never');
            const cut = membersOf(k as InputKey).some(x => !optionOn(b, k as InputKey, x));
            return `<button type="button" class="rin grp${miss}${cut ? ' cut' : ''}" data-act="recipe-options" data-arg="${key}" aria-expanded="${open}" title="${esc(inputName(k as InputKey))}: choose which kinds">${shown.length ? `<span class="rgrp">${shown.slice(0, 4).map(x => icon(x)).join('')}</span>` : icon(k)}${amt}</button>`;
          }).join('');
          const optsKey = Object.keys(r.inputs).find(k => this.optsOpen === `${b.uid}:${i}:${k}`) as InputKey | undefined;
          const opts = optsKey ? `<div class="ropts" role="group" aria-label="${esc(inputName(optsKey))} this building may use">${membersOf(optsKey).map(x => { const st = optionState(w, b, x), on = optionOn(b, optsKey, x);
            return `<button type="button" class="ropt ${st}" role="checkbox" aria-checked="${on}" data-act="option-toggle" data-arg="${b.uid}:${optsKey}:${x}" title="${esc(inputName(x))}${st === 'never' ? ' · not made on this map' : st === 'can' ? ' · nothing makes it yet' : ''}"><span class="rbox">${on ? CHECK_GLYPH : ''}</span>${icon(x)}<b>${Math.floor(w.res[x])}</b></button>`; }).join('')}</div>` : '';
          const limit = b.productionLimits?.[r.output];
          return `<div class="rrow${now ? ' making' : waiting ? ' waiting' : ''}${on ? '' : ' off'}">
            <div class="rmain"><span class="rorder"><button type="button" data-act="recipe-priority" data-arg="${b.uid}:${i}:-1" aria-label="Try ${esc(inputName(r.output))} earlier" ${position === 0 ? 'disabled' : ''}>${CHEVRON_UP}</button><button type="button" data-act="recipe-priority" data-arg="${b.uid}:${i}:1" aria-label="Try ${esc(inputName(r.output))} later" ${position === recs.length - 1 ? 'disabled' : ''}>${CHEVRON_DOWN}</button></span>
              <span class="rbody">${starHtml(r.stars)}${ins ? `<span class="rins">${ins}</span>${ARROW_GLYPH}` : ''}<span class="rout" title="${esc(inputName(r.output))} · ${r.make} every ${+batchHours(r).toFixed(1)} worker-hours">${icon(r.output)}${r.make > 1 ? `<b>${r.make}</b>` : ''}${now ? '<i class="rnow" aria-label="Making now"></i>' : ''}</span></span>
              <label class="rtarget" title="Stop at this many">${TARGET_GLYPH}<span>${Math.floor(w.res[r.output])}/</span><input type="number" min="0" step="1" placeholder="∞" aria-label="Stock target for ${esc(inputName(r.output))}" data-act="production-target" data-arg="${b.uid}:${r.output}" data-production-limit data-building="${b.uid}" data-output="${r.output}" value="${limit ?? ''}"></label>
              <button type="button" class="rcheck" role="checkbox" aria-checked="${on}" data-act="recipe-toggle" data-arg="${b.uid}:${i}" aria-label="Make ${esc(inputName(r.output))}"><span>${on ? CHECK_GLYPH : ''}</span></button></div>
            ${opts}${waiting && missing.length ? `<div class="rwait">${missing.map(k => `<span class="rno">${icon(k)}${esc(inputName(k))}</span>`).join('')}${tiles}</div>` : ''}
          </div>`;
        }).join('')}</div>`;
    const effLine = def.needs ? `<p class="prefs">Site ${Math.round(b.eff * 100)}% · ${esc(efficiencyAt(w, b.def, b.x, b.y, b.rot).label)}</p>${meter(b.eff * 100, 'Site efficiency')}` : '';
    const inboxLine = recs.some(r => Object.keys(r.inputs).length) ? `<details data-key="buffers-${b.uid}"><summary>Shelves · in ${Math.ceil(Object.values(b.inbox).reduce((n,x)=>n+(x??0),0))}/${INPUT_CAPACITY} · out ${Math.ceil(Object.values(b.outbox).reduce((n,x)=>n+(x??0),0))}/${OUTBOX_CAP}</summary><p class="prefs">${Object.entries(b.inbox).filter(([,n])=>(n??0)>=0.5).map(([r,n])=>goodHtml(r as ResourceId,Math.floor(n??0))).join(', ') || 'Empty'}</p></details>` : '';
    const blocked = blockedReason(w, b);
    const remedyLine = def.patients ? `<details data-key="clinic-remedies"><summary>Remedies · ${Math.floor(w.res.tonic + w.res.poultice)} stored</summary><p class="prefs">Remedies in storage: ${w.res.tonic >= 0.5 || w.res.poultice >= 0.5 ? `${Math.floor(w.res.tonic)} tonic, ${Math.floor(w.res.poultice)} poultice. Each speeds treatment; a tonic never botches.` : '<b>none</b>. An apothecary makes them.'}</p><button type="button" class="text-link" data-act="source" data-arg="remedy">Sources →</button></details>` : '';
    const admissions = def.patients && START.clinicTriage ? clinicAdmissions(w) : null;
    const waiting = admissions ? alive(w).filter(c=>bedridden(c)&&!admissions.has(c.id)) : [];
    const waitLine = waiting.length ? `<p class="warnline">Waiting: ${waiting.map(c=>`${personLink(c)} · ${Math.round(c.illness!.severity)}`).join(', ')}</p>` : '';
    const patients = def.patients ? `<p class="prefs">Patients: ${patientsAt(w,b).map(c=>`${personLink(c)} · ${esc(c.illness!.name)} ${Math.round(c.illness!.severity)}${c.goalReached ? '' : ' · arriving'}`).join(', ') || 'None'}</p>${START.clinicTriage ? '<p class="muted">Worst cases first.</p>' : ''}` : '';
    const larderLine = def.id === 'pavilion' ? `<h3>Larder</h3><ul class="thoughts">${Object.entries(larderOf(b)).filter(([, n]) => (n ?? 0) >= 1).map(([r, n]) => `<li>${icon(r)}<span>${Math.floor(n ?? 0)} ${esc(goodLabel(r as InputKey))}</span></li>`).join('') || '<li><span>Empty</span></li>'}</ul>${this.releaseButton(w, b)}` : '';
    const batchLine = b.batch ? `<p class="prefs">${icon(b.batch.output)} ${b.batch.make} ${esc(inputName(b.batch.output))} · ${Math.floor(b.batch.done / b.batch.make * 100)}%</p>${meter(b.batch.done / b.batch.make * 100, 'Batch progress')}` : '';
    let staff = larderLine + (blocked ? `<p class="warnline">${esc(blocked)}</p>` : '') + batchLine + effLine + inboxLine + patients + waitLine + remedyLine + (b.def === 'desk' ? this.deskLines(w) : '');
    if (def.slots) {
      const cur = workers.map(c => `<div class="row static">${avatar(c)}<span class="who">${personLink(c,false)}<small>${def.job ? `${SKILL_NAMES[def.job]} ${Math.floor(c.skills[def.job])} · ` : ''}${def.job === c.likes ? '♥ loves it' : def.job === c.dislikes ? '× hates it' : 'fine with it'}</small></span><button type="button" class="ghost" data-act="assign" data-arg="${c.id}:none">Remove</button></div>`).join('');
      const cand = workers.length < def.slots ? alive(w).filter(c => c.job !== b.uid).sort((a, z) => (def.job ? z.skills[def.job] - a.skills[def.job] : 0) + (Number(z.likes === def.job) - Number(a.likes === def.job)) * 2).map(c => {
        const cw = buildingByUid(w, c.job);
        return `<div class="row static">${avatar(c)}<span class="who">${personLink(c,false)}<small>${def.job ? `${SKILL_NAMES[def.job]} ${Math.floor(c.skills[def.job])} · ` : ''}${cw ? `now at ${esc(BUILDING_BY_ID[cw.def].name)}` : 'laborer'}${c.likes === def.job ? ' · ♥' : c.dislikes === def.job ? ' · ×' : ''}</small></span><button type="button" class="ghost" data-act="assign" data-arg="${c.id}:${b.uid}" ${bedridden(c) || c.sulking || c.errand != null ? 'disabled' : ''}>${bedridden(c) ? 'Ill' : c.sulking ? 'Sulking' : c.errand != null ? 'On errand' : 'Assign'}</button></div>`;
      }).join('') : '';
      const tradeN = def.job ? alive(w).filter(o => tradeOf(w, o) === def.job).length : 0;
      const prio = `<div class="store-set"><h3>Staff first</h3><div class="segs">${([[2, 'High'], [1, 'Normal'], [0, 'Low']] as const).map(([v, l]) => `<button type="button" class="seg${workPrio(b) === v ? ' on' : ''}" data-act="work-prio" data-arg="${b.uid}:${v}" aria-pressed="${workPrio(b) === v}">${l}</button>`).join('')}</div></div>${w.foreman ? `<p class="muted hint">${b.handPrio ? `${HAND_GLYPH} Set by you. <button type="button" class="text-link" data-act="hand-back" data-arg="b:${b.uid}">Hand back to the foreman</button>` : 'Set by the foreman. Change it to set it yourself.'}</p>` : ''}`;
      const tradeLine = def.job && !hasWork(w, b) ? '<p class="prefs">No work here now</p>' : ''; void tradeN;
      staff += `${prio}${tradeLine}<h3>Workers ${workers.length}/${def.slots}</h3><div class="rows">${cur || '<p class="muted">Nobody yet.</p>'}</div>${cand ? `<h3>Add someone</h3><p class="muted">${laborers(w).length} laborer${laborers(w).length === 1 ? '' : 's'} free</p><div class="rows">${cand}</div>` : ''}`;
    } else if (def.storage) {
      // what's in it first: a capacity bar split by kind of good, then a tile per good with its count, largest first
      const held = Object.values(b.stock).reduce((n, x) => n + (x ?? 0), 0);
      const goods = RESOURCES.filter(r => (b.stock[r.id] ?? 0) >= 0.5).sort((a, z) => (b.stock[z.id] ?? 0) - (b.stock[a.id] ?? 0));
      const spoils = !def.keepsFresh && FOODS.some(f => accepts(b, f));
      const bar = `<div class="store-bar" role="img" aria-label="${Math.floor(held)} of ${def.storage} stored">${goods.map(r => `<i class="k-${r.kind}" style="width:${((b.stock[r.id] ?? 0) / (def.storage ?? 1) * 100).toFixed(2)}%" title="${esc(r.name)} ${Math.floor(b.stock[r.id] ?? 0)}"></i>`).join('')}</div>`;
      const tiles = goods.map(r => { const n = Math.floor(b.stock[r.id] ?? 0), rot = spoils && FOODS.includes(r.id);
        return `<div class="stile k-${r.kind}${rot ? ' rot' : ''}" title="${esc(r.name)}${rot ? ' · spoiling here' : ''}">${icon(r.id)}<b>${n}</b><small>${esc(r.name)}</small>${rot ? `<i class="rot-mark" aria-label="spoiling">${SPOIL_GLYPH}</i>` : ''}</div>`; }).join('');
      const mode = !b.allow ? 'all' : b.allow.length === FOODS.length && FOODS.every(f => b.allow!.includes(f)) ? 'food' : b.allow.length === GOODS.length && GOODS.every(f => b.allow!.includes(f)) ? 'goods' : 'custom';
      const preset = (id: string, label: string) => `<button type="button" class="seg${mode === id ? ' on' : ''}" data-act="store-preset" data-arg="${b.uid}:${id}" aria-pressed="${mode === id}">${label}</button>`;
      const items = RESOURCES.map(r => { const on = accepts(b, r.id); return `<button type="button" class="ptile${on ? ' on' : ''}" data-act="store-item" data-arg="${b.uid}:${r.id}" aria-pressed="${on}" title="${esc(r.name)}" aria-label="${on ? 'Accepting' : 'Not accepting'} ${esc(r.name)}">${icon(r.id)}</button>`; }).join('');
      staff += `<div class="store-head"><span class="store-num"><b>${Math.floor(held)}</b>/${def.storage}</span>${spoils ? `<span class="fresh bad" title="Raw food and meals spoil here">${SPOIL_GLYPH} Food spoils</span>` : def.keepsFresh ? `<span class="fresh good" title="Keeps food fresh">${FRESH_GLYPH} Keeps fresh</span>` : ''}</div>${bar}
        <div class="stiles">${tiles || '<p class="empty">Empty</p>'}</div>
        <div class="store-set"><h3>Fill first</h3><div class="segs">${([[2, 'High'], [1, 'Normal'], [0, 'Low']] as const).map(([v, l]) => `<button type="button" class="seg${storePrio(b) === v ? ' on' : ''}" data-act="store-prio" data-arg="${b.uid}:${v}" aria-pressed="${storePrio(b) === v}">${l}</button>`).join('')}</div></div>
        <div class="store-set"><h3>Takes</h3><div class="segs">${preset('all', 'All')}${preset('food', 'Food')}${preset('goods', 'Goods')}</div></div>
        <details data-key="storage-items-${b.uid}"${mode === 'custom' ? ' open' : ''}><summary>Pick items${mode === 'custom' ? ` · ${b.allow!.length}` : ''}</summary><div class="ptiles">${items}</div></details>`;
    } else if (def.beds) {
      const sleepers = alive(w).filter(c => c.bed === b.uid).map(c => personLink(c)).join(', ');
      staff += `<p class="prefs">Sleeps ${def.beds}${sleepers ? `: ${sleepers}` : ''}.</p>`;
    }
    return `<div class="detail"><div class="d-head"><button type="button" class="ghost back" data-act="back">← Buildings</button></div>
      <h2 class="bh">${icon(def.id, 'hico')}${esc(def.name)}${snowChip(def.id)}</h2><p class="blurb">${esc(def.blurb)}</p>${pauseRow(w, b)}${staff}${recipe}</div>`;
  }

  private deskLines(w: World) {
    const r = w.research; if (!r) return '';
    const cur = r.current ? RESEARCH_BY_ID[r.current] : undefined;
    const done = r.done.map(id => RESEARCH_BY_ID[id].name).join(', ');
    if (!cur) return `<button type="button" class="ghost" data-act="research-open">${icon('desk')} Research →</button>`;
    const need = researchStillNeeds(w);
    const goods = Object.entries(cur.cost).map(([k, n]) => { const left = need[k as InputKey] ?? 0; const nm = inputName(k as InputKey); return `<li><button type="button" class="text-link" data-act="source" data-arg="${k}">${icon(k)}${esc(nm.charAt(0).toUpperCase() + nm.slice(1))} →</button><b>${Math.floor((n ?? 0) - left)} / ${n}</b></li>`; }).join('');
    return `<h3>Studying ${esc(cur.name)}</h3><p class="prefs">${esc(cur.desc)} ${cur.unlocks.length ? `Unlocks <b>${esc(cur.unlocks.map(u => BUILDING_BY_ID[u].name.toLowerCase()).join(' and '))}</b>.` : `<b>${esc(cur.effect ?? '')}</b>`}</p>
      <ul class="thoughts">${goods}<li><span>Study</span><b>${Math.floor(r.progress)} / ${cur.hours} hours</b></li></ul>
      <button type="button" class="ghost" data-act="research-open">${icon('desk')} Research →</button>`;
  }

  /** the research screen: what's being studied, then the basics and each branch as tiles; pick one to see it and study it now */
  private researchView(w: World) {
    const r = w.research; if (!r) return '';
    const open = new Set(researchOpen(w).map(x => x.id));
    const state = (id: string) => r.done.includes(id) ? 'done' : r.current === id ? 'now' : open.has(id) ? 'open' : 'locked';
    const pct = (id: string) => { const x = RESEARCH_BY_ID[id]; const h = r.current === id ? r.progress : r.partial?.[id] ?? 0; return Math.min(100, h / x.hours * 100); };
    const pick = this.researchPick;
    const node = (id: string) => { const x = RESEARCH_BY_ID[id], st = state(id), p = pct(id);
      return `<button type="button" class="rn ${st}${pick === id ? ' sel' : ''}" data-act="research-pick" data-arg="${id}" aria-pressed="${pick === id}" title="${esc(x.name)}"><span class="rn-t">${icon(RESEARCH_ICON[id] ?? 'desk')}${st === 'done' ? `<i class="rn-b done">${CHECK_GLYPH}</i>` : st === 'locked' ? `<i class="rn-b lock">${LOCK_GLYPH}</i>` : ''}${p > 0 && st !== 'done' ? `<i class="rn-p"><b style="width:${p.toFixed(0)}%"></b></i>` : ''}</span><span class="rn-l">${esc(x.name)}</span></button>`; };
    const cur = r.current ? RESEARCH_BY_ID[r.current] : undefined;
    const need = researchStillNeeds(w);
    const goods = (x: typeof RESEARCH[number], delivered: boolean) => Object.entries(x.cost).map(([k, n]) => { const left = delivered ? need[k as InputKey] ?? 0 : n ?? 0; const got = (n ?? 0) - left;
      return `<span class="ifact${delivered && got >= (n ?? 0) ? ' ok' : ''}">${icon(k)}${delivered ? `${Math.floor(got)}/` : ''}${n}</span>`; }).join('');
    const scholar = desks(w).flatMap(b => workersAt(w, b.uid))[0];
    const head = cur ? `<div class="rcur"><span class="rcur-i">${icon(RESEARCH_ICON[cur.id] ?? 'desk')}</span><span class="rcur-m"><span class="rcur-t"><b>${esc(cur.name)}</b><small>${Math.floor(r.progress)}/${cur.hours}h</small></span><span class="rbar"><b style="width:${pct(cur.id).toFixed(1)}%"></b></span><span class="ifacts">${goods(cur, true)}<span class="grow"></span>${scholar ? `<button type="button" class="ipeople" data-act="colonist" data-arg="${scholar.id}" title="${esc(scholar.name)}">${avatar(scholar, 'avatar-mini')}</button>` : `<button type="button" class="fixbtn" data-act="desk"><span class="ftile">${icon('desk')}<i class="rb staff">${STAFF_GLYPH}</i></span>Staff</button>`}</span></span></div>` : '';
    const branches = [...new Set(RESEARCH.filter(x => x.branch).map(x => x.branch!))];
    const sel = pick ? RESEARCH_BY_ID[pick] : undefined;
    let detail = '';
    if (sel) {
      const st = state(sel.id), boost = LORE_BOOST[sel.id];
      const what = sel.unlocks.length ? `<span class="ifacts">${sel.unlocks.map(u => `<span class="ifact">${icon(u)}${esc(BUILDING_BY_ID[u].name)}</span>`).join('')}</span>`
        : boost ? `<span class="ifacts">${boost.defs.filter(d => BUILDING_BY_ID[d]).map(d => `<span class="ifact" title="${esc(BUILDING_BY_ID[d].name)}">${icon(d)}</span>`).join('')}<span class="ifact ok">+${Math.round((boost.mult - 1) * 100)}%</span></span>`
        : `<p class="rd-e">${esc(sel.effect ?? '')}</p>`;
      const left = Math.max(0, sel.hours - (r.current === sel.id ? r.progress : r.partial?.[sel.id] ?? 0));
      const action = st === 'open' ? `<button type="button" class="act" data-act="study" data-arg="${sel.id}">Study now</button>` : st === 'now' ? '<span class="rd-s now">Studying</span>' : st === 'done' ? `<span class="rd-s done">${CHECK_GLYPH} Learned</span>` : `<span class="rd-s">${LOCK_GLYPH} ${sel.after && !r.done.includes(sel.after) ? esc(RESEARCH_BY_ID[sel.after].name) : `${basicsDone(w)}/${BRANCHES_AFTER} basics`}</span>`;
      detail = `<div class="rdetail ${st}"><div class="rd-h">${icon(RESEARCH_ICON[sel.id] ?? 'desk')}<b>${esc(sel.name)}</b>${what}</div><div class="rd-f">${st === 'done' ? '' : `${goods(sel, false)}<span class="ifact">${CLOCK_GLYPH}${Math.ceil(left)}h</span>`}<span class="grow"></span>${action}</div></div>`;
    }
    return `<button type="button" class="ghost" data-act="tab" data-arg="build">← Buildings</button><h2 class="rtitle">Research</h2>${head}
      <h3 class="group">Basics</h3><div class="rbasics">${RESEARCH.filter(x => !x.branch).map(x => node(x.id)).join('')}</div>
      <h3 class="group">Branches${basicsDone(w) < BRANCHES_AFTER ? ` <span class="rn-gate">${LOCK_GLYPH}${basicsDone(w)}/${BRANCHES_AFTER}</span>` : ''}</h3>
      <div class="rbranches">${branches.map(bn => `<div class="rbr"><span class="rbr-n">${esc(bn)}</span><span class="rbr-c">${RESEARCH.filter(x => x.branch === bn).map(x => node(x.id)).join('<i class="rlink"></i>')}</span></div>`).join('')}</div>${detail}`;
  }


  private resumeCard(w: World) {
    const prog = charterProgress(w);
    const when = (() => { const t = Date.parse(this.resumeSavedAt); if (!t) return ''; const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} minute${m === 1 ? '' : 's'} ago` : m < 60 * 24 ? `${Math.round(m / 60)} hour${Math.round(m / 60) === 1 ? '' : 's'} ago` : `${Math.round(m / 1440)} day${Math.round(m / 1440) === 1 ? '' : 's'} ago`; })();
    const lines = [`Day ${day(w)} · ${alive(w).length} settlers · mood ${Math.round(avgMood(w))}${START.core.strain ? ` · strain ${Math.round(w.strain)}` : ''}`, prog ? `Charter ${w.chartersDone.length + 1} of 3: ${prog.charter.name}, ${prog.label}` : w.chartersDone.length ? `${w.chartersDone.length} charter${w.chartersDone.length > 1 ? 's' : ''} done` : 'No charter yet'];
    return `<div class="card-wrap"><p class="eyebrow">Welcome back${when ? ` · saved ${when}` : ''}</p><h2>${esc(colonyName(w))}</h2>
      <p class="lede">${lines.map(esc).join('<br>')}</p>
      <div class="opts"><button type="button" class="opt" data-act="resume"><b>Continue</b></button>
      ${this.confirmNew ? `<button type="button" class="opt danger" data-act="restart"><b>Yes, start over</b><span>This colony will be lost for good.</span></button>` : `<button type="button" class="opt" data-act="restart"><b>Start a new colony</b></button>`}</div>
      ${this.confirmNew ? '<button type="button" class="ghost skip" data-act="restart-cancel">Keep this colony</button>' : ''}</div>`;
  }

  /** the Menu tab: this run, a new colony, past runs and settings */
  private menuView(w: World) {
    const prog = charterProgress(w);
    const runs = (this.profile.runs as { result: string; day: number; charters: number; at?: string; name?: string }[]).slice().reverse();
    const wins = runs.filter(r => r.result === 'won').length;
    const date = (at?: string) => { const t = at ? new Date(at) : null; return t && !isNaN(+t) ? t.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : ''; };
    const run = (r: typeof runs[number]) => `<div class="mrun ${r.result === 'won' ? 'won' : 'lost'}">${r.result === 'won' ? TROPHY_GLYPH : SKULL_GLYPH}<span class="mr-n">${esc(r.name ?? (r.result === 'won' ? 'Won' : 'Lost'))}</span><span class="mr-d">${CLOCK_GLYPH}${r.day}</span><span class="mr-c" aria-label="${r.charters} of 3 charters">${[0, 1, 2].map(i => `<i class="${i < r.charters ? 'on' : ''}"></i>`).join('')}</span><span class="mr-t">${date(r.at)}</span></div>`;
    const prefs = this.prefs;
    const seg = (key: 'labels', opts: [string, string][]) => `<span class="segs">${opts.map(([v, l]) => `<button type="button" class="seg${prefs[key] === v ? ' on' : ''}" data-act="pref" data-arg="${key}:${v}" aria-pressed="${prefs[key] === v}">${l}</button>`).join('')}</span>`;
    const box = (key: 'calm') => `<button type="button" class="rcheck" role="checkbox" aria-checked="${!!prefs[key]}" data-act="pref" data-arg="${key}:${prefs[key] ? '' : '1'}"><span>${prefs[key] ? CHECK_GLYPH : ''}</span></button>`;
    return `<div class="mhead"><span class="mday">Day ${day(w)}</span><span class="mm"><b>${esc(colonyName(w))}</b><small>${prog ? `${esc(prog.charter.name)} · charter ${w.chartersDone.length + 1}/3` : w.chartersDone.length ? `${w.chartersDone.length} charters done` : 'No charter yet'}</small><small class="msaved">${SAVE_GLYPH}Saves automatically</small></span></div>
      ${this.confirmNew ? `<div class="mnew confirm"><span>${esc(colonyName(w))} will be lost for good.</span><button type="button" class="act danger" data-act="restart">New colony</button><button type="button" class="ghost" data-act="restart-cancel">Keep playing</button></div>`
        : `<button type="button" class="mnew" data-act="restart">${PLUS_GLYPH}New colony</button>`}
      <div class="mruns-h"><h3 class="group">Runs</h3>${runs.length ? `<span class="mwins">${TROPHY_GLYPH}${wins} / ${runs.length}</span>` : ''}</div>
      <div class="mruns">${runs.slice(0, 20).map(run).join('') || '<p class="empty">No finished runs yet</p>'}</div>
      <button type="button" class="mnew" data-act="guide-replay">${HELP_GLYPH}How to play</button>
      <h3 class="group">Settings</h3>
      <div class="msets"><div class="mset">${LABEL_GLYPH}<span>Building labels</span>${seg('labels', [['all', 'All'], ['selected', 'Selected']])}</div>
      <div class="mset">${MOTION_GLYPH}<span>Reduce motion</span>${box('calm')}</div></div>`;
  }

  applyPrefs() { this.view.labelMode = this.prefs.labels; this.root.classList.toggle('calm', this.prefs.calm); }

  private logList(w: World) {
    return `<ol class="log">${w.log.slice(-60).reverse().map(l => `<li class="t-${l.tone}"><time>${l.tone === 'bad' ? '⚠' : l.tone === 'good' ? '✓' : l.tone === 'love' ? '♥' : '•'} Day ${l.day}, ${String(l.hour).padStart(2, '0')}:00</time><span>${logText(w,l.text)}</span></li>`).join('')}</ol>`;
  }

  // ---------- Decisions ----------
  private renderModal(w: World, force: boolean) {
    const el = this.root.querySelector('#modal') as HTMLElement;
    let html = '';
    const d = w.decisions[0];
    if (d?.kind === 'charter-complete' && this.resumeOpen) this.celebrationStarted.set(d, null);
    if (w.status !== 'playing') html = this.endScreen(w);
    else if (this.resumeOpen) html = this.resumeCard(w);
    else if (d) {
      switch (d.kind) {
        case 'charter-complete':
          if (!this.celebrationStarted.has(d)) this.celebrationStarted.set(d, performance.now());
          html = charterCompletionCard(w, d); break;
        case 'charter': html = this.cards(d.tier === 1 ? 'Your first charter' : d.tier === 3 ? 'The final charter' : `Charter ${d.tier} of 3`,
          d.tier === 3 ? (d.options.length > 1 ? 'Finish one to win.' : 'Build it to win.') : `Reward: ${charterPreview(w, d.options[0]).rewards[0]}${START.core.strain ? ` · strain −${Math.round(START.relief.charter * 100)}%` : ''} · a cornerstone${w.patience != null ? (START.patience.charter >= 100 ? ' · patience back to full' : ` · +${START.patience.charter} patience`) : ''}`,
          d.options.map(id => this.charterOption(w, id))); break;
        case 'research': {
          const open = basicsDone(w) >= BRANCHES_AFTER;
          html = this.cards('Research',
          !w.research?.done.length ? 'Pick what to study first.'
            : open ? 'Pick a project.'
            : `Branches open after ${BRANCHES_AFTER} basics.`,
          d.options.map(id => { const r = RESEARCH_BY_ID[id]; return { title: r.name, body: `${esc(r.desc)}\n${r.unlocks.length ? `Unlocks: ${r.unlocks.map(u => `<span class="gd">${icon(u)}${esc(BUILDING_BY_ID[u].name)}</span>`).join(', ')}` : `<b>${esc(r.effect ?? '')}</b>`}`, tag: `${r.branch ? `${esc(r.branch)} · ` : 'Basics · '}${costHtml(r.cost)} · ${r.hours}h` }; }));
          break;
        }
        case 'blueprint': {
          const cost = rerollCost(w), can = w.gold >= cost;
          // each card lists what the building makes, best recipe first, so a reroll is a judgement about routes
          const recipeLines = (id: string) => [...(BUILDING_BY_ID[id].recipes ?? [])].sort((a, z) => z.stars - a.stars)
            .map(r => `<i class="stars">${'★'.repeat(r.stars)}${'☆'.repeat(3 - r.stars)}</i> ${recipeHtml(r)}${Object.keys(r.inputs).length ? ` · ${esc(reachText(w, r, true))}` : ''}`).join('\n');
          const charter = charterDef(w.charter);
          // what each blueprint leads to, so the pick is a judgement about routes without knowing every recipe: the
          // charter goals it opens the way to, and whether it's on the shortest set of drafts to the finale's fare
          const plan = finalePlan(w);
          const fare = plan.meal && plan.drink ? `${inputName(plan.meal)} and ${inputName(plan.drink)}` : '';
          const notes = (id: string) => {
            const def = BUILDING_BY_ID[id], out: string[] = [];
            const leads = draftLeadsTo(w, id);
            if (leads.length) out.push(...leads.slice(0, 2).map(t => `◆ The charter needs it: ${t}`));
            else if (charter && charterHelpers(charter.id).includes(id)) out.push('◆ Helps the charter');
            if (fare && plan.need.includes(id)) out.push(`★ Toward the finale: ${fare}`);
            if (def.cost.fine && stockOf(w, 'fine') < def.cost.fine && !['sawmill', 'kiln', 'carpenter'].some(m => w.owned.includes(m))) out.push('⚠ Needs materials');
            return out.length ? `\n${out.map(esc).join('\n')}` : '';
          };
          html = this.cards('A new blueprint', 'Pick one building to unlock.',
            d.options.map(id => { const b = BUILDING_BY_ID[id]; const rl = recipeLines(id); return { title: b.name, icon: id, body: `${rl || esc(b.blurb)}${notes(id)}`, tag: `Costs ${costHtml(b.cost)}${b.slots ? ` · ${b.slots} worker${b.slots > 1 ? 's' : ''}` : ''}` }; }),
            undefined,
            `<button type="button" class="ghost skip" data-act="reroll" title="Each reroll costs ${REROLL_STEP} more" ${can ? '' : 'disabled'}>Reroll · ${cost} gold</button>`);
          break;
        }
        case 'perk': html = this.cards('A cornerstone',
          'One permanent bonus.',
          d.options.map(id => this.cornerstoneOption(id))); break;
        case 'trade': html = this.tradeCard(w); break;
        case 'recruit': {
          const lede = `<p class="lede">⌂ ${beds(w)} beds · ${alive(w).length} settlers${beds(w) <= alive(w).length ? ' · ⚠ Needs a bed' : ''}</p>`;
          const body = `<div class="opts">${d.options.map((c, i) => recruitA(w, c, i)).join('')}</div>`;
          html = `<div class="card-wrap"><p class="eyebrow">Choose one</p><h2>New settlers</h2>${lede}${body}<button type="button" class="ghost skip" data-act="resolve" data-arg="99">Send all away</button></div>`; break;
        }
        case 'errand': { const e = w.errands.find(x => x.id === d.errandId); if (e) html = this.errandPicker(w, e, true); break; }
        case 'event': {
          const ev = EVENTS.find(e => e.id === d.eventId)!;
          html = `<div class="card-wrap event ${ev.tier}"><p class="eyebrow">${ev.tier === 'major' ? 'Trouble' : 'Event'}</p><h2>${esc(ev.title)}</h2><p class="lede">${esc(ev.text)}</p>
            <div class="opts">${ev.options.map((o, i) => this.eventOption(w, o, i)).join('')}</div></div>`;
          break;
        }
      }
    }
    const arriving = w.status === 'playing' && !d ? alive(w).find(c => c.settling) : undefined;
    if (!html && arriving) html = arrivalCard(w, arriving);
    if (!html && this.naming(w)) {
      if (!this.nameInit || this.nameSeed !== w.seed) { this.nameInit = colonyName(w); this.nameSeed = w.seed; this.nameDraft = null; }
      html = `<div class="card-wrap naming"><p class="eyebrow">A new settlement</p><h2>Name your colony</h2>
        <div class="nrow"><input type="text" class="nin" data-name-input maxlength="${NAME_MAX}" value="${esc(this.nameInit)}" aria-label="Colony name" autocomplete="off" spellcheck="false"><button type="button" class="nroll" data-act="name-roll" title="Another name" aria-label="Another name">${DICE_GLYPH}</button></div>
        <button type="button" class="act nok" data-act="name-ok">Confirm</button></div>`;
    }
    if (!html && this.guideWelcome(w)) html = this.welcomeCard();
    if (!html && this.help) html = this.helpCard(w);
    if (!html && this.strainOpen) html = this.strainCard(w);
    if (!html && this.picking != null) { const e = w.errands.find(x => x.id === this.picking); if (e) html = this.errandPicker(w, e, false); else this.picking = null; }
    const guided = html && d ? this.guideStep(w) : null;
    if (guided?.modal && guided.text) html = html.replace('</h2>', `</h2><p class="guide-line">${esc(guided.text)}</p>`);
    // a decision can be set aside to look at the colony: one button hides the whole card, and a bar brings it back
    const decisionKey = d ? JSON.stringify(d) : '';
    if (decisionKey !== this.peekKey) { this.peeking = false; this.peekKey = decisionKey; }
    if (!d || this.resumeOpen || w.status !== 'playing') this.peeking = false;
    if (html && d && !this.resumeOpen && w.status === 'playing') html = html.replace(/^(\s*<div class="card-wrap[^"]*"[^>]*>)/, `$1<button type="button" class="peek-btn" data-act="peek" title="Look at the colony" aria-label="Hide this choice and look at the colony">${EYE_GLYPH}</button>`);
    const bar = this.root.querySelector<HTMLElement>('#peekbar')!;
    const title = d ? (html.match(/<h2>(.*?)<\/h2>/)?.[1] ?? '') : '';
    if (w.status === 'won' && this.finalePeeking.has(w)) {
      const next = `<span class="pk-title">${esc(colonyName(w))} · town charter granted</span><button type="button" data-act="finale-back">Back to celebration</button>`;
      if (next !== this.lastPeekBar) { bar.innerHTML = next; this.lastPeekBar = next; }
      bar.hidden = false; html = '';
    } else if (this.peeking) {
      const next = `<span class="pk-paused">Ⅱ Paused</span><span class="pk-title">${title}</span><button type="button" data-act="peek-back">Back to choice</button>`;
      if (next !== this.lastPeekBar) { bar.innerHTML = next; this.lastPeekBar = next; }
      bar.hidden = false; html = '';
    } else bar.hidden = true;
    const nextDialogKey = d ? JSON.stringify(d) : arriving ? `arrive:${arriving.id}` : this.naming(w) ? `name:${this.nameInit}` : this.help ? `help:${this.help}` : this.strainOpen ? 'strain' : this.picking != null ? `errand:${this.picking}` : this.resumeOpen ? 'resume' : w.status;
    const changedDialog = nextDialogKey !== this.dialogKey;
    const wasOpen = !el.hidden;
    if (html && !wasOpen) {
      const a = document.activeElement as HTMLElement;
      this.returnFocus = a?.dataset.act ? { act: a.dataset.act, arg: a.dataset.arg ?? '' } : null;
    }
    if (force || html !== this.lastModal) { replaceMarkup(el, html, !changedDialog); this.lastModal = html; if (changedDialog && html) el.querySelector('.card-wrap')?.classList.add('enter'); }
    el.hidden = !html;
    const scene = el.querySelector<SVGElement>('.cc-scene');
    if (scene && w.status === 'won') {
      const began = this.finaleStarted.get(w);
      animateCharterScene(scene, began == null ? null : performance.now() - began, this.prefs.calm);
    } else if (scene && d?.kind === 'charter-complete') {
      const began = this.celebrationStarted.get(d);
      animateCharterScene(scene, began == null ? null : performance.now() - began, this.prefs.calm);
    }
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.tabIndex = -1;
    const heading = el.querySelector('h2');
    if (heading) { heading.id = 'dialog-title'; el.setAttribute('aria-labelledby', 'dialog-title'); }
    for (const id of ['hud', 'sheet', 'placebar', 'stage']) (this.root.querySelector(`#${id}`) as HTMLElement).inert = !!html;
    // the dialog itself takes focus, not its first option, so nothing looks preselected; Tab moves into the options
    if (html && (!wasOpen || !el.contains(document.activeElement))) el.focus({ preventScroll: true });
    const nin = el.querySelector<HTMLInputElement>('[data-name-input]'); if (nin && (!wasOpen || changedDialog)) { nin.focus({ preventScroll: true }); nin.select(); }
    if (html && (!wasOpen || changedDialog)) el.scrollTop = 0;
    this.dialogKey = nextDialogKey;
    if (!html && wasOpen) {
      const t = this.returnFocus;
      const target = t && [...this.root.querySelectorAll<HTMLElement>('[data-act]')].find(e => e.dataset.act === t.act && (e.dataset.arg ?? '') === t.arg);
      (target || this.root.querySelector<HTMLElement>('[data-act=tab]'))?.focus({ preventScroll: true });
      this.returnFocus = null;
    }
  }

  /** the trade screen: one row per good, cheapest first, set quantities with −, +1 and +5, and one Trade button does it all */
  private tradeCard(w: World) {
    const t = w.caravan; if (!t) return '';
    const key = `${t.trader}:${t.leaves}`;
    if (this.order.key !== key) this.order = { key, buy: {}, sell: {}, bps: [] };
    const o = this.order, gold = Math.floor(w.gold), cap = START.trade.sellCap;
    const left = Math.max(0, Math.ceil(t.leaves - w.hour));
    const tr = TRADER_BY_ID[t.trader];
    // what's needed: goods the charter counts, and inputs a staffed workshop is waiting on
    const charter = new Set<string>(charterCounted(w));
    const waiting = new Map<string, string>();
    for (const b of built(w)) if (recipesOf(b).length && workersAt(w, b.uid).length) for (const { r, i } of orderedRecipes(b)) if (recipeOn(b, i))
      for (const [k, n] of Object.entries(r.take) as [InputKey, number][]) { const ms = optionsOf(b, k); if (ms.reduce((m, x) => m + w.res[x] + (b.inbox[x] ?? 0), 0) < n) for (const x of ms) if (!waiting.has(x)) waiting.set(x, b.def); }
    const needTag = (r: string) => charter.has(r) ? `<i class="tneed" title="Charter" aria-label="charter">${STAR_GLYPH}</i>` : waiting.has(r) ? `<i class="tneed" title="${esc(BUILDING_BY_ID[waiting.get(r)!].name)} is waiting for this">${icon(waiting.get(r)!)}</i>` : '';
    const price = (p: number) => `<span class="tprice">${Number.isInteger(p) ? p : p.toFixed(1)}${icon('gold')}</span>`;
    const step = (side: 'buy' | 'sell', r: string, q: number, max: number) => `<span class="tstep"><button type="button" data-act="tq" data-arg="${side}:${r}:-1" aria-label="One fewer" ${q ? '' : 'disabled'}>−</button><b aria-label="${q} in the order">${q}</b><button type="button" data-act="tq" data-arg="${side}:${r}:1" ${q < max ? '' : 'disabled'}>+1</button><button type="button" data-act="tq" data-arg="${side}:${r}:5" ${q < max ? '' : 'disabled'}>+5</button></span>`;
    const sum = (q: number, g: number, side: 'buy' | 'sell') => `<span class="tsum ${side}">${q ? `${side === 'buy' ? '−' : '+'}${g}` : ''}</span>`;
    const nameOf = (r: string) => RESOURCES.find(x => x.id === r)!.name;
    // blueprints: a checkbox adds one to the order
    const bps = t.blueprints.map(b => { const def = BUILDING_BY_ID[b.id], on = o.bps.includes(b.id), helps = charterHelpers(w.charter ?? '').includes(b.id);
      return `<div class="trow${helps ? ' need' : ''}"><span class="tico">${icon(b.id)}<i class="rb draft">${ROUTE_GLYPH.draft}</i></span><span class="tname"><b>${esc(def.name)}${helps ? `<i class="tneed" title="Helps your charter">${STAR_GLYPH}</i>` : ''}</b></span>${price(b.price)}<button type="button" class="rcheck" role="checkbox" aria-checked="${on}" data-act="tq-bp" data-arg="${b.id}" aria-label="Buy the ${esc(def.name)} blueprint"><span>${on ? CHECK_GLYPH : ''}</span></button>${sum(on ? 1 : 0, b.price, 'buy')}</div>`; }).join('');
    const wares = (Object.entries(t.stock) as [ResourceId, { n: number; price: number }][]).filter(([, it]) => it.n > 0).sort((a, b) => a[1].price - b[1].price || a[0].localeCompare(b[0])).map(([r, it]) => {
      const q = Math.min(o.buy[r] ?? 0, it.n);
      return `<div class="trow${charter.has(r) || waiting.has(r) ? ' need' : ''}"><span class="tico">${icon(r)}</span><span class="tname"><b><span class="tn">${esc(nameOf(r))}</span>${needTag(r)}</b><small><span title="You have">${BOX_GLYPH}${Math.floor(w.res[r])}</span><span title="The trader has">${icon('caravan')}${it.n}</span></small></span>${price(it.price)}${step('buy', r, q, it.n)}${sum(q, q * it.price, 'buy')}</div>`;
    }).join('');
    const mine = RESOURCES.filter(x => w.res[x.id] >= 1 && sellPrice(w, x.id) > 0).sort((a, b) => sellPrice(w, a.id) - sellPrice(w, b.id) || a.name.localeCompare(b.name)).map(x => {
      const p = sellPrice(w, x.id), sold = t.sold[x.id] ?? 0, max = saleQuantity(cap, Math.floor(w.res[x.id]), cap - sold), q = Math.min(o.sell[x.id] ?? 0, max);
      return `<div class="trow${charter.has(x.id) || waiting.has(x.id) ? ' need' : ''}"><span class="tico">${icon(x.id)}</span><span class="tname"><b><span class="tn">${esc(x.name)}</span>${needTag(x.id)}</b><small><span title="You have">${BOX_GLYPH}${Math.floor(w.res[x.id])}</span><span title="Sold / most they buy">${sold}/${cap}</span></small></span>${price(p)}${step('sell', x.id, q, max)}${sum(q, Math.floor(q * p + 1e-9), 'sell')}</div>`;
    }).join('');
    const tot = this.orderTotals(w);
    const after = gold - tot.out + tot.in, any = Object.keys(o.buy).length + Object.keys(o.sell).length + o.bps.length > 0;
    const name = tr.name.charAt(0).toUpperCase() + tr.name.slice(1);
    return `<div class="card-wrap trade"><p class="eyebrow">${icon('caravan')} Leaves in ${left}h</p><div class="thead"><h2>${esc(name)}</h2><span class="goldnum">${icon('gold')}${gold}</span></div>
      <details data-key="trader-lore"><summary>About this trader</summary><p>${esc(tr.who)}</p></details>
      ${bps ? `<h3 class="group">Blueprints</h3><div class="tlist">${bps}</div>` : ''}
      <h3 class="group">Buy</h3><div class="tlist">${wares || '<p class="empty">Sold out</p>'}</div>
      <h3 class="group">Sell <span>up to ${cap} each</span></h3><div class="tlist">${mine || '<p class="empty">Nothing this trader wants</p>'}</div>
      <div class="ttotal${after < 0 ? ' short' : ''}"><span class="tt-l"><span class="tt-f">${tot.out ? `<b class="buy">−${tot.out}</b>` : ''}${tot.in ? `<b class="sell">+${tot.in}</b>` : ''}</span><span class="tt-g">${icon('gold')}<b>${gold}</b>${ARROW_GLYPH}<b class="after">${after}</b></span></span>
        <button type="button" class="act" data-act="trade-go" ${any && after >= 0 ? '' : 'disabled'}>Trade</button></div>
      <button type="button" class="ghost tdone" data-act="resolve" data-arg="0">Leave</button></div>`;
  }

  /** gold the order spends and earns, as the caravan would count it */
  private orderTotals(w: World) {
    const t = w.caravan, o = this.order; let out = 0, inn = 0;
    if (!t) return { out, in: inn };
    for (const [r, q] of Object.entries(o.buy)) { const it = t.stock[r as ResourceId]; if (it && q) out += Math.min(q, it.n) * it.price; }
    for (const id of o.bps) { const b = t.blueprints.find(x => x.id === id); if (b) out += b.price; }
    for (const [r, q] of Object.entries(o.sell)) if (q) inn += Math.floor(q * sellPrice(w, r as ResourceId) + 1e-9);
    return { out, in: inn };
  }

  /** a charter offer: each condition with how close the colony is, the buildings its goods still need, and what it pays */
  private charterOption(w: World, id: string) {
    const c = charterDef(id)!, p = charterPreview(w, id);
    const route = (r: Route, good?: ResourceId) => {
      const lead = good ? goodHtml(good) : '';
      if (r.state === 'never') return `<span class="route never">${lead}⚠ not on this map</span>`;
      if (r.state === 'ready') return `<span class="route ready">${lead}✓ ${r.by ? `${icon(r.by)}${esc(BUILDING_BY_ID[r.by].name.toLowerCase())} makes ${good ? 'it' : 'them'}` : 'made here'}</span>`;
      const step = (s: Route['steps'][number]) => {
        const how = s.how === 'build' ? 'build' : s.how === 'study' ? `study ${esc(RESEARCH_BY_ID[s.research!].name)}` : 'draft';
        return `<span class="step ${s.how}">${icon(s.def)}${esc(BUILDING_BY_ID[s.def].name.toLowerCase())} <i>${how}</i></span>`;
      };
      return `<span class="route">${lead}needs ${r.steps.map(step).join(' ')}</span>`;
    };
    const rows = p.conditions.map(x => `<span class="cond${x.met ? ' met' : ''}"><span class="ct"><i aria-hidden="true">${x.met ? '✓' : '○'}</i>${esc(x.text)}${x.have ? ` <em>${esc(x.have)}</em>` : ''}</span>`
      + `${x.route && !x.met ? route(x.route) : ''}${x.routes && !x.met ? x.routes.map(r => route(r.route, r.good)).join('') : ''}</span>`).join('');
    const readies = p.readies.length ? `<span class="cond readies"><span class="ct"><i aria-hidden="true">★</i>Sets up the Hall: ${esc(p.readies.join(', '))}</span></span>` : '';
    return { title: c.name, body: `<span class="conds">${rows}${readies}</span>`, tag: '', cls: 'charter' };
  }

  /** a cornerstone: its own icon, the bonus, and any cost marked apart */
  private cornerstoneOption(id: string) {
    const perk = PERK_BY_ID[id];
    return { title: perk.name, icon: CORNERSTONE_ICON[id] ?? 'cornerstone', body: esc(perk.desc) + (perk.cost ? `\n<em class="cost">But: ${esc(perk.cost)}</em>` : ''), tag: '' };
  }

  /** an event choice: what it costs as a have/need pill (red, and the choice dimmed, when short), and when short what happens instead */
  private eventOption(w: World, o: EventOption, i: number) {
    const have: Record<EventNeed, number> = { gold: Math.floor(w.gold), meal: Math.floor(mealTotal(w)), drink: Math.floor(drinkTotal(w)), food: Math.floor(edibleTotal(w)), wood: Math.floor(w.res.wood), planks: Math.floor(w.res.planks) };
    const iconFor: Record<EventNeed, string> = { gold: 'gold', meal: 'meal', drink: 'drink', food: 'rawFood', wood: 'wood', planks: 'planks' };
    const pill = (ico: string, h: number, n: number, what: string) => `<span class="cost-pill${h < n ? ' short' : ''}" title="${h} of ${n} ${what}" aria-label="${h} of ${n} ${what}">${icon(ico)}${h}/${n}</span>`;
    const needs = Object.entries(o.needs ?? {}) as [EventNeed, number][];
    const pills = needs.map(([k, n]) => pill(iconFor[k], have[k], n, k));
    if (o.effect === 'moonDance') pills.push(pill('meal', Math.floor(mealTotal(w)), alive(w).filter(c => !bedridden(c)).length, 'meals for the settlers'));
    const short = needs.some(([k, n]) => have[k] < n);
    return `<button type="button" class="opt ev${short ? ' short' : ''}" data-act="resolve" data-arg="${i}"><b><span class="evl">${esc(o.label)}</span>${pills.length ? `<span class="pills">${pills.join('')}</span>` : ''}</b><span>${esc(o.detail)}</span>${short && o.short ? `<span class="instead">Short: ${esc(o.short)}</span>` : ''}</button>`;
  }

  private cards(title: string, lede: string, opts: { title: string; body: string; tag: string; color?: string; icon?: string; disabled?: boolean; cls?: string }[], skip?: string, extra = '') {
    return `<div class="card-wrap"><p class="eyebrow">Choose one</p><h2>${esc(title)}</h2><p class="lede">${esc(lede)}</p>
      <div class="opts">${opts.map((o, i) => `<button type="button" class="opt${o.cls ? ` ${o.cls}` : ''}" data-act="resolve" data-arg="${i}"${o.disabled ? ' disabled' : ''}>
        <b>${o.color ? `<span class="dot" style="background:${o.color}"></span>` : ''}${o.icon ? icon(o.icon, 'cico') : ''}${esc(o.title)}</b>
        ${o.body.split('\n').map(line => `<span>${line}</span>`).join('')}${o.tag ? `<small>${o.tag}</small>` : ''}</button>`).join('')}</div>
      ${skip ? `<button type="button" class="ghost skip" data-act="resolve" data-arg="99">${esc(skip)}</button>` : ''}${extra}</div>`;
  }

  private endScreen(w: World) {
    const won = w.status === 'won';
    if (won) {
      if (!this.finaleStarted.has(w)) this.finaleStarted.set(w, performance.now());
      return finalCelebrationCard(w, this.ledger());
    }
    const s = w.stats;
    const recalled = w.lostTo === 'patience';
    return `<div class="card-wrap end ${won ? 'won' : 'lost'}"><p class="eyebrow">${won ? 'Victory' : recalled ? `${esc(colonyName(w))} recalled` : `${esc(colonyName(w))} collapsed`}</p>
      <h2>${won ? `${esc(colonyName(w))} is a town` : recalled ? 'The Crown has run out of patience' : 'The kettle remains'}</h2>
      <p class="lede">${won ? 'All three charters complete.' : recalled ? `${w.chartersDone.length ? `${w.chartersDone.length} of 3 charters done, but the` : 'The'} Crown wanted results sooner.` : alive(w).length <= START.collapse.minAlive ? 'Too few settlers remain.' : 'Too many settlers were lost.'} You lasted ${day(w)} day${day(w) === 1 ? '' : 's'}.</p>
      ${!won ? `${accountVerdict(w)}${accountList(w, 'Where the Crown\u2019s patience went')}<p class="terms">${[...w.log].reverse().filter(l=>l.tone === 'bad').slice(0,3).map(l=>esc(l.text)).join('<br>')}</p>` : ''}<dl class="stats"><div><dt>Charters</dt><dd>${w.chartersDone.length} / 3</dd></div><div><dt>Peak population</dt><dd>${s.peakPop}</dd></div>
      <div><dt>Couples formed</dt><dd>${s.couples}</dd></div><div><dt>Breakups</dt><dd>${s.breakups}</dd></div>
      <div><dt>Left the colony</dt><dd>${s.departures}</dd></div><div><dt>Died</dt><dd>${s.deaths}</dd></div><div><dt>Meals eaten</dt><dd>${s.mealsEaten}</dd></div>
      <div><dt>Errands done</dt><dd>${s.errands}</dd></div><div><dt>Recoveries</dt><dd>${s.cured}</dd></div></dl>
      ${this.ledger()}
      <button type="button" class="opt restart" data-act="restart"><b>Start a new colony</b></button>
    </div>`;
  }

  private ledger() {
    const runs = this.profile.runs;
    if (!runs.length) return '';
    const wins = runs.filter(r => r.result === 'won');
    const best = wins.length ? Math.min(...wins.map(r => r.day)) : null;
    return `<p class="terms">Your runs: ${runs.length} run${runs.length > 1 ? 's' : ''}, ${wins.length} won${best != null ? `, fastest win on day ${best}` : ''}.</p>`;
  }
}

const PATIENCE_LABELS: Record<string, string> = { waiting: 'Days passing', death: 'Settlers who died', left: 'Settlers who left', abandon: 'Charters given up', third: 'Charter progress', charter: 'Charters finished', event: 'Visitors and their reports' };
/** the run so far: where the Crown's patience went and came from, and each charter's days (runAccount) */
function accountList(w: World, heading: string) {
  if (w.patience == null) return '';
  const a = runAccount(w);
  if (!a.flows.length && !a.charters.length) return '';
  const flows = [...a.flows].sort((x, y) => x.value - y.value).map(f => `<li><span>${PATIENCE_LABELS[f.cause]}</span><b>${f.value > 0 ? '+' : '−'}${Math.abs(f.value)}</b></li>`);
  const charters = a.charters.map(c => `<li><span>${esc(charterDef(c.id)?.name ?? c.id)}</span><b>${c.days < 1 ? '<1' : Math.round(c.days)} day${Math.round(c.days) === 1 ? '' : 's'}${c.outcome === 'done' ? '' : c.outcome === 'open' ? ', still open' : ', given up'}</b></li>`);
  return `<p class="hint account-head">${esc(heading)}</p><ul class="thoughts account">${flows.join('')}</ul>${charters.length ? `<p class="hint account-head">Charters</p><ul class="thoughts account">${charters.join('')}</ul>` : ''}`;
}
/** one line on a lost run: the charter the Crown waited longest on, and what losing people cost */
function accountVerdict(w: World) {
  if (w.patience == null) return '';
  const a = runAccount(w), gone = -Math.round((w.patienceLedger?.death ?? 0) + (w.patienceLedger?.left ?? 0));
  const name = (id: string) => esc(charterDef(id)?.name ?? id), days = (d: number) => `${Math.round(d)} day${Math.round(d) === 1 ? '' : 's'}`;
  const open = a.charters.find(c => c.outcome === 'open'), longest = a.longest;
  const parts = w.lostTo === 'patience' ? [
    open ? `${name(open.id)} was ${days(open.days)} in and not done.` : '',
    longest && longest !== open && (!open || longest.days > open.days) ? `${name(longest.id)} had taken ${days(longest.days)}.` : '',
  ] : [];
  if (gone >= 10) parts.push(`Losing settlers cost ${gone} patience.`);
  parts.splice(0, parts.length, ...parts.filter(Boolean));
  return parts.length ? `<p class="lede account-verdict">${parts.join(' ')}</p>` : '';
}

function storeLabel(b: Building) {
  if (!b.allow) return 'everything';
  if (b.allow.length === FOODS.length && FOODS.every(f => b.allow!.includes(f))) return 'food only';
  if (b.allow.length === GOODS.length && GOODS.every(f => b.allow!.includes(f))) return 'goods only';
  return `${b.allow.length} kinds`;
}

/** when the next blueprint draft comes, with earned drafts: at each third of the charter's progress */
function draftLine(steps: ReturnType<typeof draftSteps>) {
  if (!steps) return '';
  const third = (x: number) => (x < 0.5 ? '⅓' : '⅔');
  return `<p class="draft-next" title="A new blueprint at each third of a charter">${steps.nextAt != null ? `Next blueprint at ${third(steps.nextAt)}` : 'Next blueprint with the next charter'}</p>`;
}
/** the comforts that ease the frontier's wear: which this colonist has, and how much they take off */
function comfortLine(w: World, c: Colonist) {
  const ks = comfortsOf(w, c), n = ks.filter(k => k.met).length;
  const share = START.core.strain ? START.comforts.ease : START.core.wear.perComfort, wear = Math.round(frontierWear(w, c));
  return `<p class="comforts" title="Each comfort cuts the frontier's wear on them by ${Math.round(share * 100)}%">Comforts ${n}/${ks.length}${wear >= 1 ? ` · the frontier −${wear}` : ''}: ${ks.map(k => `<span class="${k.met ? 'ok' : 'miss'}">${k.met ? '✓' : '✗'} ${k.label}</span>`).join(' ')}</p>`;
}

let currentUI: UI | null = null;
const MOOD_GLYPH_ID = '__mood';
/** a concern as a short alert: an icon and two or three words */
const ALERT: Record<string, [string, string]> = {
  hungry: ['rawFood', 'Hungry'], raw: ['meal', 'Raw food'], taste: ['meal', 'Bland food'], table: ['dining', 'No table'], filthy: ['dining', 'Dirty hall'],
  bored: ['tavern', 'Bored'], ale: ['drink', 'No drinks'], winter: ['wood', 'Winter stores'], coldhomes: ['leanto', 'Cold homes'], beds: ['leanto', 'No bed'],
  vain: ['cottage', 'Wants a cottage'], ugly: ['flowerbed', 'Ugly'], sick: ['clinic', 'Sick'], cold: ['hearth', 'Hearth out'], hated: ['woodcutter', 'Hates job'],
  coworkers: ['woodcutter', 'Feud'], desk: ['desk', 'Desk empty'], storage: ['stockpile', 'Storage full'], spoiling: ['stockpile', 'Food spoiling'],
  planks: ['fine', 'No materials'], wood: ['wood', 'Low wood'], foodflow: ['rawFood', 'Food falling'], woodflow: ['wood', 'Wood falling'],
  stretched: ['stockpile', 'Laborers busy'], slack: ['stockpile', 'Laborers idle'], leaving: ['leanto', 'May leave'], moodcharter: [MOOD_GLYPH_ID, 'Mood too low'],
};
function alertLabel(c: { id: string; title: string }) {
  const a = ALERT[c.id];
  return a ? `${a[0] === MOOD_GLYPH_ID ? MOOD_GLYPH : icon(a[0])}${esc(a[1])}` : esc(c.title.replace(/^\d+\s+/, '').replace(/^./, ch => ch.toUpperCase()));
}
/** the numbers behind a concern, as icons: what's in store, who's working, how long it lasts */
function concernFacts(w: World, c: Ranked) {
  const fact = (ico: string, text: string, bad = false) => `<span class="ifact${bad ? ' bad' : ''}">${ico}${text}</span>`;
  const staff = (kind: string) => { const bs = built(w).filter(b => defsOf(kind).includes(b.def)); return `${bs.reduce((n, b) => n + workersAt(w, b.uid).length, 0)}/${bs.reduce((n, b) => n + BUILDING_BY_ID[b.def].slots, 0)}`; };
  const e = economy(w), pop = alive(w).length;
  const days = (d?: number | null) => d == null ? '' : fact(CLOCK_GLYPH, `${d < 1 ? '<1' : Math.floor(d)}d`, d < 3);
  switch (c.id) {
    case 'hungry': case 'spoiling': return fact(icon('rawFood'), String(Math.floor(c.id === 'spoiling' ? spoilingFood(w) : RESOURCES.filter(r => r.kind === 'raw').reduce((n, r) => n + w.res[r.id], 0))));
    case 'raw': return fact(icon('meal'), String(Math.floor(mealTotal(w)))) + fact(icon('kitchen'), staff('kitchen'));
    case 'table': return fact(icon('dining'), `${built(w).filter(b => b.def === 'dining').reduce((n, b) => n + (BUILDING_BY_ID[b.def].seats ?? 0), 0)}/${pop}`);
    case 'ale': return fact(icon('drink'), String(Math.floor(drinkTotal(w))));
    case 'beds': return fact(icon('leanto'), `${beds(w)}/${pop}`);
    case 'vain': return fact(icon('cottage'), String(built(w).filter(b => b.def === 'cottage').length));
    case 'sick': return fact(icon('clinic'), built(w).some(b => b.def === 'clinic') ? staff('clinic') : '0', !built(w).some(b => b.def === 'clinic'));
    case 'cold': case 'wood': case 'coldhomes': return fact(icon('wood'), String(Math.floor(w.res.wood)), true) + fact(icon('woodcutter'), staff('woodcutter'));
    case 'woodflow': return fact(icon('wood'), `${num(e.wood.net)}/d`, true) + days(e.wood.daysLeft);
    case 'foodflow': return fact(icon('rawFood'), `${num(e.food.net)}/d`, true) + days(e.food.daysLeft);
    case 'winter': return fact(icon('wood'), String(Math.floor(w.res.wood))) + days(c.due);
    case 'storage': return fact(icon('stockpile'), `${Math.floor(stored(w))}/${storageCap(w)}`, true);
    case 'planks': return fact(icon('fine'), String(Math.floor(stockOf(w, 'fine'))), true);
    case 'stretched': case 'slack': return fact(LABORER_GLYPH, `${Math.round(e.busyShare * 100)}%`);
    case 'moodcharter': return fact(MOOD_GLYPH, String(Math.round(avgMood(w))));
    case 'desk': return fact(icon('desk'), staff('desk'), true);
    default: return '';
  }
}

// ---------- Ledger ----------
const num = (n: number) => `${n > 0.05 ? '+' : n < -0.05 ? '−' : ''}${Math.abs(n) >= 10 ? Math.round(Math.abs(n)) : Math.abs(n).toFixed(1).replace(/\.0$/, '')}`;
function flowLink(label: string, key: InputKey) {
  const maker: Record<string,string> = { Chopped:'woodcutter', Hearth:'hearth', Sawmill:'sawmill', 'Brick kiln':'kiln', Carpenter:'carpenter', 'Pie oven':'pieoven', Bathhouse:'bathhouse', 'Drunk at the tavern':'tavern' };
  const produced = RESOURCES.find(r => label.toLowerCase() === `${r.name.toLowerCase()} made`);
  const resource: InputKey = label === 'Gathered' ? 'rawFood' : label === 'Meals cooked' || label === 'Raw food into cooking' ? 'meal' : label === 'Food into drinks' ? 'drink' : label === 'Treatments' ? 'remedy' : produced?.id ?? key;
  const act = maker[label] || label === 'Heating homes' ? 'workplaces' : label === 'Construction' ? 'construction' : label === 'Eaten' ? 'tab' : label === 'Spoiled' ? 'storage-help' : label === 'Events' ? 'tab' : 'source';
  const arg = maker[label] ?? (label === 'Heating homes' ? 'leanto,cottage' : label === 'Eaten' ? 'colonists' : label === 'Events' ? 'log' : resource);
  return `<button type="button" class="text-link" data-act="${act}" data-arg="${arg}">${esc(label)} →</button>`;
}
function accountCard(a: Account, ico: InputKey, selected: boolean) {
  const max = Math.max(1, ...a.lines.map(l => Math.abs(l.perDay)));
  const rows = a.lines.map(l => `<div class="lg-row ${l.perDay >= 0 ? 'lg-good' : 'lg-bad'}">${flowLink(l.label,ico)}<i><b style="width:${Math.abs(l.perDay) / max * 100}%"></b></i><em>${num(l.perDay)}</em></div>`).join('');
  const verdict = a.daysLeft != null ? `<b class="neg">${num(a.net)}/day</b> · ${Math.floor(a.stock)} · lasts ${a.daysLeft < 1 ? '<1' : Math.floor(a.daysLeft)}d` : `<b class="${a.net >= 0 ? 'pos' : ''}">${num(a.net)}/day</b> · ${Math.floor(a.stock)}`;
  return `<details class="acct" data-key="account-${ico}" ${selected ? 'open' : ''}><summary id="account-${ico}" class="acct-head"><h4>${icon(ico)}${a.name}</h4><span>${verdict}</span></summary><div class="actions"><button type="button" class="ghost" data-act="source" data-arg="${ico}">Sources →</button>${ico === 'meal' ? '<button type="button" class="ghost" data-act="food-rules">Food rules →</button>' : ''}</div>${rows || '<p class="muted">Nothing moved in the last day.</p>'}</details>`;
}
function ledger(w: World, selected: InputKey | 'gold' | null = null) {
  const e = economy(w);
  const selectedGood = selected && selected !== 'gold' ? RESOURCES.find(r => r.id === selected) : null;
  const categoryDetail = selected && selected !== 'gold' && !selectedGood ? `<div id="account-${selected}" class="acct"><h3>${icon(selected)} ${esc(inputName(selected))}</h3><div class="actions">${membersOf(selected).map(r=>`<button type="button" class="ghost" data-act="resource" data-arg="${r}">${goodHtml(r,Math.floor(w.res[r]))} →</button>`).join('')}</div></div>` : '';
  const resourceDetail = selectedGood ? `<div id="resource-${selectedGood.id}" class="acct"><h3>${icon(selectedGood.id)} ${selectedGood.name} · ${Math.floor(w.res[selectedGood.id])}</h3><div class="actions"><button type="button" class="ghost" data-act="source" data-arg="${selectedGood.id}">Sources →</button><button type="button" class="ghost" data-act="workplaces" data-arg="stockpile,storehouse">Storage →</button>${FOODS.includes(selectedGood.id) || CATEGORIES.drink.members.includes(selectedGood.id) ? '<button type="button" class="ghost" data-act="food-rules">Food rules →</button>' : ''}</div></div>` : '';
  const show = (a: Account) => a.lines.length > 0 || a.stock >= 1;
  const accounts: [Account, InputKey][] = [[e.food, 'meal'], [e.wood, 'wood'], ...([[e.planks, 'planks'], [e.drinks, 'drink'], [e.remedies, 'remedy']] as [Account, InputKey][]).filter(([a]) => show(a))];
  const goldIn = (k: string) => Math.round(w.flows[`gold:+${k}`] ?? 0), goldOut = Object.entries(w.flows).filter(([k]) => k.startsWith('gold:-')).reduce((n, [, v]) => n + v, 0);
  const goldLine = ['rent', 'stipend', ...(START.core.caravan ? ['sell'] : [])].map(k => `${k === 'sell' ? 'sales' : k === 'stipend' ? 'Crown' : k} ${goldIn(k)}`).join(' · ');
  return `<div id="account-gold" class="acct gold-acct"><div class="acct-head"><b>${icon('gold')}Gold</b><span>${Math.floor(w.gold)} · ${goldLine} · spent ${Math.round(goldOut)}</span></div></div>
    ${w.perks.length ? `<details data-key="cornerstones"><summary>Cornerstones · ${w.perks.length}</summary><ul class="stones">${w.perks.map(p => `<li>${icon(CORNERSTONE_ICON[p] ?? 'cornerstone')}<span><b>${esc(PERK_BY_ID[p].name)}</b><small>${esc(PERK_BY_ID[p].desc)}${PERK_BY_ID[p].cost ? ` ${esc(PERK_BY_ID[p].cost!)}` : ''}</small></span></li>`).join('')}</ul></details>` : ''}
    ${categoryDetail}${resourceDetail}${accounts.map(([a, k]) => accountCard(a, k, selected === k || !!selected && (membersOf(k).includes(selected as ResourceId) || k === 'meal' && FOODS.includes(selected as ResourceId)))).join('')}
`;
}
/** how the laborers spend their day: hauling, building, cleaning, eating, idle */
function laborBlock(w: World) {
  const e = economy(w);
  const lt = e.laborTime;
  const pct = (k: string) => Math.round((lt[k] ?? 0) * 100);
  // share of their non-meal hours spent hauling, building or cleaning
  const busy = Math.round((pct('hauling') + pct('building') + pct('cleaning')) / Math.max(1, 100 - pct('eating') - pct('sick')) * 100);
  const laborNote = !e.laborers.length ? 'No laborers: nobody hauls or builds.'
    : busy >= 75 ? 'Busy most of the day.'
    : pct('idle') >= 20 ? 'Time to spare.'
    : 'A little slack.';
  const segs = ['hauling', 'building', 'cleaning', 'eating', 'idle'].map(k => `<b class="lt-${k}" style="width:${pct(k)}%"></b>`).join('');
  return `<h3 id="laborers">Laborers <span class="muted">· ${e.laborers.length}</span></h3>
    <div class="lt-bar">${segs}</div>
    <p class="lt-key">${['hauling', 'building', 'cleaning', 'eating', 'idle'].map(k => `<span class="lt-${k}"><i></i>${k} ${pct(k)}%</span>`).join('')}</p>
    <p class="prefs">${laborNote}</p>`;
}

/** which foods and drinks settlers may use; the rest are kept back for charters and feasts */
function foodRules(w: World) {
  return `<details data-key="food-rules"><summary id="food-rules">Food rules · ${w.forbidden.length} kept back</summary><p class="muted hint">Kept-back food and drink stay in storage for charters and feasts.</p>
      <div class="foodrules">${([...FOODS, ...CATEGORIES.drink.members] as ResourceId[]).map(f => {
        const on = !w.forbidden.includes(f), drink = CATEGORIES.drink.members.includes(f);
        return `<button type="button" class="rule${on ? ' on' : ''}" data-act="food" data-arg="${f}" aria-label="${on ? 'Keep back' : drink ? 'Allow drinking' : 'Allow eating'} ${RESOURCES.find(r=>r.id === f)!.name}" aria-pressed="${on}">${icon(f)}${RESOURCES.find(r => r.id === f)!.name}<small>${on ? (drink ? '✓ Drink' : '✓ Eat') : '◇ Kept back'} · ${Math.floor(w.res[f])}</small></button>`;
      }).join('')}</div></details>`;
}

// ---------- the work grid ----------
const HAND_GLYPH = '<span class="hand" aria-label="set by you">✋</span>';
/** the foreman, at the top of the work grid: what it does, who it's leaving alone, and the switch */
function foremanLine(w: World) {
  if (!w.foreman) return `<p class="prefs">The foreman is off: everyone works as you set them. <button type="button" class="text-link" data-act="foreman" data-arg="on">Turn the foreman on</button></p>`;
  const mine = alive(w).filter(c => c.handSet), shops = w.buildings.filter(b => b.handPrio || b.handRecipes);
  const yours = mine.length || shops.length ? ` ${HAND_GLYPH} Set by you: ${[...mine.map(c => esc(first(c))), ...shops.map(b => esc(BUILDING_BY_ID[b.def].name.toLowerCase()))].join(', ')} · <button type="button" class="text-link" data-act="hand-back" data-arg="all">Hand all back</button>` : '';
  return `<p class="prefs"><b>Foreman</b> · puts people where the charter needs them and sets what workshops make. Anyone you set by hand keeps their work.</p>
    <p class="prefs">${yours}${yours ? ' · ' : ''}<button type="button" class="text-link" data-act="foreman" data-arg="off">Turn the foreman off</button></p>`;
}
const PRIO_CLASS = ['off', 'p1', 'p2', 'p3', 'p4'];
/** one cell of someone's work grid: their priority, their skill, and whether they love or hate it */
function prioCell(w: World, c: Colonist, k: WorkKind) {
  const p = prioOf(w, c, k), job = k === 'building' ? null : k as JobKind;
  const fit = job === c.likes ? '♥' : job === c.dislikes ? '×' : '';
  const skill = job ? Math.floor(c.skills[job]) : '';
  return `<button type="button" class="wcell ${PRIO_CLASS[p]}${fit === '♥' ? ' loves' : fit ? ' hates' : ''}" data-act="prio" data-arg="${c.id}:${k}" aria-label="${esc(first(c))}, ${WORK_LABEL[k]}: ${p ? `priority ${p}` : 'never'}${job ? `, skill ${skill}` : ''}${fit === '♥' ? ', loves it' : fit ? ', hates it' : ''}"><b>${p || ''}</b>${fit ? `<i>${fit}</i>` : ''}<small>${skill}</small></button>`;
}
/** someone's whole work row, with icons and labels: the colonist card and the arrival card */
function prioRow(w: World, c: Colonist) {
  return `<div class="prow">${WORK_KINDS.map(k => `<div class="pcol"><span class="pk">${icon(WORK_ICON[k])}<small>${WORK_LABEL[k]}</small></span>${prioCell(w, c, k)}</div>`).join('')}</div>`;
}
/** what they're doing right now, in a few words */
function nowDoing(w: World, c: Colonist) {
  const b = buildingByUid(w, c.job);
  if (b) return `${BUILDING_BY_ID[b.def].name.toLowerCase()}${c.trade ? ` (${WORK_LABEL[c.trade].toLowerCase()})` : ''}`;
  if (c.task?.kind === 'build' || c.task?.kind === 'deliver') return 'building';
  return c.task ? 'hauling' : 'nothing to do';
}
/** a newcomer: look them over and set their work before they start */
function arrivalCard(w: World, c: Colonist) {
  const traits = c.traits.map(t => TRAIT_BY_ID[t]).filter(Boolean).map(t => `<span class="trait"><b>${esc(t.name)}</b> ${esc(t.desc)}</span>`).join('');
  const wants = (c.wants ?? []).map(id => WANT_BY_ID[id]).filter(Boolean).map(x => `<span class="trait"><b>${esc(x.name)}</b> ${esc(x.desc)}</span>`).join('');
  return `<div class="card-wrap arrival"><p class="eyebrow">A new settler</p>
    <div class="who-big">${avatar(c, 'avatar-large')}<div><h2>${esc(c.name)}</h2><p>♥ ${esc(JOB_NAMES[c.likes])} · × ${esc(JOB_NAMES[c.dislikes])}</p></div></div>
    <div class="traits">${traits}${wants}</div>
    <h3>Their work</h3>${prioRow(w, c)}
    <p class="muted hint">${w.foreman ? 'The foreman will give them work. Tap to set it yourself' : 'Tap to change'}: 1 first, 4 last, blank never. The number under each cell is their skill.</p>
    <button type="button" class="act" data-act="settle" data-arg="${c.id}">Settle in</button></div>`;
}

/** the top of a colonist card when their mood is in trouble, or they're inspired */
function breakingBanner(w: World, c: Colonist) {
  const insp = inspired(w, c);
  if (insp) return `<p class="banner good">★ Inspired for ${Math.ceil((c.inspiredUntil! - w.hour))}h: ${insp === 'speed' ? 'working 50% faster' : 'every batch they finish makes one extra'}.</p>`;
  if (c.sulking) return `<p class="banner bad">${esc(BREAK_LABEL[c.breakKind ?? 'sulk'] ?? 'Sulking')} until about ${String(Math.floor((c.breakUntil ?? w.hour) % 24)).padStart(2, '0')}:00.</p>`;
  if (c.mood >= GRUMBLE) return '';
  const next = c.mood < BREAKING ? `Near breaking · below ${breakPoint(c)} they'll ${BREAK_VERB[breakKindFor(w, c)]}` : 'Grumbling · works slower, sours others';
  return `<p class="banner ${c.mood < BREAKING ? 'bad' : 'warn'}">${esc(next)}</p>`;
}
const BREAK_VERB: Record<string, string> = { sulk: 'sulk and refuse to work', binge: 'binge on the best meals in store', bender: 'drink the colony dry and be laid up', wander: 'storm off into the woods', brawl: 'pick a fight with whoever they like least', smash: 'smash up their workshop' };

// ---------- seasons: what each one does, shown rather than prescribed ----------
/** a small snowflake with a building's winter rate, when winter slows or stops it */
function snowChip(defId: string) {
  const y = yieldIn(defId, 'winter');
  return y === 1 ? '' : `<span class="snow" title="In winter: ${y === 0 ? 'stops' : `${Math.round(y * 100)}%`}">❄ ${y === 0 ? 'stops' : `${Math.round(y * 100)}%`}</span>`;
}
/** what a season does, for the buildings this colony has or could build: a list like a storm's effects */
function seasonEffects(w: World, season: Season, heading: string) {
  const relevant = new Set([...w.buildings.map(b => b.def), ...w.owned]);
  const rows = Object.keys(START.seasons.yield).filter(id => relevant.has(id) && BUILDING_BY_ID[id]).map(id => ({ id, y: yieldIn(id, season) })).filter(r => r.y !== 1)
    .sort((a, b) => a.y - b.y)
    .map(r => `<li><span>${icon(r.id)} ${esc(BUILDING_BY_ID[r.id].name)}</span><b class="${r.y < 1 ? 'neg' : 'pos'}">${r.y === 0 ? 'stops' : `${Math.round(r.y * 100)}%`}</b></li>`);
  if (season === 'winter') {
    rows.push(`<li><span>${icon('wood')} Homes and the hearth burn wood</span><b class="neg">~${Math.round(winterFuelPerDay(w, seasonOf(w).season !== 'winter'))}/day</b></li>`);
    rows.push(`<li><span>Cold homes: chills, lower mood</span><b class="neg">❄</b></li>`);
    if (START.core.caravan) rows.push(`<li><span>${icon('caravan')} The caravan stays away</span><b class="neg">✗</b></li>`);
  }
  const build = START.seasons.build[season]; if (build && build !== 1) rows.push(`<li><span>Building</span><b class="neg">${Math.round(build * 100)}%</b></li>`);
  return rows.length ? `<h3>${esc(heading)}: ${SEASON_NAMES[season].toLowerCase()}</h3><ul class="thoughts season-fx">${rows.join('')}</ul>` : `<h3>${esc(heading)}: ${SEASON_NAMES[season].toLowerCase()}</h3><p class="muted">Nothing out of the ordinary.</p>`;
}

/** pause or resume a workplace; one that the season has stopped says so instead */
function pauseRow(w: World, b: Building) {
  const def = BUILDING_BY_ID[b.def];
  if (!def.slots || !def.job) return '';
  const dormant = seasonYield(w, def.id) <= 0;
  return `<div class="pause-row">${dormant ? `<span class="snow">❄ Closed this season</span>` : b.paused ? '<span class="paused">Paused</span>' : ''}
    <button type="button" class="ghost" data-act="pause" data-arg="${b.uid}:${b.paused ? 0 : 1}">${b.paused ? 'Resume' : 'Pause'}</button></div>`;
}
