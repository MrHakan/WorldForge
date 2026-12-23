import { clamp, exp } from '../util/dmath.ts';
import { chooseInk } from '../util/inks.ts';
import { mix, Rng } from '../util/rng.ts';
import { level } from './crafts.ts';
import { plunder } from './making.ts';
import { closeReign, contest, newHouse, spawn } from './people.ts';
import type { EventKind, Government, Person, Realm, Reign } from './types.ts';
import { startWar } from './war.ts';
import { NONE, type World } from './world.ts';

interface Founding {
  capital: number;
  provinces?: number[];
  parent?: Realm;
  culture?: number;
  faith?: number;
  government?: Government;
  leader?: Person;
  crafts?: number;
  /** Take up the name and claims of a fallen realm. */
  revive?: Realm;
  claimantOf?: Realm;
  how?: Reign['how'];
  event?: { kind: EventKind; weight: number; causes: number[] };
}

export function foundRealm(w: World, f: Founding): Realm {
  const { capital, parent, revive } = f;
  const id = w.realms.length;
  const key = mix(parent?.key ?? w.key, w.year, capital, f.claimantOf ? 1 : 0);
  const rng = new Rng(key, 1);
  const culture = f.culture ?? w.culture[capital];
  const people = w.cultures[culture];
  const q = w.land[capital];
  const government: Government =
    f.government ??
    (people.traits.includes('pastoral') && (q.biome === 'steppe' || q.biome === 'desert' || q.biome === 'savanna' || q.biome === 'grassland')
      ? 'khanate'
      : q.coastal && q.harbour > 0.35 && people.traits.includes('mercantile') && rng.chance(0.6)
        ? 'republic'
        : parent || w.year > 120
          ? 'kingdom'
          : 'chiefdom');

  const named = revive ?? f.claimantOf ?? nameRealm(w, capital, culture, key);
  const { name, adjective } = named;

  const near: number[] = [];
  const spread = new Set([capital, ...(f.provinces ?? [])]);
  for (const p of spread) for (const l of w.land[p].links) if (w.owner[l.to] >= 0) near.push(w.realms[w.owner[l.to]].color);
  if (parent) near.push(parent.color);
  const inUse = [...w.activeRealms].map((r) => w.realms[r].color);

  const realm: Realm = {
    id, key, name, adjective, government, governments: [{ from: w.year, is: government }], founded: w.year, ended: NONE, heir: NONE,
    culture, faith: f.faith ?? w.faith[capital], faiths: [], capital, capitals: [{ from: w.year, is: capital }],
    color: revive && !near.includes(revive.color) ? revive.color : chooseInk(near, inUse, () => rng.next()),
    parent: parent?.id ?? NONE, claimantOf: f.claimantOf?.id ?? NONE, ruler: NONE, reigns: [], provinces: new Set(),
    stability: 62, vigour: 1, exhaustion: 0, levy: 1, wealth: 0, prestige: parent ? 8 : 2, crafts: f.crafts ?? parent?.crafts ?? 0, strength: 0,
    since: w.popSamples.length, popSamples: [], sizeSamples: [], stabilitySamples: [], strengthSamples: [], last: {},
  };
  realm.faiths.push({ from: w.year, is: realm.faith });
  // A newcomer picks up what the neighbours know.
  if (!parent) {
    for (const l of q.links) if (w.owner[l.to] >= 0) realm.crafts |= w.realms[w.owner[l.to]].crafts & (rng.int(0, 0x7fffffff) | rng.int(0, 0x7fffffff));
  }
  w.realms.push(realm);
  w.activeRealms.add(id);

  let event = NONE;
  if (f.event) {
    event = w.record(f.event.kind, f.event.weight, { realm: id, foe: parent?.id, province: capital, culture, causes: f.event.causes }).id;
    realm.last.founding = event;
  }
  for (const p of new Set([capital, ...(f.provinces ?? [])])) {
    w.setOwner(p, id, event);
    w.unrest[p] = 0.1;
    w.cores[p].set(id, w.year);
  }
  let leader = f.leader;
  if (!leader) {
    leader = spawn(w, { key: mix(key, 4), place: capital, age: rng.int(24, 46), culture, faith: realm.faith });
    leader.war = clamp(leader.war + 1.5, 0, 10);
    leader.charm = clamp(leader.charm + 1.5, 0, 10);
  }
  if (leader.house < 0) newHouse(w, leader, capital);
  crown(w, realm, leader, f.how ?? 'founding', event >= 0 ? [event] : [], true);
  if (event >= 0) w.events[event].person = leader.id;
  muster(w, realm);
  return realm;
}

/** Realms are called after their people, their capital, or a new word altogether. */
export function nameRealm(w: World, capital: number, culture: number, key: number): { name: string; adjective: string } {
  const people = w.cultures[culture];
  const rng = new Rng(key, 11);
  const taken = new Set(w.realms.map((r) => r.name));
  const stems = rng.chance(0.55) ? [people.name, w.cityName(capital)] : [w.cityName(capital), people.name];
  for (const s of stems) {
    const name = people.language.land(s, mix(key, 2));
    if (!taken.has(name) && name.length <= 13) return { name, adjective: people.language.adjective(s, key) };
  }
  const coin = people.language.coin(key);
  return { name: people.language.land(coin, mix(key, 3)), adjective: people.language.adjective(coin, key) };
}

export function crown(w: World, r: Realm, p: Person, how: Reign['how'], causes: number[], quiet = false): void {
  closeReign(w, r);
  const numeral = r.reigns.filter((x) => w.people[x.person].name === p.name).length + 1;
  r.ruler = p.id;
  r.reigns.push({ person: p.id, from: w.year, to: NONE, numeral, how, gained: 0, lost: 0, won: 0, built: 0 });
  p.roles.push({ kind: 'ruler', realm: r.id, from: w.year, to: NONE, numeral });
  if (!quiet) w.record('ruler crowned', 1, { person: p.id, realm: r.id, province: r.capital, causes, note: how });
  for (const o of w.activeRealms) if (o !== r.id) {
    const f = w.feeling(r.id, o);
    if (f) w.opinion.set(w.pair(r.id, o), f * 0.75);
  }
}

/** Fold one realm into another without a fight. */
export function mergeRealm(w: World, from: Realm, into: Realm, event: number): void {
  for (const p of [...from.provinces]) w.setOwner(p, into.id, event);
  endRealm(w, from, into, event, true);
}

export function endRealm(w: World, r: Realm, by: Realm | undefined, event: number, peaceful = false): void {
  if (r.ended >= 0) return;
  r.ended = w.year;
  r.heir = by?.id ?? NONE;
  w.activeRealms.delete(r.id);
  closeReign(w, r);
  if (!peaceful) plunder(w, r, by, event);
  else for (const x of w.works) if (x.kind === 'treasure' && x.realm === r.id && by) {
    x.realm = by.id;
    x.holders.push({ from: w.year, realm: by.id, event });
  }
  for (const x of w.alliances) if (x.to < 0 && (x.a === r.id || x.b === r.id)) x.to = w.year;
  for (let p = 0; p < w.n; p++) if (w.occupier[p] === r.id) w.setOccupier(p, NONE);
  for (const i of [...w.activeWars]) {
    const war = w.wars[i];
    war.attackers = war.attackers.filter((x, k) => x !== r.id || k === 0);
    war.defenders = war.defenders.filter((x, k) => x !== r.id || k === 0);
  }
}

/** How many provinces this government can hold together. */
export function adminReach(w: World, r: Realm): number {
  const ruler = r.ruler >= 0 ? w.people[r.ruler] : undefined;
  const form: Record<Government, number> = { chiefdom: 0, kingdom: 4, empire: 12, republic: 2, theocracy: 3, khanate: 7 };
  const base = 7 + 3 * level(r.crafts, 'state') + form[r.government] + 1.1 * (ruler?.rule ?? 3);
  return base * (0.55 + 1.15 * r.vigour) + (ruler?.conqueror ? 34 : 0);
}

/** Fighting strength in men. */
export function muster(w: World, r: Realm): number {
  let men = 0;
  let horses = 0;
  let iron = 0;
  for (const p of r.provinces) {
    if (w.occupier[p] >= 0) continue;
    const loyal = (w.culture[p] === r.culture ? 1 : 0.6) * (1 - 0.5 * w.unrest[p]);
    men += (w.pop[p] + w.city[p]) * 0.013 * loyal;
    if (w.land[p].resource === 'horses') horses++;
    if (w.land[p].resource === 'iron') iron++;
  }
  const ruler = r.ruler >= 0 ? w.people[r.ruler] : undefined;
  const people = w.cultures[r.culture];
  r.strength =
    men * (1 + level(r.crafts, 'war')) * (0.5 + r.stability / 130) * (0.72 + 0.45 * r.vigour) * (0.35 + 0.65 * r.levy) *
    (0.8 + 0.04 * (ruler?.war ?? 3)) * (ruler?.conqueror ? 1.75 : 1) * (1 + 0.05 * Math.min(3, horses) + 0.05 * Math.min(3, iron)) *
    (people.traits.includes('martial') ? 1.15 : 1) * (r.government === 'khanate' ? 1.25 : 1) * (1 + Math.min(0.25, r.wealth / 1200));
  return r.strength;
}

/** New realms form where people crowd together beyond anyone's rule. */
export function formRealms(w: World): void {
  if (w.year < 3) return;
  for (let p = 0; p < w.n; p++) {
    if (w.owner[p] >= 0) continue;
    const q = w.land[p];
    let near = 0;
    let free = 0;
    for (const l of q.links) {
      if (w.owner[l.to] >= 0) near++;
      else free++;
    }
    const seat = (q.river >= 0 ? 1.7 : 1) * (0.7 + 0.8 * q.harbour) * clamp(w.pop[p] / 55000, 0.05, 1.7);
    const chance = 0.003 * seat * (near ? 0.2 : 1) * (free < 2 ? 0.3 : 1);
    if (!w.rng(30, p).chance(chance)) continue;
    const first = w.activeRealms.size === 0;
    foundRealm(w, { capital: p, event: { kind: 'realm founded', weight: first ? 5 : 2, causes: [] } });
  }
}

/** Settle and subdue unclaimed land next door. */
export function expandRealms(w: World): void {
  for (const id of w.activeRealms) {
    const r = w.realms[id];
    if (r.claimantOf >= 0 || r.stability < 35) continue;
    const slack = clamp(1.25 - r.provinces.size / (adminReach(w, r) * 1.05), 0.02, 1);
    const rng = w.rng(31, r.key);
    if (!rng.chance((0.3 + 0.12 * Math.min(3, w.year / 100)) * slack)) continue;
    const reach = w.seaReach(r);
    const options: { p: number; s: number }[] = [];
    for (const p of r.provinces) {
      for (const l of w.land[p].links) {
        if (w.owner[l.to] >= 0 || (l.sea && l.cost > reach)) continue;
        const kin = w.culture[l.to] === r.culture ? 1.8 : 1;
        const worth = (0.15 + w.land[l.to].fertility) * kin * (1 - 0.6 * l.barrier) * (l.sea ? 0.4 : 1);
        options.push({ p: l.to, s: (worth * 40) / (12 + l.cost + 0.25 * w.distance(l.to, r.capital)) });
      }
    }
    const best = rng.weighted(options, (o) => o.s * o.s);
    if (!best) continue;
    const e = w.record('realm expands', 1, { realm: id, province: best.p, culture: w.culture[best.p] });
    w.setOwner(best.p, id, e.id);
    w.unrest[best.p] = w.culture[best.p] === r.culture ? 0.15 : 0.45;
    w.pop[best.p] *= 0.97;
  }
}

/** Outposts cut off inside a neighbour's land are sooner or later bargained away. */
export function tidyBorders(w: World): void {
  for (let p = 0; p < w.n; p++) {
    const o = w.owner[p];
    if (o < 0 || w.occupier[p] >= 0 || w.realms[o].capital === p || w.realms[o].claimantOf >= 0) continue;
    const around = new Map<number, number>();
    let kin = false;
    for (const l of w.land[p].links) {
      const x = w.owner[l.to];
      if (l.sea && l.cost > 24) continue;
      if (x === o) kin = true;
      else if (x >= 0 && !l.sea) around.set(x, (around.get(x) ?? 0) + 1);
    }
    if (kin || !around.size || !w.rng(36, p).chance(0.028)) continue;
    const [to] = [...around].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
    if (w.atWar(o, to) || w.realms[to].claimantOf >= 0) continue;
    const e = w.record('realm expands', 1, { realm: to, foe: o, province: p, culture: w.culture[p] });
    w.setOwner(p, to, e.id);
    w.unrest[p] = w.culture[p] === w.realms[to].culture ? 0.15 : 0.4;
  }
}

/** Taxes, loyalty and everything that wears a government down. */
export function governRealms(w: World): void {
  const total = [...w.activeRealms].reduce((s, id) => s + w.realms[id].strength, 0);
  for (const id of [...w.activeRealms]) {
    const r = w.realms[id];
    if (r.ended >= 0) continue;
    if (r.provinces.size === 0) {
      endRealm(w, r, undefined, r.last.defeat ?? NONE);
      continue;
    }
    if (w.owner[r.capital] !== id) moveCapital(w, r);
    const ruler = r.ruler >= 0 ? w.people[r.ruler] : undefined;
    const reign = r.reigns[r.reigns.length - 1];
    const size = r.provinces.size;
    let kin = 0;
    let creed = 0;
    let people = 0;
    let trade = 0;
    let angry = 0;
    for (const p of r.provinces) {
      const weight = w.pop[p];
      people += weight;
      if (w.culture[p] === r.culture) kin += weight;
      if (w.faith[p] === r.faith) creed += weight;
      trade += w.trade[p];
      const held = w.year - w.takenIn[p];
      if (held > 45 && !w.cores[p].has(id)) w.cores[p].set(id, w.year);
      const target =
        0.12 + (w.culture[p] === r.culture ? 0 : 0.34) + (w.faith[p] === r.faith ? 0 : 0.17) + (w.cores[p].has(id) ? 0 : 0.28 * exp(-held / 24)) +
        0.24 * clamp(w.distance(p, r.capital) / 230) - 0.4 * (r.stability / 100 - 0.35);
      w.unrest[p] = clamp(w.unrest[p] + (target - w.unrest[p]) * 0.12);
      angry += w.unrest[p] * weight;
    }
    kin /= people;
    creed /= people;
    angry /= people;
    const reach = adminReach(w, r);
    const over = Math.max(0, size / reach - 1);
    const wars = w.warsOf(id).length;
    const target =
      47 + 14 * kin + 8 * creed + 2.1 * ((ruler?.rule ?? 3) - 5) + 1.2 * ((ruler?.charm ?? 3) - 5) + Math.min(9, (w.year - (reign?.from ?? w.year)) * 0.45) -
      48 * over + 26 * (r.vigour - 0.55) - 34 * r.exhaustion - 13 * angry + (r.government === 'republic' ? 5 : 0) + Math.min(6, r.prestige / 14);
    r.vigour = Math.max(0, r.vigour - 0.0046 - 0.00006 * size);
    r.stability = clamp(r.stability + (target - r.stability) * 0.1 + w.rng(32, r.key).gauss() * 1.4, 0, 100);
    r.exhaustion = clamp(r.exhaustion - (wars ? 0.006 : 0.05));
    r.levy = clamp(r.levy + (wars ? 0.045 : 0.09));
    r.wealth = r.wealth * 0.93 + (people / 1e6) * 6 + trade * 0.35 - wars * 5;
    r.prestige *= 0.994;
    muster(w, r);
    if (r.claimantOf >= 0) continue;

    const rng = w.rng(33, r.key);
    if (r.government === 'chiefdom' && size >= 5 && rng.chance(0.05)) setGovernment(w, r, 'kingdom');
    if (r.government === 'khanate' && w.year - r.founded > 140 && rng.chance(0.012)) setGovernment(w, r, 'kingdom');
    if (r.government !== 'empire' && r.government !== 'theocracy' && size >= 17 && r.strength > 0.11 * total && r.stability > 50 && rng.chance(0.05)) {
      setGovernment(w, r, 'empire');
      const e = w.record('empire proclaimed', 4, { realm: id, person: r.ruler, province: r.capital, causes: [r.last.victory ?? NONE, r.last.founding ?? NONE] });
      r.last.empire = e.id;
      r.prestige += 22;
    }
    if (r.government === 'empire' && size < 7) setGovernment(w, r, 'kingdom');

    if (r.stability < 24 && ruler && size > 1 && rng.chance(0.05)) {
      const causes = blame(w, r);
      const general = spawn(w, { key: mix(r.key, w.year, 6), place: r.capital, age: rng.int(30, 55), culture: r.culture, faith: r.faith, role: 'commander', realm: id });
      general.war = clamp(general.war + 2, 0, 10);
      newHouse(w, general, r.capital);
      const e = w.record('coup', 3, { realm: id, person: general.id, rival: ruler.id, province: r.capital, causes });
      if (r.government === 'republic') setGovernment(w, r, 'kingdom');
      r.last.crisis = e.id;
      crown(w, r, general, 'usurpation', [e.id], true);
      r.stability += 16;
      r.vigour = Math.min(1, r.vigour + 0.4);
      if (rng.chance(0.35)) contest(w, r, general, ruler, [e.id]);
      continue;
    }
    if (r.stability < 17 && size >= 9 && rng.chance(0.16)) {
      shatter(w, r);
      continue;
    }
    if (r.stability < 46 && size > 1 && rng.chance(((46 - r.stability) / 46) * 0.065 * (0.4 + size / 16))) {
      const seed = rng.weighted([...r.provinces], (p) => (p === r.capital || w.occupier[p] >= 0 || w.unrest[p] < 0.42 ? 0 : w.unrest[p] * w.unrest[p] * w.pop[p]));
      if (seed !== undefined) revolt(w, r, seed, blame(w, r));
    }
  }
}

/** The recent troubles that best explain a realm's weakness. */
export function blame(w: World, r: Realm): number[] {
  const { crisis, defeat, famine, plague, succession } = r.last;
  return [crisis, defeat, famine, plague, succession]
    .filter((e): e is number => e !== undefined && w.year - w.events[e].year < 28)
    .sort((a, b) => b - a)
    .slice(0, 2);
}

export function setGovernment(w: World, r: Realm, is: Government): void {
  r.government = is;
  r.governments.push({ from: w.year, is });
}

function moveCapital(w: World, r: Realm): void {
  let best = NONE;
  for (const p of r.provinces) if (best < 0 || w.city[p] > w.city[best]) best = p;
  r.capital = best;
  r.capitals.push({ from: w.year, is: best });
  w.record('capital moved', 1, { realm: r.id, province: best, causes: [r.last.defeat ?? NONE] });
}

/** Provinces rise together and break away, sometimes under the banner of a fallen realm. */
export function revolt(w: World, r: Realm, seed: number, causes: number[]): Realm {
  const people = w.culture[seed];
  const region = [seed];
  const inside = new Set(region);
  const most = Math.max(1, Math.floor(r.provinces.size * 0.45));
  for (let i = 0; i < region.length && region.length < most; i++) {
    for (const l of w.land[region[i]].links) {
      const p = l.to;
      if (inside.has(p) || w.owner[p] !== r.id || p === r.capital || w.occupier[p] >= 0 || region.length >= most) continue;
      if (w.unrest[p] < 0.34 || (w.culture[p] !== people && w.unrest[p] < 0.6)) continue;
      inside.add(p);
      region.push(p);
    }
  }
  let old: Realm | undefined;
  for (const id of w.cores[seed].keys()) {
    const x = w.realms[id];
    if (x.ended >= 0 && x.claimantOf < 0 && w.year - x.ended < 220 && x.ended - x.founded > 40 && x.culture === people && (!old || x.prestige > old.prestige)) old = x;
  }
  const conquest = w.takenBy[seed];
  const capital = region.reduce((a, b) => (w.city[b] > w.city[a] ? b : a));
  const holy = w.faiths[w.faith[capital]];
  const realm = foundRealm(w, {
    capital, provinces: region, parent: r, culture: people, revive: old, how: old ? 'restoration' : 'founding',
    government: holy.holy === capital && holy.kind !== 'folk' ? 'theocracy' : undefined,
    event: { kind: old ? 'restoration' : 'revolt', weight: region.length > 5 || old ? 3 : 2, causes: [conquest, ...causes] },
  });
  if (old) realm.parent = old.id;
  realm.stability = 70;
  const e = realm.last.founding!;
  r.last.crisis = e;
  r.stability += 5;
  startWar(w, { kind: 'independence', attacker: r, defender: realm, goal: capital, causes: [e], quiet: true });
  return realm;
}

/** An overstretched realm comes apart all at once. */
function shatter(w: World, r: Realm): void {
  const rng = w.rng(35, r.key);
  const size = r.provinces.size;
  const parts = clamp(Math.round(size / 9), 2, 6);
  const all = [...r.provinces];
  const seats = [r.capital];
  while (seats.length <= parts) {
    const next = rng.weighted(all, (p) => {
      let d = 1e9;
      for (const s of seats) d = Math.min(d, w.distance(p, s));
      return d < 18 ? 0 : d * d * Math.sqrt(w.city[p] + 100);
    });
    if (next === undefined) break;
    seats.push(next);
  }
  if (seats.length < 3) return;
  const share: number[][] = seats.map(() => []);
  for (const p of all) {
    let best = 0;
    let d = 1e9;
    seats.forEach((s, i) => {
      const x = w.distance(p, s) * (w.culture[p] === w.culture[s] ? 1 : 1.35) * (i === 0 ? 1.1 : 1);
      if (x < d) {
        d = x;
        best = i;
      }
    });
    share[best].push(p);
  }
  const e = w.record('collapse', size > 24 ? 5 : 4, { realm: r.id, province: r.capital, person: r.ruler, amount: seats.length - 1, causes: blame(w, r) });
  r.last.crisis = e.id;
  for (let i = 1; i < seats.length; i++) {
    const child = foundRealm(w, { capital: seats[i], provinces: share[i], parent: r, event: { kind: 'realm founded', weight: share[i].length > 5 ? 3 : 2, causes: [e.id] } });
    child.stability = 58;
    w.feel(child.id, r.id, -20);
  }
  r.stability = 42;
  r.vigour = Math.max(r.vigour, 0.5);
  // Often nothing is left at the centre worth calling by the old name.
  if (w.year - r.founded > 90 && rng.chance(0.55)) {
    const heir = foundRealm(w, { capital: r.capital, provinces: [...r.provinces], parent: r, event: { kind: 'realm founded', weight: 3, causes: [e.id] } });
    const fall = w.record('realm falls', r.reigns.length > 9 ? 5 : 4, { realm: r.id, foe: heir.id, province: heir.capital, person: r.ruler, amount: w.year - r.founded, causes: [e.id] });
    endRealm(w, r, heir, fall.id);
    return;
  }
  r.exhaustion *= 0.4;
  if (r.government === 'empire') setGovernment(w, r, 'kingdom');
}
