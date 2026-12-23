import { Language, languageKey, pickFamilies, type Concept, type Named } from '../lang/language.ts';
import { clamp, hypot } from '../util/dmath.ts';
import { MinHeap } from '../util/heap.ts';
import { chooseInk } from '../util/inks.ts';
import { mix, Rng } from '../util/rng.ts';
import { worldKey } from '../world/generate.ts';
import type { Feature, Geography, Province } from '../world/types.ts';
import { level } from './crafts.ts';
import { ChangeLog } from './log.ts';
import type { Change, Culture, EventKind, Faith, FaithKind, HistoryEvent, House, Person, Plague, Realm, Trait, War, Work } from './types.ts';

export const SAMPLE = 5;
export const NONE = -1;

/** The whole of history up to `year`, and the state it has reached. */
export class World {
  readonly geo: Geography;
  readonly key: number;
  /** What the largest people calls the whole world. */
  readonly name: string;
  readonly changes: Change[];
  readonly land: Province[];
  readonly n: number;
  year = 0;

  readonly cultures: Culture[] = [];
  readonly faiths: Faith[] = [];
  readonly realms: Realm[] = [];
  readonly houses: House[] = [];
  readonly people: Person[] = [];
  readonly wars: War[] = [];
  readonly works: Work[] = [];
  readonly plagues: Plague[] = [];
  readonly events: HistoryEvent[] = [];
  readonly names = new Set<string>();

  // Present state of each province.
  readonly owner: Int32Array;
  readonly occupier: Int32Array;
  readonly culture: Int32Array;
  readonly faith: Int32Array;
  readonly pop: Float64Array;
  readonly city: Float64Array;
  readonly growth: Float64Array;
  readonly trade: Float64Array;
  readonly unrest: Float64Array;
  /** Local harvest multiplier this year. */
  readonly harvest: Float64Array;
  readonly immunity: Float64Array;
  readonly takenIn: Int32Array;
  /** Event by which the present owner got each province. */
  readonly takenBy: Int32Array;
  readonly cores: Map<number, number>[];
  readonly bounty: Int32Array;

  readonly ownerLog: ChangeLog;
  readonly occupierLog: ChangeLog;
  readonly cultureLog: ChangeLog;
  readonly faithLog: ChangeLog;
  readonly placeNames: (Named & { from: number; culture: number })[][];
  readonly featureNames: Named[] = [];

  readonly popSamples: Float32Array[] = [];
  readonly citySamples: Float32Array[] = [];
  readonly tradeSamples: Float32Array[] = [];
  /** Traffic on each road and lane, sampled every ten years. */
  readonly routeSamples: Float32Array[] = [];

  readonly alive = new Set<number>();
  readonly activeRealms = new Set<number>();
  readonly activeWars = new Set<number>();
  readonly alliances: { a: number; b: number; from: number; to: number; event: number }[] = [];
  readonly opinion = new Map<number, number>();
  readonly truce = new Map<number, number>();
  /** Rulers who hold a claim to another realm's throne, and why. */
  claims: { realm: number; on: number; event: number }[] = [];
  /** Standing general of each realm. */
  readonly generals = new Map<number, number>();
  readonly invented: number[] = [];
  /** Things that happen once in a place or a life, kept by the smaller chronicle. */
  readonly marked = new Set<string>();
  readonly droughts: { x: number; y: number; r: number; until: number; depth: number }[] = [];

  constructor(geo: Geography, changes: Change[] = []) {
    this.geo = geo;
    this.land = geo.provinces;
    this.key = mix(worldKey(geo.options), 7);
    this.changes = [...changes].sort((a, b) => a.year - b.year);
    const n = (this.n = geo.provinces.length);
    this.owner = new Int32Array(n).fill(NONE);
    this.occupier = new Int32Array(n).fill(NONE);
    this.culture = new Int32Array(n);
    this.faith = new Int32Array(n);
    this.pop = new Float64Array(n);
    this.city = new Float64Array(n);
    this.growth = new Float64Array(n);
    this.trade = new Float64Array(n);
    this.unrest = new Float64Array(n);
    this.harvest = new Float64Array(n).fill(1);
    this.immunity = new Float64Array(n);
    this.takenIn = new Int32Array(n);
    this.takenBy = new Int32Array(n).fill(NONE);
    this.cores = Array.from({ length: n }, () => new Map());
    this.bounty = new Int32Array(n);
    this.placeNames = Array.from({ length: n }, () => []);

    this.seedCultures();
    for (let p = 0; p < n; p++) {
      this.pop[p] = this.capacity(p, 0) * new Rng(this.key, 2, p).range(0.22, 0.5);
      this.city[p] = this.pop[p] * 0.012;
      this.namePlace(p, 0);
    }
    this.nameFeatures();
    const speakers = this.cultures.map((c) => this.pop.reduce((s, v, p) => s + (this.culture[p] === c.id ? v : 0), 0));
    const { language } = this.cultures[speakers.indexOf(Math.max(...speakers))];
    this.name = language.land(language.coin(mix(this.key, 8)), mix(this.key, 9));
    this.ownerLog = new ChangeLog(n, () => NONE);
    this.occupierLog = new ChangeLog(n, () => NONE);
    this.cultureLog = new ChangeLog(n, (p) => this.culture[p]);
    this.faithLog = new ChangeLog(n, (p) => this.faith[p]);
  }

  rng(...key: number[]): Rng {
    return new Rng(this.key, this.year, ...key);
  }

  // --- Reading the land -------------------------------------------------------------------

  /** People the land can feed with the given crafts, before weather. */
  capacity(p: number, crafts: number): number {
    const q = this.land[p];
    const food = q.resource === 'grain' ? 1.15 : q.resource === 'fish' || q.resource === 'cattle' ? 1.08 : 1;
    const watered = q.river >= 0 ? 1.18 : 1;
    return q.area * 16 * (0.6 + 26 * q.fertility) * food * watered * (0.42 + level(crafts, 'land'));
  }

  craftsAt(p: number): number {
    return this.owner[p] >= 0 ? this.realms[this.owner[p]].crafts : 0;
  }

  control(p: number): number {
    return this.occupier[p] >= 0 ? this.occupier[p] : this.owner[p];
  }

  realmPop(r: Realm): number {
    let sum = 0;
    for (const p of r.provinces) sum += this.pop[p];
    return sum;
  }

  /** Realms sharing a land border or a short crossing, with the number of contacts. */
  neighbours(r: Realm, reach: number): Map<number, number> {
    const out = new Map<number, number>();
    for (const p of r.provinces) {
      for (const l of this.land[p].links) {
        const o = this.owner[l.to];
        if (o < 0 || o === r.id || (l.sea && l.cost > reach)) continue;
        out.set(o, (out.get(o) ?? 0) + (l.sea ? 0.5 : 1));
      }
    }
    return out;
  }

  /** How far ships of this realm will carry an army or settlers, in grid cells. */
  seaReach(r: Realm): number {
    return 22 + 42 * level(r.crafts, 'sea') + (this.cultures[r.culture].traits.includes('seafaring') ? 18 : 0);
  }

  distance(p: number, q: number): number {
    return hypot(this.land[p].x - this.land[q].x, this.land[p].y - this.land[q].y);
  }

  cityName(p: number, year = this.year): string {
    const list = this.placeNames[p];
    for (let i = list.length - 1; i >= 0; i--) if (list[i].from <= year) return list[i].text;
    return list[0].text;
  }

  // --- Writing history --------------------------------------------------------------------

  record(kind: EventKind, weight: number, data: Partial<HistoryEvent> = {}): HistoryEvent {
    const causes = [...new Set((data.causes ?? []).filter((c) => c !== undefined && c >= 0))];
    const e: HistoryEvent = { ...data, id: this.events.length, year: this.year, kind, weight: clamp(Math.round(weight), 1, 5), causes };
    this.events.push(e);
    return e;
  }

  setOwner(p: number, realm: number, event = NONE): void {
    const before = this.owner[p];
    if (before === realm) return;
    if (before >= 0) this.realms[before].provinces.delete(p);
    if (realm >= 0) this.realms[realm].provinces.add(p);
    this.owner[p] = realm;
    this.takenIn[p] = this.year;
    this.takenBy[p] = event;
    this.ownerLog.set(p, this.year, realm);
    this.setOccupier(p, NONE);
  }

  setOccupier(p: number, realm: number): void {
    const value = realm === this.owner[p] ? NONE : realm;
    this.occupier[p] = value;
    this.occupierLog.set(p, this.year, value);
  }

  setCulture(p: number, c: number): void {
    this.culture[p] = c;
    this.cultureLog.set(p, this.year, c);
  }

  setFaith(p: number, f: number): void {
    this.faith[p] = f;
    this.faithLog.set(p, this.year, f);
  }

  // --- Opinion between realms -------------------------------------------------------------

  pair(a: number, b: number): number {
    return a < b ? a * 65536 + b : b * 65536 + a;
  }
  feeling(a: number, b: number): number {
    return this.opinion.get(this.pair(a, b)) ?? 0;
  }
  feel(a: number, b: number, change: number): void {
    const k = this.pair(a, b);
    this.opinion.set(k, clamp((this.opinion.get(k) ?? 0) + change, -100, 100));
  }
  allied(a: number, b: number): boolean {
    return this.alliances.some((x) => x.to < 0 && ((x.a === a && x.b === b) || (x.a === b && x.b === a)));
  }
  allies(a: number): number[] {
    return this.alliances.filter((x) => x.to < 0 && (x.a === a || x.b === a)).map((x) => (x.a === a ? x.b : x.a));
  }
  endAlliance(a: number, b: number): void {
    for (const x of this.alliances) if (x.to < 0 && ((x.a === a && x.b === b) || (x.a === b && x.b === a))) x.to = this.year;
  }
  warsOf(r: number): War[] {
    return [...this.activeWars].map((w) => this.wars[w]).filter((w) => w.attackers.includes(r) || w.defenders.includes(r));
  }
  atWar(a: number, b: number): boolean {
    return [...this.activeWars].some((i) => {
      const w = this.wars[i];
      return (w.attackers.includes(a) && w.defenders.includes(b)) || (w.attackers.includes(b) && w.defenders.includes(a));
    });
  }

  // --- Beginnings -------------------------------------------------------------------------

  private seedCultures(): void {
    const { land, n } = this;
    const rng = new Rng(this.key, 3);
    const count = Math.round(clamp(n / 44, 5, 13));
    const hearths: number[] = [];
    const worth = land.map((q) => q.fertility * (q.river >= 0 ? 1.4 : 1) * (0.8 + 0.4 * new Rng(this.key, 4, q.id).next()));
    while (hearths.length < count) {
      let best = -1;
      let top = -1;
      for (let p = 0; p < n; p++) {
        let d = 1e9;
        for (const h of hearths) d = Math.min(d, this.distance(p, h) * (land[h].island === land[p].island ? 1 : 1.5));
        const s = (0.12 + worth[p]) * Math.min(d, 170);
        if (!hearths.includes(p) && s > top) {
          top = s;
          best = p;
        }
      }
      hearths.push(best);
    }

    const families = Math.max(2, Math.round(count / 2.1));
    const palettes = pickFamilies(this.key, families);
    hearths.forEach((h, i) => {
      let parent = -1;
      if (i >= families) {
        parent = 0;
        for (let j = 1; j < i; j++) if (this.distance(h, hearths[j]) < this.distance(h, hearths[parent])) parent = j;
      }
      this.addCulture(h, parent, palettes[i % families]);
    });

    // Peoples spread from their hearths until they meet, mostly stopping at barriers.
    const dist = new Float64Array(n).fill(Infinity);
    const heap = new MinHeap(n * 4);
    const vigour = hearths.map(() => rng.range(0.75, 1.3));
    hearths.forEach((h, i) => {
      dist[h] = 0;
      this.culture[h] = i;
      heap.push(h, 0);
    });
    while (heap.size) {
      const p = heap.pop();
      if (heap.key > dist[p]) continue;
      for (const l of land[p].links) {
        const d = dist[p] + (l.cost * (l.sea ? 1.5 : 1) * (1 + 1.6 * l.barrier)) / vigour[this.culture[p]];
        if (d < dist[l.to]) {
          dist[l.to] = d;
          this.culture[l.to] = this.culture[p];
          heap.push(l.to, d);
        }
      }
    }
    for (let p = 0; p < n; p++) this.faith[p] = this.cultures[this.culture[p]].folk;
  }

  addCulture(hearth: number, parent: number, family: number): Culture {
    const id = this.cultures.length;
    const key = mix(this.key, 5, hearth, this.year);
    const from = parent >= 0 ? this.cultures[parent] : undefined;
    const language = new Language(languageKey(this.key, key), from ? from.language.family : family, this.names, from?.language);
    const { stem, adjective } = language.people(key);
    const rng = new Rng(key, 1);
    const q = this.land[hearth];
    const open = q.biome === 'steppe' || q.biome === 'savanna' || q.biome === 'desert' || q.biome === 'grassland';
    const pool: [Trait, number][] = [
      ['martial', 1], ['mercantile', q.coastal || q.river >= 0 ? 1.3 : 0.5], ['seafaring', q.coastal ? 2.4 : 0], ['devout', 1],
      ['scholarly', 0.8], ['pastoral', open ? 2.6 : 0.1], ['stoic', q.temp < 6 || q.rugged > 0.4 ? 1.8 : 0.4], ['proud', 0.8],
    ];
    const first = rng.weighted(pool, (t) => t[1])![0];
    const second = rng.weighted(pool, (t) => (t[0] === first ? 0 : t[1]))![0];
    const near = this.cultures.filter((c) => this.distance(c.hearth, hearth) < 190).map((c) => c.color);
    const culture: Culture = {
      id, key, name: stem, adjective, language, parent, born: this.year, hearth, traits: [first, second],
      law: from && rng.chance(0.7) ? from.law : rng.chance(0.55) ? 'sons' : 'eldest',
      color: chooseInk(near, this.cultures.map((c) => c.color), () => rng.next()),
      folk: from ? from.folk : NONE,
    };
    this.cultures.push(culture);
    if (!from || this.year === 0) {
      const deity = language.god(key);
      culture.folk = this.addFaith({ key: mix(key, 2), name: `${adjective} rites`, followers: `followers of the ${adjective} rites`, kind: 'folk', deity, tenet: '', founder: NONE, holy: hearth, parent: NONE, zeal: 0.15 }).id;
    }
    return culture;
  }

  addFaith(f: Omit<Faith, 'id' | 'born' | 'color' | 'kind'> & { kind: FaithKind }): Faith {
    const rng = new Rng(f.key, 3);
    const near = this.faiths.filter((g) => this.distance(g.holy, f.holy) < 220).map((g) => g.color);
    const faith: Faith = { ...f, id: this.faiths.length, born: this.year, color: chooseInk(near, this.faiths.map((g) => g.color), () => rng.next()) };
    this.faiths.push(faith);
    return faith;
  }

  /** Words that fit a province, used to build its name. */
  describe(q: Province): { traits: Concept[]; kinds: Concept[] } {
    const traits: Concept[] = ['old', 'white', 'red', 'black', 'high', 'long', 'king', 'god'];
    const kinds: Concept[] = ['town', 'fort', 'field', 'hearth'];
    const add = (when: boolean, t: Concept[], k: Concept[]) => {
      if (!when) return;
      traits.push(...t, ...t);
      kinds.push(...k, ...k);
    };
    add(q.coastal && q.harbour > 0.3, ['sea', 'ship', 'wind'], ['harbour', 'shore', 'harbour']);
    add(q.coastal && q.harbour <= 0.3, ['sea', 'wind'], ['shore']);
    add(q.river >= 0, ['river', 'deep'], ['ford', 'bridge']);
    add(q.rugged > 0.35, ['stone', 'eagle', 'high'], ['hill', 'rock', 'gate']);
    add(q.biome === 'taiga' || q.biome === 'temperate forest', ['oak', 'stag', 'green', 'wolf'], ['forest', 'valley']);
    add(q.biome === 'rainforest', ['green', 'serpent', 'honey'], ['forest', 'garden']);
    add(q.biome === 'desert', ['sand', 'sun', 'golden'], ['rock', 'market']);
    add(q.biome === 'steppe' || q.biome === 'grassland' || q.biome === 'savanna', ['horse', 'wind', 'long'], ['field', 'hill']);
    add(q.biome === 'wetland', ['marsh', 'serpent', 'deep'], ['island', 'bridge']);
    add(q.temp < 0, ['snow', 'winter', 'white', 'wolf'], ['hearth', 'rock']);
    add(q.biome === 'scrubland', ['vine', 'golden', 'honey'], ['garden', 'hill']);
    add(q.resource === 'salt', ['salt', 'salt'], []);
    add(q.resource === 'iron', ['iron', 'fire'], []);
    add(q.resource === 'gold' || q.resource === 'silver', ['golden', 'silver'], []);
    add(q.resource === 'wine', ['vine'], ['garden']);
    add(q.resource === 'horses', ['horse', 'horse'], []);
    return { traits, kinds };
  }

  namePlace(p: number, from: number): void {
    const { traits, kinds } = this.describe(this.land[p]);
    const c = this.culture[p];
    const name = this.cultures[c].language.place(mix(p, from), traits, kinds);
    this.placeNames[p].push({ ...name, from, culture: c });
  }

  private nameFeatures(): void {
    const words: Record<Feature['kind'], Concept[]> = {
      sea: ['deep', 'wind', 'white', 'golden', 'serpent', 'moon', 'long', 'winter', 'silver'],
      bay: ['harbour', 'ship', 'silver', 'moon', 'green', 'deep'],
      lake: ['silver', 'moon', 'deep', 'white', 'star', 'honey'],
      river: ['long', 'serpent', 'silver', 'deep', 'white', 'green', 'old', 'king', 'red'],
      range: ['high', 'white', 'eagle', 'winter', 'iron', 'stone', 'god', 'black', 'snow'],
      forest: ['green', 'oak', 'stag', 'wolf', 'old', 'black', 'boar'],
      desert: ['sun', 'sand', 'red', 'golden', 'grave', 'fire'],
      island: ['island', 'ship', 'wind', 'green', 'salt', 'light'],
      marsh: ['marsh', 'serpent', 'grave', 'black', 'moon'],
      plain: ['horse', 'wind', 'long', 'golden', 'field', 'green'],
    };
    for (const f of this.geo.features) {
      const c = this.cultures[f.provinces.length ? this.culture[f.provinces[0]] : 0];
      this.featureNames.push(c.language.nature(mix(this.key, 6, f.id), words[f.kind]));
    }
  }
}
