// How a run starts. One start for now; it's kept as data so a different start (more settlers, more wood, other
// buildings), like a RimWorld scenario, is a matter of editing these numbers.
import { ResourceId } from './content';

export interface Start {
  /**
   * The core game (docs/core-game.md): one settlement on one map, with the systems that didn't earn their place
   * switched off. Each switch can be turned back on to compare.
   */
  core: {
    /** the one map every run is played on (a map seed); null: each run's seed makes its own map */
    mapSeed: number | null;
    /** frontier strain, and the comforts that ease it */
    strain: boolean;
    /** the research desk and its projects; off: their buildings are known from the start */
    research: boolean;
    /** newcomers come on a card to choose from; off: they arrive on their own */
    recruitCard: boolean;
    /** the trading caravan and its card; off, gold comes from rent and stipends and goes on rerolls and events */
    caravan: boolean;
    /**
     * the frontier's wear, in place of strain: a mood cost on everyone that grows with the town's standing (camp,
     * settlement, village), eased by each comfort a settler has (a cosy home, fun, a drink this week, a good meal today,
     * warmth). Seen on each settler; nothing builds up behind the scenes.
     */
    wear: { on: boolean; byStanding: number[]; perComfort: number };
    /**
     * how near the comforts are: buildings known from the start (no blueprint needed), the cottage's cost (null: as in
     * content.ts), a settler's evening drink anywhere instead of only at a tavern, and how many days a good meal counts
     */
    comforts: { known: string[]; cottage: Partial<Record<string, number>> | null; drinkAnywhere: boolean; mealDays: number };
    /** content left out of every run */
    off: { charters: string[]; buildings: string[]; events: string[]; perks: string[] };
  };
  /** Automatic clinic admissions by mortality risk and severity; legacy comparison can disable it. */
  clinicTriage?: boolean;
  colonists: number;
  res: Partial<Record<ResourceId, number>>;
  /** buildings placed and built around the hearth at the start, in order */
  place: string[];
  /** blueprints buildable from day 1; research unlocks the rest of the base set */
  unlocked: string[];
  /** the first research offer, fixed so it teaches "which need do I solve first?"; it comes once the first research desk is built */
  firstResearch: string[];
  /** the first charter is offered on the morning of this day; blueprint drafts start once it's picked */
  firstCharterDay: number;
  /** the first recruit offer comes on this morning, a day after the first charter */
  firstRecruitDay: number;
  /**
   * population intent, like RimWorld's storyteller: the colony each stage is sized for (charter tier 1, 2, 3; the
   * charters ask for 6, 10 and 12 colonists). Recruit offers come at the season's pace below it and stop at it until
   * the next stage. Events, gold and boons can still bring someone past it.
   */
  popTargets: number[];
  /** personal wants: how many each settler has, the mood a met one gives, and what an unmet one costs by standing (camp, settlement, village) */
  wants: { per: number; met: number; unmet: number[]; on: boolean };
  /** days between blueprint drafts, once they start */
  draftEvery: number;
  /**
   * when blueprint drafts come (claude/mumblewood-draft-cadence.md): 'days' every draftEvery days; 'charter' at each
   * charter pick and at each third of its progress; 'settlers' at each charter pick and each settler who joins;
   * 'standing' at each charter pick and every standingEach renown enjoyed (the Against the Storm way). Outside 'days', a
   * draft also comes after fallback days without one, so a colony never waits forever.
   */
  drafts: {
    mode: 'days' | 'charter' | 'settlers' | 'standing'; fallback: number; standingEach: number;
    /** in 'charter' mode, how progress is judged: the weakest part ('min'), the parts' average ('mean'), or a draft
     * for each part met ('parts') */
    progress: 'min' | 'mean' | 'parts';
    /** drafts at each charter pick */
    onPick: number;
    /** a charter whose route waits on a blueprint nobody owns brings a draft after this many days without one (0: never) */
    blocked: number;
  };
  /** cornerstones never offered (Open road brings settlers: settlers come with the charters, not as a boon) */
  cornerstoneOff: string[];
  /** when cornerstones are offered: each season's start and each charter ('both'), or only one of them */
  cornerstoneWhen: 'both' | 'charter' | 'season';
  /** when settlers ask to join, below the stage's colony size: on the season's cadence ('season'), every day once a
   * charter opens room ('charter'), or on the season's cadence only while the colony's mood is 50 or more ('mood') */
  recruitMode: 'season' | 'charter' | 'mood';
  /**
   * the Crown's patience: a loss clock. It drains each day (drain × (1 + days / ramp), or flat with ramp 0), times
   * byTier for the charter rank the colony is on (the finale is a bigger job, and the Crown knows it).
   * Each third of a charter's work refills some (third), finishing it more (charter: 100 fills it, so every charter gets
   * a fresh window); a death, someone leaving or
   * abandoning a charter costs some. At 0 the Crown recalls the expedition. A colony making progress keeps going; a
   * stalled one ends instead of sitting still (docs/pacing-difficulty-plan.md §5.2).
   */
  patience: { on: boolean; start: number; drain: number; ramp: number; byTier: number[]; third: number; charter: number; death: number; left: number; abandon: number };
  /** an errand (an event's job) goes to the best person for it at once, with a note in the log ('auto'), or asks the
   *  player who to send with a card ('ask'); either way its chip stays up so it can be handed to someone else */
  errands: 'auto' | 'ask';
  /** the colony collapses at this many lost, or with this many or fewer left */
  collapse: { lost: number; minAlive: number };
  /**
   * strain builds up each hour by rate × √population, faster as the run goes on (1 + day / rampDays). The square root
   * means a bigger colony strains a little faster, not twice as fast: growing is a trade-off, not a trap.
   */
  /** strain's daily rise: rate × √colonists, growing by rampDays. Was 0.15 scaled by comfort (about 0.6× in play); comfort is gone. 0.07 with a spring start and breaks (see the pressure plan) */
  strain: { rate: number; rampDays: number };
  /** strain added by each break, and by each settler who leaves (strain is a point of mood off everyone) */
  /** leaveBelow, leaveHours: a settler whose mood stays under leaveBelow this many hours in a row packs up and goes */
  breaks: { strain: number; leftStrain: number; leaveBelow: number; leaveHours: number };
  /** each comfort a colonist has (claude/mumblewood-mood-boost.md) eases the strain they feel by this share */
  comforts: { ease: number };
  /** strain relief from finishing a charter, a share of the current strain so a deeper hole means a bigger climb back */
  relief: { charter: number };
  /** wood the hearth burns per night hour: a small fire for a small colony that grows with it, up to 1 */
  hearth: { base: number; perPerson: number };
  /** wood workshops (and the research desk) leave in storage for the hearth */
  woodReserve: number;
  /** the body: hours of waking work from a full belly to empty, how hungry before someone goes for food, walking speed
   *  in tiles an hour, and the share of food left out (not in a storehouse) that spoils each day */
  body: { hungerHours: number; eatBelow: number; walk: number; spoilPerDay: number };
  /**
   * workshop workers fetching their own ingredients, on top of laborers:
   * - topUpAt: fetch once the workshop holds fewer than this many outputs' worth and nobody has claimed the refill
   *   (refills open at INPUT_REFILL_AT, so 2 means "as soon as one is due"); 0 waits until it's dry, the old way
   * - overtake: when dry and the laborer bringing it hasn't picked it up yet, take the trip over if theirs is more than
   *   this many times longer than the worker's own; 0 always waits for them
   * - roundTrip: carry finished goods to storage on the way, and bring ingredients back from there
   */
  selfSupply: { topUpAt: number; overtake: number; roundTrip: boolean };
  /**
   * skills (1 to 10) and practice: work speed is base + skill × perPoint (5 is 1×). Each hour of practice adds
   * rate × (10 − skill) / 5, so a beginner learns fast and a master slowly; a liked trade is learned `liked` times as fast
   */
  skills: { base: number; perPoint: number; rate: number; liked: number };
  /** outbreaks wait until this day and this many colonists */
  outbreakFrom: { day: number; pop: number };
  /** the calendar and what each season does; see seasons.ts */
  seasons: SeasonRules;
  /** gold and the caravan; see the trade section of world.ts */
  trade: TradeRules;
  /**
   * the storyteller: threat builds up each day (base, plus more as the run goes on and the colony grows), at half rate
   * while the colony is struggling; moderate and major events spend it, and a major one buys a quiet spell. No major
   * event before majorFrom (a grace period to settle in), and no event again within repeatDays of the last time.
   * minorChoices: the share of minor events that may be a choice card (the flavour ones, whose answer rarely matters);
   * the rest of the time a minor slot goes to a job, or passes quietly
   */
  story: { base: number; perDay: number; perPop: number; majorGap: number; majorChance: number; moderateChance: number; majorFrom: number; repeatDays: number; minorChoices: number };
  intro: string[];
}

export interface TradeRules {
  /** gold at the start */
  gold: number;
  /** what a trader pays, as a share of what goods cost: for the goods they want; for anything at the autumn fair; the pedlar for anything */
  sell: number; fair: number; pedlar: number;
  /** the most of one good the caravan will buy in a visit */
  sellCap: number;
  /** rent each housed settler pays on the first day of a season, by home */
  rent: Record<string, number>;
  /** the Crown's stipend for finishing charter 1 and charter 2 */
  stipend: number[];
  /** the caravan's visits: days of the season it comes, the hour it arrives and how many hours it stays */
  visits: number[]; arrive: number; stays: number;
  /** each visit: how many of the trader's goods they carry (from, to), how many of each (from, to), and the chance of a blueprint and its price */
  kinds: [number, number]; each: [number, number]; blueprintChance: number; blueprint: number;
  /** the chance a recruit offer includes a skilled settler, and the gold they ask (from, to) */
  skilledChance: number; skilledFee: [number, number];
}

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
export const SEASONS: Season[] = ['spring', 'summer', 'autumn', 'winter'];
type BySeason<T> = Partial<Record<Season, T>>;
export interface SeasonRules {
  /** days in each season; four seasons make a year */
  days: number;
  /** the run starts on this day of this season */
  start: { season: Season; day: number };
  /** the hour work starts and ends (dusk); evenings run from dusk to 22:00 */
  work: Record<Season, [number, number]>;
  /** how fast buildings go up (1 = normal) */
  build: BySeason<number>;
  /** walking speed off laid paths (mud in spring, snow in winter) */
  offPath: BySeason<number>;
  /** how fast food left out spoils */
  spoil: BySeason<number>;
  /** output by building and season (missing = 1): lean pickings in winter, a harvest in autumn; later winters are
   *  leaner still (winter yields × harshYield) */
  yield: Record<string, BySeason<number>>;
  harshYield: number;
  /** indoor work by season: workshops that turn ingredients into goods, and study at the desk (long evenings by the fire) */
  indoor: BySeason<number>;
  /** the hearth burns this many times as much */
  hearth: BySeason<number>;
  /** wood each home burns a day in winter, by building; the second winter and later burn harsh × as much */
  homeFuel: Record<string, number>;
  harsh: number;
  /** days between recruit offers (0 = none that season) */
  recruitEvery: Record<Season, number>;
  /** Optional experiment: preserve early arrivals, then space offers by population. */
  recruitTaper?: { from: number; later: number; multiplier: number; laterMultiplier: number };
  /** chance a night spent cold gives someone a winter chill (warm settlers get a small share of it) */
  chill: { cold: number; warm: number };
  /** what a sensible colony puts by for winter (the bot's and the foreman's target): it starts `from` days before
   *  winter and is complete `full` days before. `share` of a winter's eating (foraging and fishing carry on, thinner);
   *  for wood, `fuel` of what the homes will burn (woodcutters keep chopping, and the hearth burns all year anyway) */
  prep: { from: number; full: number; share: number; fuel: number };
  /** from this year of the run on, every comfort need asks a little more (0 = never) */
  stricterFromYear: number;
  /** Legacy spring food requirement, retained for controlled comparisons; normally disabled. */
  springFresh: boolean;
  /** Experimental relative comfort weight for the existing summer drink need; default 1. */
  summerDrinkWeight?: number;
}

export const START: Start = {
  core: {
    mapSeed: 325679,
    strain: false,
    research: false,
    recruitCard: false,
    // the caravan was a quarter of all cards and worth nothing measurable (docs/core-game.md §8.2, §8.4)
    caravan: false,
    wear: { on: true, byStanding: [6, 14, 22], perComfort: 0.2 },
    comforts: { known: ['cottage', 'orchard', 'ciderpress'], cottage: { wood: 14 }, drinkAnywhere: true, mealDays: 3 },
    off: {
      // one finale (the Hall: won more often and sooner); of the second charters, A varied table finished 53% on this map,
      // A good table overlaps Daily bread and Something hot, and Raise the roof was the slowest (core run, 360 maps)
      charters: ['longtable', 'menu', 'goodtable', 'roof', 'taproom', 'tasting'],
      // blueprints the bot was offered and almost never took (the clothing chain never; the rest under 10 runs in 120),
      // and two decorations never built
      buildings: ['trapper', 'tanner', 'tailor', 'flaxfield', 'weaver', 'supperhouse', 'cellar', 'stage', 'bathhouse', 'bench', 'statue'],
      // events kept: the ones with a real cost either way (fever, taxman, tollGang, inspector, blight, deserter) and the wedding
      // and the wedding, the inspector and the blight: either answer came out the same (decision audit, §8.3)
      events: ['bard', 'frogs', 'outhouse', 'letters', 'homesick', 'moon', 'peddler', 'purse', 'busker', 'author', 'wedding', 'inspector', 'blight'],
      // and, with no caravan, the cornerstones that only change the caravan
      perks: ['ironWill', 'hearthSongs', 'postRider', 'crownsFavour', 'pilgrimsRoad', 'merchantsFavour'] },
  },
  clinicTriage: true,
  colonists: 3,
  res: { wood: 40, berries: 30, stew: 6 },
  place: ['stockpile', 'leanto', 'leanto', 'woodcutter', 'forager'],
  unlocked: ['stockpile', 'leanto', 'woodcutter', 'forager', 'desk'],
  firstResearch: ['cookery', 'messhall', 'physick'],
  firstCharterDay: 2,
  firstRecruitDay: 2,
  popTargets: [4, 5, 6],
  wants: { per: 2, met: 6, unmet: [1, 3, 6], on: true },
  draftEvery: 4,
  // earned drafts (Cody, 2026-11-25): one when a charter is picked and one at each third of its progress, nothing on a timer
  drafts: { mode: 'charter', fallback: 999, standingEach: 24, progress: 'mean', onPick: 1, blocked: 4 },
  cornerstoneOff: ['openRoad'],
  cornerstoneWhen: 'both',
  recruitMode: 'season',
  // tuned with tools/personas.ts (docs/pacing-difficulty-plan.md §8): a stalled charter ends the run in about 16 days
  patience: { on: true, start: 100, drain: 6, ramp: 0, byTier: [1.2, 1, 0.8], third: 20, charter: 100, death: 10, left: 6, abandon: 15 },
  errands: 'auto',
  collapse: { lost: 6, minAlive: 0 },
  strain: { rate: 0.07, rampDays: 40 },
  breaks: { strain: 0.5, leftStrain: 2, leaveBelow: 20, leaveHours: 24 },
  comforts: { ease: 0.1 },
  relief: { charter: 0.3 },
  hearth: { base: 0.125, perPerson: 0.03 },
  woodReserve: 10,
  body: { hungerHours: 34, eatBelow: 45, walk: 7, spoilPerDay: 0.035 },
  selfSupply: { topUpAt: 2, overtake: 1.5, roundTrip: true },
  skills: { base: 0.5, perPoint: 0.1, rate: 0.04, liked: 1.5 },
  outbreakFrom: { day: 6, pop: 5 },
  seasons: {
    days: 10,
    start: { season: 'spring', day: 1 },
    work: { spring: [6, 18], summer: [5, 18], autumn: [6, 18], winter: [6, 18] },
    build: { spring: 0.85 },
    offPath: { spring: 0.85 },
    spoil: { summer: 1.25, autumn: 1.5, winter: 0.4 },
    yield: {
      flaxfield: { winter: 0, autumn: 1.5 },
      trapper: { winter: 0.75 },
      forager: { spring: 0.8, summer: 1.25, winter: 0.25 },
      herbgarden: { spring: 0.8, winter: 0.25 },
      orchard: { spring: 0.4, autumn: 1.5, winter: 0 },
      field: { spring: 0.4, autumn: 1.5, winter: 0 },
      apiary: { spring: 0.8, summer: 1.25, winter: 0 },
      cellar: { autumn: 1.5 },
      dock: { spring: 1.25, winter: 0.5 },
    },
    harshYield: 0.9,
    indoor: {},
    hearth: {},
    homeFuel: { leanto: 0.7, cottage: 0.4 },
    harsh: 1.25,
    recruitEvery: { spring: 2, summer: 2, autumn: 2, winter: 2 },
    chill: { cold: 0.04, warm: 0.005 },
    prep: { from: 10, full: 3, share: 0.3, fuel: 0.6 },
    stricterFromYear: 0,
    springFresh: false,
  },
  story: { base: 3, perDay: 0.15, perPop: 0.4, majorGap: 6, majorChance: 0.6, moderateChance: 0.55, majorFrom: 8, repeatDays: 10, minorChoices: 0.35 },
  trade: {
    gold: 10, sell: 0.7, fair: 0.6, pedlar: 0.4, sellCap: 20,
    rent: { leanto: 1, cottage: 3 },
    stipend: [30, 50],
    visits: [2, 7], arrive: 8, stays: 12,
    kinds: [3, 4], each: [4, 10], blueprintChance: 0.5, blueprint: 45,
    skilledChance: 0.5, skilledFee: [25, 40],
  },
  intro: ['Three settlers arrive at the edge of the Mumblewood with a cart, a kettle, a stack of borrowed books and great optimism.', 'Someone has brought plans for a kitchen and a mess hall, rolled up in the kettle.', 'It\u2019s spring. The Crown wants results before winter, which comes in a month, when the fields and orchards sleep.'],
};
