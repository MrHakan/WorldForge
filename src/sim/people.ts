import { clamp, exp } from '../util/dmath.ts';
import { mix, Rng } from '../util/rng.ts';
import { crown, mergeRealm } from './realms.ts';
import type { Person, Realm, Reign, RoleKind } from './types.ts';
import { startCivilWar } from './war.ts';
import { NONE, type World } from './world.ts';

interface Birth {
  key: number;
  place: number;
  age: number;
  role?: RoleKind;
  realm?: number;
  female?: boolean;
  culture?: number;
  faith?: number;
  house?: number;
  father?: Person;
  mother?: Person;
}

const TEMPERS: [(p: Person) => number, string, string][] = [
  [(p) => p.war, 'warlike', 'timid'],
  [(p) => p.rule, 'shrewd', 'careless'],
  [(p) => p.charm, 'beloved', 'cold'],
];

export function spawn(w: World, b: Birth): Person {
  const rng = new Rng(b.key, 1);
  const culture = b.culture ?? w.culture[b.place];
  const female = b.female ?? rng.chance(b.role === 'commander' ? 0.16 : 0.4);
  const skill = (from: (p: Person) => number): number => {
    const parents = b.father && b.mother ? (from(b.father) + from(b.mother)) / 2 : 5;
    return clamp(5 + (parents - 5) * 0.35 + rng.gauss() * 2.1, 0.5, 10);
  };
  const p: Person = {
    id: w.people.length, key: b.key, name: w.cultures[culture].language.person(b.key, female), female,
    born: w.year - b.age, died: NONE, culture, faith: b.faith ?? w.faith[b.place], house: b.house ?? NONE,
    father: b.father?.id ?? NONE, mother: b.mother?.id ?? NONE, spouses: [], children: [],
    war: skill((x) => x.war), rule: skill((x) => x.rule), charm: skill((x) => x.charm),
    conqueror: false, temper: '', roles: [],
  };
  // The most lopsided gift, or lack, is what people notice.
  let most = 0;
  for (const [of, high, low] of TEMPERS) {
    const d = of(p) - 5;
    if (Math.abs(d) > most) {
      most = Math.abs(d);
      p.temper = d > 0 ? high : low;
    }
  }
  if (most < 1.4) p.temper = rng.pick(['patient', 'proud', 'restless', 'grave', 'plain-spoken', 'devout', 'curious']);
  // One soul in a great many is born to overturn the world.
  p.conqueror = p.war > 6.2 && rng.chance(0.045);
  if (b.role) p.roles.push({ kind: b.role, realm: b.realm ?? NONE, from: w.year, to: NONE });
  w.people.push(p);
  w.alive.add(p.id);
  return p;
}

export function newHouse(w: World, founder: Person, seat: number): void {
  const key = mix(founder.key, 7);
  const name = w.cultures[founder.culture].language.house(key);
  founder.house = w.houses.length;
  w.houses.push({ id: w.houses.length, key, name, culture: founder.culture, founded: w.year, founder: founder.id, seat });
}

export const ageOf = (w: World, p: Person): number => w.year - p.born;
export const isMonarchy = (r: Realm): boolean => r.government !== 'republic' && r.government !== 'theocracy';

/** Living heirs in order: children by law, then their lines, then back up the family. */
export function heirsOf(w: World, person: Person, limit = 6): Person[] {
  const out: Person[] = [];
  const seen = new Set<number>([person.id]);
  const law = w.cultures[person.culture].law;
  const line = (p: Person, depth: number): void => {
    if (out.length >= limit || depth > 4) return;
    const kids = p.children.map((c) => w.people[c]);
    kids.sort((a, b) => (law === 'sons' ? Number(a.female) - Number(b.female) : 0) || a.born - b.born || a.id - b.id);
    for (const c of kids) {
      if (seen.has(c.id)) continue;
      seen.add(c.id);
      if (c.died < 0) out.push(c);
      line(c, depth + 1);
    }
  };
  line(person, 0);
  for (let up: Person | undefined = person, k = 0; up && k < 2 && out.length < limit; k++) {
    const f: Person | undefined = up.father >= 0 ? w.people[up.father] : undefined;
    const m: Person | undefined = up.mother >= 0 ? w.people[up.mother] : undefined;
    const next: Person | undefined = f && (!m || f.house === person.house) ? f : m;
    if (next) line(next, 1);
    up = next;
  }
  return out;
}

const rulerOf = (w: World, p: Person): Realm | undefined => {
  for (const id of w.activeRealms) if (w.realms[id].ruler === p.id) return w.realms[id];
  return undefined;
};

/** Courtships, births and natural deaths in the ruling families. */
export function runFamilies(w: World): void {
  const court = new Map<number, Realm>();
  for (const id of w.activeRealms) {
    const r = w.realms[id];
    if (r.ruler < 0 || !isMonarchy(r)) continue;
    const ruler = w.people[r.ruler];
    court.set(ruler.id, r);
    ruler.children.slice(0, 5).forEach((c) => {
      if (w.people[c].died < 0 && !court.has(c)) court.set(c, r);
    });
  }

  for (const [id, r] of court) {
    const p = w.people[id];
    const age = ageOf(w, p);
    const spouse = p.spouses.length ? w.people[p.spouses[p.spouses.length - 1]] : undefined;
    if (spouse && spouse.died < 0) {
      const mother = p.female ? p : spouse;
      const father = p.female ? spouse : p;
      const fertile = ageOf(w, mother);
      if (p.children.length < 6 && fertile >= 17 && fertile <= 42 && w.rng(20, p.key).chance(0.2)) {
        const n = mother.children.length;
        const child = spawn(w, { key: mix(p.key, w.year, n), place: r.capital, age: 0, culture: p.culture, faith: p.faith, house: p.house, father, mother });
        father.children.push(child.id);
        mother.children.push(child.id);
        // Marriages between courts bring claims with them.
        if (spouse.house === p.house) child.war = clamp(child.war - 2, 0.5, 10);
      }
      continue;
    }
    if (age < 17 || age > (p.female ? 38 : 58)) continue;
    const rng = w.rng(21, p.key);
    if (!rng.chance(0.28)) continue;
    let match: Person | undefined;
    let abroad: Realm | undefined;
    if (rng.chance(0.55)) {
      const near = w.neighbours(r, 90);
      const options: [Person, Realm][] = [];
      for (const [q, other] of court) {
        const s = w.people[q];
        const a = ageOf(w, s);
        if (other === r || s.female === p.female || s.house === p.house || a < 17 || a > 40 || Math.abs(a - age) > 22) continue;
        if (s.spouses.some((x) => w.people[x].died < 0) || (!near.has(other.id) && !rng.chance(0.15)) || w.feeling(r.id, other.id) < -15 || w.atWar(r.id, other.id)) continue;
        options.push([s, other]);
      }
      const pair = rng.weighted(options, ([, o]) => 1 + Math.sqrt(o.prestige + 1) + Math.max(0, w.feeling(r.id, o.id)) / 20);
      if (pair) [match, abroad] = pair;
    }
    if (!match) {
      match = spawn(w, { key: mix(p.key, w.year, 77), place: r.capital, age: rng.int(17, Math.max(18, Math.min(32, age))), female: !p.female });
      const local = w.houses.filter((h) => h.culture === match!.culture && h.id !== p.house && w.year - h.founded < 150);
      if (local.length && rng.chance(0.6)) match.house = rng.pick(local).id;
      else newHouse(w, match, r.capital);
    }
    p.spouses.push(match.id);
    match.spouses.push(p.id);
    if (abroad) {
      w.feel(r.id, abroad.id, 32);
      const e = w.record('marriage', 2, { person: p.id, rival: match.id, realm: r.id, foe: abroad.id, province: r.capital });
      r.last.marriage = e.id;
      abroad.last.marriage = e.id;
    } else if (r.ruler === p.id) match.roles.push({ kind: 'consort', realm: r.id, from: w.year, to: NONE });
  }

  for (const id of [...w.alive]) {
    const p = w.people[id];
    const age = ageOf(w, p);
    const risk = age < 4 ? 0.028 : age < 45 ? 0.0062 : 0.0075 + 0.0015 * exp((age - 45) * 0.108);
    const roll = w.rng(22, p.key).next();
    if (roll < risk) die(w, p, age < 12 ? 'died of a childhood fever' : age > 63 ? 'died of old age' : w.rng(23, p.key).pick(['died of a fever', 'died in a fall from a horse', 'died of a wasting illness', 'was killed out hunting', 'died of a chill', 'was poisoned']));
  }
}

export function die(w: World, p: Person, how: string, causes: number[] = []): void {
  if (p.died >= 0) return;
  p.died = w.year;
  p.death = how;
  w.alive.delete(p.id);
  for (const role of p.roles) if (role.to < 0) role.to = w.year;
  const r = rulerOf(w, p);
  if (r) succeed(w, r, p, causes);
}

function epithetFor(p: Person, reign: Reign, w: World): string | undefined {
  const years = w.year - reign.from;
  const age = w.year - p.born;
  const rng = new Rng(p.key, 9);
  if (reign.gained >= 9) return p.conqueror || rng.chance(0.4) ? 'the Conqueror' : 'the Great';
  if (reign.gained >= 5) return rng.pick(['the Bold', 'the Lion', 'the Victorious', 'Ironhand']);
  if (reign.lost >= 5) return rng.pick(['the Luckless', 'the Unready', 'Lackland', 'the Last Hope']);
  if (reign.built > 0 && rng.chance(0.7)) return rng.pick(['the Builder', 'the Magnificent']);
  if (years <= 1 && rng.chance(0.6)) return 'the Brief';
  if (years >= 42) return rng.pick(['the Old', 'the Long-lived', 'the Enduring']);
  if (age < 16) return 'the Child';
  if (years >= 15 && p.rule > 7.4 && rng.chance(0.75)) return rng.pick(['the Wise', 'the Lawgiver', 'the Just']);
  if (years >= 12 && p.charm > 7.8 && rng.chance(0.6)) return rng.pick(['the Good', 'the Beloved', 'the Fair']);
  if (years >= 8 && p.charm < 2.4 && rng.chance(0.7)) return rng.pick(['the Cruel', 'the Cold', 'the Terrible']);
  if (years >= 8 && p.rule < 2.2 && rng.chance(0.6)) return rng.pick(['the Careless', 'the Idle', 'the Fool']);
  if (reign.won >= 3) return rng.pick(['the Warrior', 'the Unbowed', 'the Hammer']);
  return rng.chance(0.14) ? rng.pick(['the Red', 'the Black', 'the Tall', 'the Lame', 'the Pious', 'the Quiet', 'the Fat', 'the Grey']) : undefined;
}

export function closeReign(w: World, r: Realm): Reign | undefined {
  const reign = r.reigns[r.reigns.length - 1];
  if (!reign || reign.to >= 0) return reign;
  reign.to = w.year;
  const p = w.people[reign.person];
  p.epithet ??= epithetFor(p, reign, w);
  for (const role of p.roles) if (role.kind === 'ruler' && role.realm === r.id && role.to < 0) role.to = w.year;
  r.ruler = NONE;
  return reign;
}

/** Someone must follow a dead ruler. Usually it is simple. */
function succeed(w: World, r: Realm, dead: Person, causes: number[]): void {
  const reign = closeReign(w, r)!;
  const long = w.year - reign.from;
  const loss = w.record('ruler dies', long > 25 || r.government === 'empire' ? 2 : 1, { person: dead.id, realm: r.id, province: r.capital, amount: long, causes });
  if (r.provinces.size === 0) return;
  const rng = w.rng(25, r.key);

  if (!isMonarchy(r)) {
    const next = spawn(w, { key: mix(r.key, w.year, 1), place: r.capital, age: rng.int(38, 62), culture: r.culture, faith: r.faith });
    next.rule = clamp(next.rule + 1.2, 0, 10);
    newHouse(w, next, r.capital);
    crown(w, r, next, 'election', [loss.id]);
    return;
  }

  const heirs = heirsOf(w, dead);
  const first = heirs[0];
  if (!first) {
    r.last.succession = loss.id;
    r.stability -= 12;
    const lord = spawn(w, { key: mix(r.key, w.year, 2), place: r.capital, age: rng.int(24, 48), culture: r.culture, faith: r.faith, realm: r.id });
    newHouse(w, lord, r.capital);
    const e = w.record('new house', r.provinces.size > 9 ? 3 : 2, { person: lord.id, house: lord.house, rival: dead.id, realm: r.id, province: r.capital, causes: [loss.id] });
    crown(w, r, lord, 'new house', [e.id]);
    r.vigour = Math.min(1, r.vigour + 0.45);
    if (rng.chance(0.3 + r.provinces.size * 0.008)) contest(w, r, lord, undefined, [e.id]);
    return;
  }

  const abroad = rulerOf(w, first);
  if (abroad && abroad !== r) {
    // The crown falls to a foreign ruler. Small realms are absorbed; proud ones refuse.
    if (rng.chance(abroad.provinces.size >= r.provinces.size ? 0.62 : 0.25)) {
      const e = w.record('royal union', 4, { person: first.id, realm: abroad.id, foe: r.id, province: r.capital, causes: [loss.id, r.last.marriage ?? NONE] });
      mergeRealm(w, r, abroad, e.id);
      const now = abroad.reigns[abroad.reigns.length - 1];
      now.gained += 3;
      return;
    }
    const cousin = heirs.slice(1).find((x) => !rulerOf(w, x));
    const next = cousin ?? spawn(w, { key: mix(r.key, w.year, 3), place: r.capital, age: rng.int(22, 45), culture: r.culture, faith: r.faith });
    if (next.house < 0) newHouse(w, next, r.capital);
    w.feel(r.id, abroad.id, -55);
    const e = w.record('succession crisis', 3, { person: next.id, rival: first.id, realm: r.id, foe: abroad.id, province: r.capital, causes: [loss.id, r.last.marriage ?? NONE] });
    w.claims.push({ realm: abroad.id, on: r.id, event: e.id });
    r.last.succession = e.id;
    r.stability -= 10;
    crown(w, r, next, cousin ? 'inheritance' : 'new house', [e.id]);
    return;
  }

  crown(w, r, first, 'inheritance', [loss.id]);
  const age = ageOf(w, first);
  if (age < 15) {
    r.stability -= 9;
    r.last.succession = w.record('regency', 1, { person: first.id, realm: r.id, province: r.capital, amount: age, causes: [loss.id] }).id;
  }
  const rivals = heirs.slice(1).filter((x) => ageOf(w, x) >= 18 && !rulerOf(w, x));
  const ambition = rivals.reduce((s, x) => s + Math.max(0, x.war - 4.5) * 0.022, 0);
  const divide = r.government === 'khanate' ? 0.3 : 0;
  const risk = (0.015 + ambition + divide + (age < 15 ? 0.16 : 0)) * clamp(1.5 - r.stability / 62, 0.15, 1.5) * clamp(r.provinces.size / 9, 0.1, 1.5);
  if (r.provinces.size >= 5 && rng.chance(risk)) contest(w, r, first, rivals[0], [loss.id]);
}

/** A rival raises an army for the throne. */
export function contest(w: World, r: Realm, holder: Person, rival: Person | undefined, causes: number[]): void {
  if (r.provinces.size < 4 || r.claimantOf >= 0 || w.warsOf(r.id).some((x) => x.kind === 'civil')) return;
  const rng = w.rng(26, r.key);
  const far = [...r.provinces].filter((p) => p !== r.capital && w.occupier[p] < 0);
  const seat = rng.weighted(far, (p) => w.city[p] * (1 + w.unrest[p]) * (0.4 + w.distance(p, r.capital) / 120));
  if (seat === undefined) return;
  if (!rival) {
    rival = spawn(w, { key: mix(r.key, w.year, 4), place: seat, age: rng.int(24, 50), culture: w.culture[seat], realm: r.id });
    newHouse(w, rival, seat);
  }
  rival.roles.push({ kind: 'claimant', realm: r.id, from: w.year, to: NONE });
  const e = w.record('succession crisis', r.provinces.size > 15 ? 4 : 3, { person: holder.id, rival: rival.id, realm: r.id, province: seat, causes });
  r.last.succession = e.id;
  r.last.crisis = e.id;
  startCivilWar(w, r, rival, seat, e.id);
}
