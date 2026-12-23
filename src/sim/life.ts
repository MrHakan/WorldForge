import type { Concept, Language } from '../lang/language.ts';
import { mix, Rng } from '../util/rng.ts';
import { COINAGE, has, LAW, PAPER, STARS, VAULTS } from './crafts.ts';
import { ageOf, isMonarchy, spawn } from './people.ts';
import type { Realm } from './types.ts';
import { NONE, type World } from './world.ts';

/**
 * The smaller things that fill a chronicle: castles, comets, scandals, frost fairs.
 *
 * Everything here reads the world and writes only to the record. Nothing it does may touch
 * population, borders, stability or any name the rest of the simulation could draw, so
 * worlds that were already shared keep their history and only gain detail
 * (tests/determinism holds this to account).
 */
export function runLife(w: World): void {
  skies(w);
  for (const id of w.activeRealms) {
    const r = w.realms[id];
    if (r.claimantOf >= 0 || r.ruler < 0 || r.provinces.size === 0) continue;
    court(w, r);
    building(w, r);
  }
}

/** Once per place: the record itself remembers what has been built. */
const once = (w: World, what: string, p: number): boolean => {
  const k = `${what}:${p}`;
  if (w.marked.has(k)) return false;
  w.marked.add(k);
  return true;
};

/** One comet keeps its appointment for as long as the world lasts. */
export function cometOf(w: World): { first: number; period: number } {
  const rng = new Rng(w.key, 400);
  return { first: rng.int(12, 70), period: rng.int(63, 88) };
}

function skies(w: World): void {
  const { first, period } = cometOf(w);
  if (w.year >= first && (w.year - first) % period === 0) {
    let best = 0;
    for (let p = 1; p < w.n; p++) if (w.city[p] > w.city[best]) best = p;
    const before = w.events.findLast((e) => e.kind === 'comet');
    w.record('comet', 2, { province: best, realm: w.owner[best], amount: (w.year - first) / period, causes: [before?.id ?? NONE] });
  }
  const rng = w.rng(401);
  if (rng.chance(0.035)) {
    const q = rng.weighted(w.land, (l) => (l.temp > -4 && l.temp < 11 && l.river >= 0 && w.owner[l.id] >= 0 ? w.city[l.id] : 0));
    if (q) w.record('frost fair', 1, { province: q.id, realm: w.owner[q.id] });
  }
}

function court(w: World, r: Realm): void {
  const rng = w.rng(410, r.key);
  const ruler = w.people[r.ruler];
  const reign = r.reigns[r.reigns.length - 1];
  const years = w.year - reign.from;
  const wars = w.warsOf(r.id);
  const base = { realm: r.id, person: ruler.id, province: r.capital };

  if ((years === 40 || years === 50 || (years === 25 && r.prestige > 22)) && isMonarchy(r)) w.record('jubilee', years === 25 ? 1 : 2, { ...base, amount: years });

  if (has(r.crafts, LAW) && ruler.rule > 7 && years > 3 && rng.chance(0.05) && once(w, 'law', r.ruler)) w.record('law code', 2, base);

  if (years > 0 && ruler.charm < 5.5 && r.stability < 62 && rng.chance(0.0075)) {
    const last = [r.last.crisis, r.last.defeat, r.last.famine].filter((e): e is number => e !== undefined && w.year - w.events[e].year < 20);
    w.record('attempt', 2, { ...base, causes: last.slice(-1), amount: rng.int(0, 5) });
  }
  if (isMonarchy(r) && ageOf(w, ruler) > 18 && ageOf(w, ruler) < 66 && rng.chance(0.006)) w.record('scandal', 1, { ...base, amount: rng.int(0, 5) });

  if (isMonarchy(r) && !wars.length && r.stability > 55 && rng.chance(0.008)) {
    const known = w.generals.get(r.id);
    const champion = known !== undefined && w.people[known].died < 0 ? known : undefined;
    w.record('tournament', 1, { ...base, rival: champion, amount: rng.int(0, 4) });
  }

  const creed = w.faiths[r.faith];
  if (creed.kind !== 'folk' && !wars.length && ageOf(w, ruler) > 24 && rng.chance(0.007)) {
    const o = w.owner[creed.holy];
    if (o >= 0 && creed.holy !== r.capital && !w.atWar(o, r.id)) w.record('pilgrimage', o === r.id ? 1 : 2, { ...base, province: creed.holy, foe: o === r.id ? undefined : o, faith: r.faith, causes: [r.last.conversion ?? NONE] });
  }

  if (isMonarchy(r) && rng.chance(0.012)) {
    const father = ruler.father >= 0 ? w.people[ruler.father] : undefined;
    const kin = father?.children.map((c) => w.people[c]).find((s) => s.id !== ruler.id && s.died < 0 && ageOf(w, s) > 18 && s.war > 5.5);
    if (kin && once(w, 'feud', kin.id)) w.record('feud', 1, { ...base, rival: kin.id });
  }

  if (r.provinces.size >= 5 && rng.chance(0.005)) {
    const near = w.neighbours(r, 90);
    const far = [...w.activeRealms].map((i) => w.realms[i]).filter((x) => x.id !== r.id && x.claimantOf < 0 && !near.has(x.id) && x.prestige > 14 && !w.atWar(x.id, r.id));
    if (far.length) w.record('embassy', 1, { ...base, foe: rng.pick(far).id, amount: rng.int(0, 5) });
  }

  if (has(r.crafts, STARS) && w.land[r.capital].coastal && rng.chance(w.cultures[r.culture].traits.includes('seafaring') ? 0.011 : 0.0045)) {
    const captain = spawn(w, { key: mix(r.key, w.year, 420), place: r.capital, age: rng.int(24, 52), culture: r.culture, faith: r.faith, role: 'explorer', realm: r.id });
    const far = w.land.filter((q) => q.coastal && w.distance(q.id, r.capital) > 190);
    if (far.length) w.record('voyage', 2, { ...base, person: captain.id, rival: ruler.id, province: rng.pick(far).id, amount: rng.int(0, 4) });
  }
}

/** A name that no town already has, without reserving it. */
function unlike(tongue: Language, key: number, traits: Concept[], kinds: Concept[]): string {
  let name = '';
  for (let i = 0; i < 6; i++) {
    name = tongue.name(mix(key, i), traits, kinds).text;
    if (!tongue.taken(name)) break;
  }
  return name;
}

function building(w: World, r: Realm): void {
  const list = [...r.provinces];
  // One place in each realm gets looked at each year; more in the largest.
  const looks = 1 + Math.floor(list.length / 14);
  for (let k = 0; k < looks; k++) {
    const rng = w.rng(430, r.key, k);
    const p = list[Math.floor(rng.next() * list.length)];
    if (w.occupier[p] >= 0) continue;
    const q = w.land[p];
    const people = w.cultures[w.culture[p]].language;
    const base = { realm: r.id, province: p, person: r.ruler };

    const road = q.links.find((l) => !l.sea && l.barrier > 0.45) ?? q.links.find((l) => !l.sea && w.owner[l.to] >= 0 && w.owner[l.to] !== r.id);
    if (road && w.year > 25 && rng.chance(0.05) && once(w, 'castle', p)) {
      const { traits } = w.describe(q);
      w.record('castle built', 1, { ...base, amount: road.to, note: unlike(people, mix(p, 431), traits, ['fort', 'rock', 'gate', 'hill']), causes: [r.last.defeat ?? NONE] });
      continue;
    }
    const creed = w.faiths[w.faith[p]];
    if (creed.kind !== 'folk' && w.city[p] < 14000 && rng.chance(0.045) && once(w, 'monastery', p)) {
      w.record('monastery founded', 1, { ...base, faith: creed.id, note: unlike(people, mix(p, 432), ['god', 'light', 'old', 'white', 'high', 'garden'], ['temple', 'hearth', 'hill', 'garden', 'valley']) });
      continue;
    }
    if (q.river >= 0 && w.city[p] > 9000 && has(r.crafts, VAULTS) && rng.chance(0.2) && once(w, 'bridge', p)) {
      w.record('bridge built', 1, base);
      continue;
    }
    if (w.city[p] > 24000 && has(r.crafts, COINAGE) && rng.chance(0.14) && once(w, 'charter', p)) {
      w.record('charter', p === r.capital ? 1 : 2, { ...base, amount: rng.int(0, 3) });
      continue;
    }
    if (w.city[p] > 15000 && has(r.crafts, PAPER) && rng.chance(0.14) && once(w, 'school', p)) {
      w.record('school founded', 1, { ...base, amount: rng.int(0, 5) });
      continue;
    }
    if (w.unrest[p] > 0.46 && rng.chance(0.05)) {
      w.record('bandits', 1, { ...base, amount: rng.int(0, 4), causes: [w.takenBy[p]] });
      continue;
    }
    const state = w.faiths[r.faith];
    if (state.kind !== 'folk' && creed.kind !== 'folk' && creed.id !== state.id && rng.chance(0.07)) w.record('trial', 1, { ...base, faith: creed.id, amount: rng.int(0, 3) });
  }
}
