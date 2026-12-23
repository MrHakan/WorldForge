import type { Culture, Faith, Government, HistoryEvent, Person, Realm, Ref, RefKind, Reign, War } from '../sim/types.ts';
import { NONE, SAMPLE, type World } from '../sim/world.ts';
import { siteName, sitesOf, type Site } from './sites.ts';

/** A piece of text that leads somewhere. */
export interface Link {
  ref: Ref;
  text: string;
}
export type Rich = (string | Link)[];

/** Tagged template that keeps links whole: tell`${a} fell to ${b}`. */
export function tell(parts: TemplateStringsArray, ...values: (string | number | Link | Rich | undefined)[]): Rich {
  const out: Rich = [];
  const push = (v: string | Link) => {
    if (typeof v === 'string' && typeof out[out.length - 1] === 'string') out[out.length - 1] += v;
    else if (v !== '') out.push(v);
  };
  parts.forEach((s, i) => {
    push(s);
    const v = values[i];
    if (v === undefined) return;
    if (Array.isArray(v)) v.forEach(push);
    else push(typeof v === 'number' ? String(v) : v);
  });
  return out;
}

export const plain = (rich: Rich): string => rich.map((s) => (typeof s === 'string' ? s : s.text)).join('');

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI', 'XVII', 'XVIII', 'XIX', 'XX'];
export const roman = (n: number): string => ROMAN[n] ?? String(n);

const RULER: Record<Government, [string, string]> = {
  chiefdom: ['Chief', 'Chief'], kingdom: ['King', 'Queen'], empire: ['Emperor', 'Empress'], republic: ['First Speaker', 'First Speaker'], theocracy: ['Hierarch', 'Hierarch'], khanate: ['Khan', 'Khatun'],
};

/** Fields of an event that point at something with a page of its own. */
const FIELDS: [keyof HistoryEvent, RefKind][] = [
  ['province', 'province'], ['realm', 'realm'], ['foe', 'realm'], ['person', 'person'], ['rival', 'person'], ['house', 'house'],
  ['war', 'war'], ['faith', 'faith'], ['culture', 'culture'], ['work', 'work'], ['plague', 'plague'], ['craft', 'craft'],
];

const spanAt = <T extends { from: number }>(list: T[], year: number): T => {
  let found = list[0];
  for (const x of list) if (x.from <= year) found = x;
  return found;
};

/** Read-only view of a world's history: who, what and where in any year, by name. */
export class Chronicle {
  readonly w: World;
  /** Names given by the player, by entity key. */
  readonly aliases: Map<string, string>;
  private index = new Map<string, number[]>();
  private effects = new Map<number, number[]>();
  private indexed = 0;
  /** The year being read from. Nobody is called “the Great” while they still might not be. */
  now = Infinity;
  private found: { year: number; list: Site[] } = { year: -1, list: [] };
  /** Only the widest water gets to be an ocean. */
  private ocean: number;

  constructor(w: World, aliases: Map<string, string>) {
    this.w = w;
    this.aliases = aliases;
    this.ocean = w.geo.features.filter((f) => f.kind === 'sea').sort((a, b) => b.size - a.size)[0]?.id ?? -1;
  }

  /** Ruins, tombs and buried places. */
  get sites(): Site[] {
    if (this.found.year !== this.w.year) this.found = { year: this.w.year, list: sitesOf(this) };
    return this.found.list;
  }

  // --- Identity ---------------------------------------------------------------------------

  /** A key that means the same thing in every timeline of this world. */
  keyOf(ref: Ref): string {
    const { w } = this;
    const key =
      ref.kind === 'realm' ? w.realms[ref.id].key : ref.kind === 'person' ? w.people[ref.id].key : ref.kind === 'house' ? w.houses[ref.id].key :
      ref.kind === 'culture' ? w.cultures[ref.id].key : ref.kind === 'faith' ? w.faiths[ref.id].key : ref.kind === 'war' ? w.wars[ref.id].key :
      ref.kind === 'work' ? w.works[ref.id].key : ref.kind === 'site' ? this.sites[ref.id].key : ref.id;
    return `${ref.kind}:${key}`;
  }

  exists(ref: Ref): boolean {
    const { w } = this;
    const size: Record<RefKind, number> = {
      realm: w.realms.length, province: w.n, person: w.people.length, house: w.houses.length, culture: w.cultures.length, faith: w.faiths.length,
      war: w.wars.length, work: w.works.length, plague: w.plagues.length, event: w.events.length, feature: w.geo.features.length, craft: 31, site: this.sites.length,
    };
    return ref.id >= 0 && ref.id < size[ref.kind];
  }

  private link(kind: RefKind, id: number, text: string): Link {
    const ref = { kind, id };
    return { ref, text: this.aliases.get(this.keyOf(ref)) ?? text };
  }

  // --- State in a given year ----------------------------------------------------------------

  ownerAt(p: number, year: number): number {
    return this.w.ownerLog.at(p, year);
  }

  owners(year: number): Int32Array {
    const out = new Int32Array(this.w.n);
    for (let p = 0; p < out.length; p++) out[p] = this.w.ownerLog.at(p, year);
    return out;
  }

  private sampleAt(samples: Float32Array[], p: number, year: number): number {
    const t = Math.min(year / SAMPLE, samples.length - 1);
    const i = Math.floor(t);
    const a = samples[i][p];
    const b = samples[Math.min(i + 1, samples.length - 1)][p];
    return a + (b - a) * (t - i);
  }
  popAt(p: number, year: number): number {
    return this.sampleAt(this.w.popSamples, p, year);
  }
  cityAt(p: number, year: number): number {
    return this.sampleAt(this.w.citySamples, p, year);
  }
  tradeAt(p: number, year: number): number {
    return this.sampleAt(this.w.tradeSamples, p, year);
  }

  realmStat(r: Realm, samples: number[], year: number): number {
    if (!samples.length) return samples === r.sizeSamples ? r.provinces.size : 0;
    const i = Math.round(year / SAMPLE) - r.since;
    return samples[Math.max(0, Math.min(samples.length - 1, i))];
  }

  lives(r: Realm, year: number): boolean {
    return r.founded <= year && (r.ended < 0 || r.ended > year);
  }

  /** Realms standing in a year, by population. */
  realmsAt(year: number): Realm[] {
    return this.w.realms.filter((r) => this.lives(r, year) && r.claimantOf < 0).sort((a, b) => this.realmStat(b, b.popSamples, year) - this.realmStat(a, a.popSamples, year) || a.id - b.id);
  }

  provincesOf(r: Realm, year: number): number[] {
    const out: number[] = [];
    for (let p = 0; p < this.w.n; p++) if (this.w.ownerLog.at(p, year) === r.id) out.push(p);
    return out;
  }

  reignAt(r: Realm, year: number): Reign | undefined {
    let found: Reign | undefined;
    for (const x of r.reigns) if (x.from <= year) found = x;
    return found;
  }

  warsAt(year: number): War[] {
    return this.w.wars.filter((x) => x.start <= year && (x.end < 0 || x.end > year));
  }

  governmentAt = (r: Realm, year: number): Government => spanAt(r.governments, year).is;
  capitalAt = (r: Realm, year: number): number => spanAt(r.capitals, year).is;
  faithAt = (r: Realm, year: number): number => spanAt(r.faiths, year).is;

  // --- Names ----------------------------------------------------------------------------------

  place(p: number, year = this.w.year): Link {
    return this.link('province', p, this.w.cityName(p, year));
  }

  realmName(r: Realm): string {
    if (r.claimantOf >= 0) return `${this.person(r.reigns[0].person).text}’s party`;
    return this.link('realm', r.id, r.name).text;
  }

  /** Short form: the bare land name. */
  land(id: number): Link {
    return { ref: { kind: 'realm', id }, text: this.realmName(this.w.realms[id]) };
  }

  /** Full style in a given year: "the Kingdom of X". */
  realm(id: number, year = this.w.year): Link {
    const r = this.w.realms[id];
    const name = this.realmName(r);
    if (r.claimantOf >= 0) return { ref: { kind: 'realm', id }, text: name };
    const renamed = this.aliases.has(this.keyOf({ kind: 'realm', id }));
    const styles: Record<Government, string> = {
      chiefdom: `the Chiefdom of ${name}`, kingdom: `the Kingdom of ${name}`, empire: renamed ? `the Empire of ${name}` : `the ${r.adjective} Empire`,
      republic: `the Republic of ${name}`, theocracy: `the Holy See of ${name}`, khanate: `the Khanate of ${name}`,
    };
    return { ref: { kind: 'realm', id }, text: styles[this.governmentAt(r, year)] };
  }

  rulerStyle(r: Realm, p: Person, year: number): string {
    return RULER[this.governmentAt(r, year)][p.female ? 1 : 0];
  }

  /** Given name with regnal number, and epithet once history has settled on one. */
  person(id: number, withEpithet = false): Link {
    const p = this.w.people[id];
    const role = p.roles.find((x) => x.kind === 'ruler' && this.w.realms[x.realm].claimantOf < 0) ?? p.roles.find((x) => x.kind === 'ruler');
    const numeral = role && role.numeral! > 1 ? ` ${roman(role.numeral!)}` : '';
    const base = this.link('person', id, p.name + numeral);
    if (withEpithet && p.epithet && p.died >= 0 && p.died <= this.now && !this.aliases.has(this.keyOf(base.ref))) base.text += ` ${p.epithet}`;
    return base;
  }

  /** With title: "Queen Asha II". */
  sovereign(id: number, realm: number, year: number): Link {
    const p = this.w.people[id];
    const l = this.person(id, true);
    return { ref: l.ref, text: `${this.rulerStyle(this.w.realms[realm], p, year)} ${l.text}` };
  }

  house(id: number): Link {
    return this.link('house', id, `the House of ${this.w.houses[id].name}`);
  }
  culture(id: number): Link {
    return this.link('culture', id, `the ${this.w.cultures[id].name}`);
  }
  faith(id: number): Link {
    return this.link('faith', id, this.w.faiths[id].kind === 'folk' ? `the ${this.w.faiths[id].name}` : this.w.faiths[id].name);
  }
  war(id: number): Link {
    return this.link('war', id, `the ${this.w.wars[id].name}`);
  }
  work(id: number): Link {
    return this.link('work', id, this.w.works[id].name);
  }
  plague(id: number): Link {
    return this.link('plague', id, this.w.plagues[id].name);
  }

  site(id: number): Link {
    return this.link('site', id, siteName(this, this.sites[id]));
  }

  featureName(id: number): string {
    const f = this.w.geo.features[id];
    const own = this.aliases.get(`feature:${id}`);
    if (own) return own;
    const n = this.w.featureNames[id].text;
    const biome = f.provinces.length ? this.w.land[f.provinces[0]].biome : undefined;
    switch (f.kind) {
      case 'sea': return id === this.ocean ? `${n} Ocean` : `${n} Sea`;
      case 'bay': return `Gulf of ${n}`;
      case 'lake': return `Lake ${n}`;
      case 'range': return `${n} Mountains`;
      case 'forest': return `${n} ${{ taiga: 'Taiga', rainforest: 'Jungle' }[biome as string] ?? (id % 3 ? 'Forest' : 'Weald')}`;
      case 'desert': return `${n} ${biome === 'ice' ? 'Ice' : id % 2 ? 'Desert' : 'Waste'}`;
      case 'marsh': return `${n} Fens`;
      case 'plain': return `${n} ${biome === 'steppe' ? 'Steppe' : biome === 'savanna' ? 'Savanna' : 'Plain'}`;
      default: return n;
    }
  }

  label(ref: Ref, year = this.w.year): Link {
    switch (ref.kind) {
      case 'realm': return this.land(ref.id);
      case 'province': return this.place(ref.id, year);
      case 'person': return this.person(ref.id, true);
      case 'house': return this.house(ref.id);
      case 'culture': return this.culture(ref.id);
      case 'faith': return this.faith(ref.id);
      case 'war': return this.war(ref.id);
      case 'work': return this.work(ref.id);
      case 'plague': return this.plague(ref.id);
      case 'site': return this.site(ref.id);
      case 'feature': return { ref, text: this.featureName(ref.id) };
      default: return { ref, text: `year ${this.w.events[ref.id]?.year ?? ''}` };
    }
  }

  // --- Events by subject ----------------------------------------------------------------------

  /** Index any events added since the last look. */
  private refresh(): void {
    const { events } = this.w;
    for (; this.indexed < events.length; this.indexed++) {
      const e = events[this.indexed];
      for (const [field, kind] of FIELDS) {
        const id = e[field] as number | undefined;
        if (id === undefined || id < 0) continue;
        const k = `${kind}:${id}`;
        const list = this.index.get(k);
        if (!list) this.index.set(k, [e.id]);
        else if (list[list.length - 1] !== e.id) list.push(e.id);
      }
      for (const c of e.causes) {
        const list = this.effects.get(c);
        if (list) list.push(e.id);
        else this.effects.set(c, [e.id]);
      }
    }
  }

  eventsOf(ref: Ref): HistoryEvent[] {
    this.refresh();
    return (this.index.get(`${ref.kind}:${ref.id}`) ?? []).map((i) => this.w.events[i]);
  }

  effectsOf(e: HistoryEvent): HistoryEvent[] {
    this.refresh();
    return (this.effects.get(e.id) ?? []).map((i) => this.w.events[i]);
  }

  /** Provinces following a faith or culture in a year. */
  spread(kind: 'faith' | 'culture', id: number, year: number): number[] {
    const log = kind === 'faith' ? this.w.faithLog : this.w.cultureLog;
    const out: number[] = [];
    for (let p = 0; p < this.w.n; p++) if (log.at(p, year) === id) out.push(p);
    return out;
  }

  /** Where the map should look for something. */
  whereIs(ref: Ref, year: number): number {
    const { w } = this;
    switch (ref.kind) {
      case 'province': return ref.id;
      case 'realm': return this.capitalAt(w.realms[ref.id], Math.min(year, w.realms[ref.id].ended < 0 ? year : w.realms[ref.id].ended));
      case 'faith': return w.faiths[ref.id].holy;
      case 'culture': return w.cultures[ref.id].hearth;
      case 'house': return w.houses[ref.id].seat;
      case 'work': return w.works[ref.id].province;
      case 'plague': return w.plagues[ref.id].origin;
      case 'site': return this.sites[ref.id].province;
      case 'war': return w.wars[ref.id].goal;
      case 'event': return w.events[ref.id].province ?? NONE;
      case 'person': {
        const role = w.people[ref.id].roles[0];
        if (role && role.realm >= 0) return this.capitalAt(w.realms[role.realm], role.from);
        const e = this.eventsOf(ref).find((x) => x.province !== undefined);
        return e?.province ?? NONE;
      }
      default: return NONE;
    }
  }

  cultureOf = (r: Realm): Culture => this.w.cultures[r.culture];
  faithOf = (id: number): Faith => this.w.faiths[id];
}
