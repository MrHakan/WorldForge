import type { Language } from '../lang/language.ts';

export type RefKind = 'realm' | 'province' | 'person' | 'house' | 'culture' | 'faith' | 'war' | 'work' | 'plague' | 'event' | 'feature' | 'craft' | 'site';
export interface Ref {
  kind: RefKind;
  id: number;
}

export type Trait = 'martial' | 'mercantile' | 'seafaring' | 'devout' | 'scholarly' | 'pastoral' | 'stoic' | 'proud';

export interface Culture {
  id: number;
  key: number;
  name: string;
  adjective: string;
  language: Language;
  parent: number;
  born: number;
  hearth: number;
  traits: Trait[];
  /** Who inherits: the eldest child, or sons before daughters. */
  law: 'eldest' | 'sons';
  color: number;
  /** Folk religion followed before any organised faith arrives. */
  folk: number;
}

export type FaithKind = 'folk' | 'sun' | 'one god' | 'two powers' | 'ancestors' | 'path' | 'mysteries' | 'covenant';

export interface Faith {
  id: number;
  key: number;
  name: string;
  /** What followers are called. */
  followers: string;
  kind: FaithKind;
  deity: string;
  tenet: string;
  born: number;
  founder: number;
  holy: number;
  parent: number;
  zeal: number;
  color: number;
}

export interface House {
  id: number;
  key: number;
  name: string;
  culture: number;
  founded: number;
  founder: number;
  seat: number;
}

export type RoleKind = 'ruler' | 'consort' | 'commander' | 'prophet' | 'scholar' | 'claimant' | 'inventor' | 'explorer';

export interface Person {
  id: number;
  key: number;
  name: string;
  female: boolean;
  born: number;
  died: number;
  /** How they died, as a verb phrase. */
  death?: string;
  culture: number;
  faith: number;
  house: number;
  father: number;
  mother: number;
  spouses: number[];
  children: number[];
  war: number;
  rule: number;
  charm: number;
  /** Once-in-an-age talent for conquest. */
  conqueror: boolean;
  temper: string;
  epithet?: string;
  roles: { kind: RoleKind; realm: number; from: number; to: number; numeral?: number }[];
}

export type Government = 'chiefdom' | 'kingdom' | 'empire' | 'republic' | 'theocracy' | 'khanate';

export interface Reign {
  person: number;
  from: number;
  to: number;
  numeral: number;
  how: 'founding' | 'inheritance' | 'election' | 'usurpation' | 'new house' | 'union' | 'restoration';
  gained: number;
  lost: number;
  won: number;
  built: number;
}

export interface Realm {
  id: number;
  key: number;
  /** Bare land name, e.g. "Vethar". */
  name: string;
  adjective: string;
  government: Government;
  governments: { from: number; is: Government }[];
  founded: number;
  ended: number;
  heir: number;
  culture: number;
  faith: number;
  faiths: { from: number; is: number }[];
  capital: number;
  capitals: { from: number; is: number }[];
  color: number;
  parent: number;
  /** Set while this realm is one side of a civil war over another's throne. */
  claimantOf: number;
  ruler: number;
  reigns: Reign[];
  provinces: Set<number>;
  stability: number;
  /** Shared purpose, 1 at a founding and worn away by the generations that inherit it. */
  vigour: number;
  exhaustion: number;
  /** Share of fighting men still available, 0..1. */
  levy: number;
  wealth: number;
  prestige: number;
  /** Known crafts, one bit each. */
  crafts: number;
  strength: number;
  /** First sample index, then one entry per sample while the realm lasts. */
  since: number;
  popSamples: number[];
  sizeSamples: number[];
  stabilitySamples: number[];
  strengthSamples: number[];
  /** Most recent event of each sort that could explain what happens next. */
  last: Partial<Record<'crisis' | 'defeat' | 'victory' | 'famine' | 'plague' | 'succession' | 'conversion' | 'founding' | 'marriage' | 'empire', number>>;
}

export type WarKind = 'border' | 'reconquest' | 'claim' | 'holy' | 'independence' | 'civil' | 'rivalry' | 'coalition' | 'conquest';

export interface Battle {
  year: number;
  province: number;
  attacker: number;
  defender: number;
  attackerCommander: number;
  defenderCommander: number;
  attackerWon: boolean;
  siege: boolean;
  dead: number;
  event: number;
}

export interface War {
  id: number;
  key: number;
  kind: WarKind;
  name: string;
  attackers: number[];
  defenders: number[];
  goal: number;
  faith: number;
  start: number;
  end: number;
  outcome: 'attackers' | 'defenders' | 'stalemate' | null;
  /** Positive when the attackers are ahead. */
  score: number;
  dead: number;
  battles: Battle[];
  cause: number;
  peace: number;
  ceded: number[];
}

export type WorkKind = 'wonder' | 'book' | 'treasure';

export interface Work {
  id: number;
  key: number;
  kind: WorkKind;
  form: string;
  name: string;
  made: number;
  lost: number;
  maker: number;
  realm: number;
  /** Where it stands or is kept. */
  province: number;
  /** For books: the event it tells of. */
  about: number;
  /** For treasures: who has held it. */
  holders: { from: number; realm: number; event: number }[];
}

export interface Plague {
  id: number;
  name: string;
  start: number;
  end: number;
  origin: number;
  dead: number;
  event: number;
  /** Year each province was struck. */
  struck: Map<number, number>;
}

export type EventKind =
  | 'realm founded' | 'realm expands' | 'realm falls' | 'realm renamed' | 'empire proclaimed' | 'capital moved'
  | 'ruler dies' | 'ruler crowned' | 'new house' | 'royal union' | 'regency' | 'marriage'
  | 'succession crisis' | 'civil war ends' | 'partition' | 'survival' | 'coup'
  | 'revolt' | 'restoration' | 'collapse' | 'submission'
  | 'alliance' | 'war begins' | 'joins war' | 'battle' | 'siege' | 'sack' | 'peace' | 'annexation'
  | 'faith founded' | 'schism' | 'conversion' | 'persecution'
  | 'people born' | 'place renamed'
  | 'invention' | 'wonder built' | 'wonder lost' | 'book written' | 'treasure made' | 'treasure taken' | 'treasure lost' | 'treasure found'
  | 'plague' | 'plague ends' | 'famine' | 'earthquake' | 'eruption' | 'flood' | 'city rises'
  | 'castle built' | 'monastery founded' | 'school founded' | 'bridge built' | 'charter' | 'law code' | 'voyage' | 'tournament' | 'pilgrimage' | 'embassy'
  | 'attempt' | 'scandal' | 'jubilee' | 'comet' | 'feud' | 'trial' | 'bandits' | 'frost fair'
  | 'intervention';

/** One thing that happened. Numeric fields are ids; `causes` are earlier events. */
export interface HistoryEvent {
  id: number;
  year: number;
  kind: EventKind;
  /** 1 local, 2 notable, 3 a realm remembers it, 4 a continent does, 5 epochal. */
  weight: number;
  causes: number[];
  province?: number;
  realm?: number;
  foe?: number;
  person?: number;
  rival?: number;
  house?: number;
  war?: number;
  faith?: number;
  culture?: number;
  work?: number;
  plague?: number;
  craft?: number;
  amount?: number;
  won?: boolean;
  note?: string;
}

export type ChangeKind = 'death' | 'plague' | 'earthquake' | 'bounty' | 'prophet' | 'revolt' | 'war' | 'peace' | 'conqueror' | 'found';

/** A change the player makes to history: from `year` on, things go differently. */
export interface Change {
  year: number;
  kind: ChangeKind;
  /** Province the change happens at (stable between timelines). */
  province: number;
  /** For wars: a province of the realm to be attacked. */
  target?: number;
}
