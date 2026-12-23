import { clamp } from '../util/dmath.ts';
import { mix } from '../util/rng.ts';
import { loseWorksAt, plunder } from './making.ts';
import { ageOf, die, spawn } from './people.ts';
import { crown, endRealm, foundRealm, mergeRealm, nameRealm } from './realms.ts';
import type { Battle, Person, Realm, War, WarKind } from './types.ts';
import { NONE, type World } from './world.ts';

const ORDINAL = ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth', 'Ninth', 'Tenth'];

function nameWar(w: World, kind: WarKind, a: Realm, d: Realm, goal: number): string {
  const place = goal >= 0 ? w.cityName(goal) : d.name;
  const base: Record<WarKind, string> = {
    border: `War of ${place}`,
    reconquest: `War for ${place}`,
    claim: `War of the ${d.adjective} Succession`,
    holy: `Holy War for ${place}`,
    independence: `${d.adjective} Revolt`,
    civil: `${a.adjective} Civil War`,
    rivalry: `${a.adjective}–${d.adjective} War`,
    coalition: `War of the League against ${d.name}`,
    conquest: a.ruler >= 0 ? `Conquests of ${w.people[a.ruler].name}` : `Conquest of ${d.name}`,
  };
  const name = base[kind];
  const before = w.wars.filter((x) => x.name === name || x.name.endsWith(` ${name}`)).length;
  return before ? `${ORDINAL[Math.min(before, 9)]} ${name}` : name;
}

export function startWar(w: World, o: { kind: WarKind; attacker: Realm; defender: Realm; goal: number; causes: number[]; quiet?: boolean; faith?: number }): War {
  const { kind, attacker: a, defender: d, goal } = o;
  if (w.allied(a.id, d.id)) w.endAlliance(a.id, d.id);
  const war: War = {
    id: w.wars.length, key: mix(a.key, d.key, w.year), kind, name: nameWar(w, kind, a, d, goal), attackers: [a.id], defenders: [d.id], goal,
    faith: o.faith ?? NONE, start: w.year, end: NONE, outcome: null, score: 0, dead: 0, battles: [], cause: NONE, peace: NONE, ceded: [],
  };
  w.wars.push(war);
  w.activeWars.add(war.id);
  if (o.quiet) war.cause = o.causes[0] ?? NONE;
  else {
    const size = a.provinces.size + d.provinces.size;
    war.cause = w.record('war begins', kind === 'coalition' || kind === 'conquest' ? 4 : size > 26 ? 3 : 2, { war: war.id, realm: a.id, foe: d.id, province: goal >= 0 ? goal : d.capital, person: a.ruler, faith: war.faith >= 0 ? war.faith : undefined, causes: o.causes }).id;
  }
  w.feel(a.id, d.id, -40);
  if (kind === 'civil' || kind === 'independence') return war;
  const call = (side: number[], against: number[], chance: number) => {
    for (const ally of w.allies(side[0])) {
      const x = w.realms[ally];
      if (against.includes(ally) || side.includes(ally) || x.ended >= 0 || w.allied(ally, against[0]) || x.exhaustion > 0.4) continue;
      if (!w.rng(40, war.key, x.key).chance(chance)) continue;
      side.push(ally);
      w.record('joins war', 1, { war: war.id, realm: ally, foe: against[0], rival: undefined, province: x.capital, causes: [war.cause] });
    }
  };
  call(war.defenders, war.attackers, 0.75);
  call(war.attackers, war.defenders, 0.5);
  return war;
}

export function startCivilWar(w: World, r: Realm, rival: Person, seat: number, cause: number): void {
  const rng = w.rng(41, r.key);
  const region = [seat];
  const inside = new Set(region);
  const most = Math.max(1, Math.floor(r.provinces.size * rng.range(0.3, 0.55)));
  for (let i = 0; i < region.length; i++) {
    for (const l of w.land[region[i]].links) {
      if (region.length >= most) break;
      if (inside.has(l.to) || w.owner[l.to] !== r.id || l.to === r.capital || w.occupier[l.to] >= 0 || rng.chance(0.15)) continue;
      inside.add(l.to);
      region.push(l.to);
    }
  }
  const camp = foundRealm(w, { capital: seat, provinces: region, parent: r, claimantOf: r, leader: rival, culture: r.culture, faith: r.faith, government: r.government, how: 'usurpation' });
  camp.stability = 60;
  startWar(w, { kind: 'civil', attacker: r, defender: camp, goal: seat, causes: [cause], quiet: true });
}

/** Courts warm to each other, cool, ally and fall out. */
export function runDiplomacy(w: World): void {
  let total = 0;
  let top: Realm | undefined;
  for (const id of w.activeRealms) {
    const r = w.realms[id];
    total += r.strength;
    if (!top || r.strength > top.strength) top = r;
  }
  w.claims = w.claims.filter((c) => w.realms[c.realm].ended < 0 && w.realms[c.on].ended < 0 && w.year - w.events[c.event].year < 45);

  for (const id of [...w.activeRealms]) {
    const r = w.realms[id];
    if (r.ended >= 0 || r.claimantOf >= 0) continue;
    const near = w.neighbours(r, w.seaReach(r));
    const rng = w.rng(42, r.key);
    for (const [o, touch] of near) {
      const x = w.realms[o];
      if (o < id && near.size && w.neighbours(x, w.seaReach(x)).has(id)) continue;
      if (x.claimantOf >= 0) continue;
      const kin = r.culture === x.culture ? 14 : w.cultures[r.culture].language.family === w.cultures[x.culture].language.family ? 6 : 0;
      const creed = r.faith === x.faith ? 14 : w.faiths[r.faith].kind !== 'folk' && w.faiths[x.faith].kind !== 'folk' ? -20 : 0;
      const threat = top && (top === r || top === x) && top.strength > 0.25 * total ? -14 : 0;
      const base = kin + creed + threat - Math.min(16, touch * 1.4);
      const f = w.feeling(id, o);
      w.feel(id, o, (base - f) * 0.035 + w.rng(43, mix(r.key, x.key)).gauss() * 3.2);
      const now = w.feeling(id, o);
      if (w.allied(id, o)) {
        if (now < -8) w.endAlliance(id, o);
      } else if (now > 24 && !w.atWar(id, o) && w.allies(id).length < 3 && w.allies(o).length < 3 && w.rng(44, mix(r.key, x.key)).chance(0.06)) {
        const e = w.record('alliance', 2, { realm: id, foe: o, province: r.capital, causes: [r.last.marriage !== undefined && r.last.marriage === x.last.marriage ? r.last.marriage : NONE] });
        w.alliances.push({ a: id, b: o, from: w.year, to: NONE, event: e.id });
      }
    }

    // The smallest courts, hemmed in by a giant, sometimes choose terms over ruin.
    if (r.provinces.size <= 3 && w.year - r.founded > 12 && w.warsOf(id).length === 0) {
      const giant = [...near.keys()].map((o) => w.realms[o]).filter((x) => x.claimantOf < 0 && x.stability > 45 && x.provinces.size >= 9 && x.strength > 7 * r.strength).sort((a, b) => b.strength - a.strength)[0];
      if (giant && rng.chance(0.012 * (giant.culture === r.culture ? 2.5 : 1) * (giant.faith === r.faith ? 1.4 : 1))) {
        const e = w.record('submission', 2, { realm: giant.id, foe: id, province: r.capital, person: giant.ruler, causes: [r.last.defeat ?? NONE] });
        mergeRealm(w, r, giant, e.id);
        continue;
      }
    }

    if (r.exhaustion > 0.22 || r.levy < 0.8 || r.stability < 44 || w.warsOf(id).length > 0 || r.ruler < 0) continue;
    const ruler = w.people[r.ruler];
    if (ageOf(w, ruler) < 16) continue;
    const people = w.cultures[r.culture];
    const claims = w.claims.filter((c) => c.realm === id);
    const rate =
      0.045 * (0.45 + ruler.war / 9) * (people.traits.includes('martial') ? 1.35 : 1) * (r.government === 'khanate' ? 1.3 : r.government === 'republic' ? 0.65 : 1) *
      (ruler.conqueror ? 7 : 1) * (claims.length ? 3 : 1);
    if (!rng.chance(rate)) continue;

    const options: { x: Realm; s: number; kind: WarKind; goal: number; causes: number[]; faith?: number }[] = [];
    for (const [o] of near) {
      const x = w.realms[o];
      if (x.claimantOf >= 0 || w.allied(id, o) || (w.truce.get(w.pair(id, o)) ?? 0) > w.year) continue;
      let guard = x.strength / Math.sqrt(1 + w.warsOf(o).length);
      for (const ally of w.allies(o)) guard += w.realms[ally].strength * 0.45;
      // Courts misjudge each other, which is why wars are lost as well as won.
      const odds = (r.strength / (guard + 1)) * w.rng(48, mix(r.key, x.key)).range(0.65, 1.6);
      if (odds < (ruler.conqueror ? 0.75 : 1.05)) continue;
      const border = [...x.provinces].filter((p) => w.land[p].links.some((l) => w.owner[l.to] === id && (!l.sea || l.cost <= w.seaReach(r))));
      if (!border.length) continue;
      const lost = [...x.provinces].filter((p) => w.cores[p].has(id));
      const claim = claims.find((c) => c.on === o);
      const mine = w.faiths[r.faith];
      const theirs = w.faiths[x.faith];
      const richest = border.reduce((a, b) => (w.city[b] + w.pop[b] * 0.2 > w.city[a] + w.pop[a] * 0.2 ? b : a));
      const base = (1 + 2.5 / x.provinces.size) * Math.min(2.2, odds) * clamp(1 - w.feeling(id, o) / 55, 0.05, 2.6);
      if (claim) options.push({ x, s: base * 5, kind: 'claim', goal: x.capital, causes: [claim.event] });
      if (lost.length) {
        const goal = lost.reduce((a, b) => (w.city[b] > w.city[a] ? b : a));
        options.push({ x, s: base * 1.9, kind: 'reconquest', goal, causes: [w.takenBy[goal]] });
      }
      if (mine.kind !== 'folk' && r.faith !== x.faith) {
        const holy = w.owner[mine.holy] === o;
        const s = base * mine.zeal * (holy ? 5 : theirs.kind === 'folk' ? 0.7 : 1.5) * (people.traits.includes('devout') ? 1.8 : 1);
        const split = theirs.parent === mine.id || mine.parent === theirs.id ? theirs.born : -1;
        const root = w.events.findIndex((e) => (e.kind === 'schism' || e.kind === 'faith founded') && (e.faith === (split >= 0 ? theirs.id : mine.id)));
        options.push({ x, s, kind: 'holy', goal: holy ? mine.holy : richest, causes: [root, r.last.conversion ?? NONE], faith: mine.id });
      }
      if (ruler.conqueror) options.push({ x, s: base * 6, kind: 'conquest', goal: richest, causes: [r.last.victory ?? NONE] });
      else if (w.feeling(id, o) < -42) options.push({ x, s: base * 1.3, kind: 'rivalry', goal: richest, causes: [r.last.defeat ?? NONE, r.last.victory ?? NONE] });
      options.push({ x, s: base * 0.8, kind: 'border', goal: richest, causes: [] });
    }
    const c = rng.weighted(options, (x) => x.s);
    if (!c) continue;
    startWar(w, { kind: c.kind, attacker: r, defender: c.x, goal: c.goal, causes: c.causes, faith: c.faith });
    w.claims = w.claims.filter((x) => !(x.realm === id && x.on === c.x.id));
  }

  // The weak band together against the strong.
  if (top && top.strength > 0.3 * total && w.activeRealms.size > 5 && w.warsOf(top.id).length < 2) {
    const near = [...w.neighbours(top, w.seaReach(top) + 20).keys()]
      .map((o) => w.realms[o])
      .filter((x) => x.claimantOf < 0 && !w.allied(x.id, top.id) && w.warsOf(x.id).length === 0 && (w.truce.get(w.pair(x.id, top.id)) ?? 0) <= w.year)
      .sort((a, b) => b.strength - a.strength);
    const sum = near.reduce((s, x) => s + x.strength, 0);
    if (near.length >= 2 && sum > 0.45 * top.strength && w.rng(45).chance(0.045)) {
      const war = startWar(w, { kind: 'coalition', attacker: near[0], defender: top, goal: near[0].capital, causes: [top.last.empire ?? top.last.victory ?? NONE, top.last.victory ?? NONE] });
      for (const x of near.slice(1, 7)) if (!war.attackers.includes(x.id) && !war.defenders.includes(x.id)) war.attackers.push(x.id);
      war.goal = [...top.provinces].find((p) => p !== top.capital && w.land[p].links.some((l) => w.owner[l.to] === near[0].id)) ?? top.capital;
    }
  }
}

function commander(w: World, r: Realm): Person {
  const ruler = r.ruler >= 0 ? w.people[r.ruler] : undefined;
  if (ruler && ageOf(w, ruler) > 17 && ageOf(w, ruler) < 62 && (ruler.conqueror || (ruler.war > 5.5 && w.rng(46, r.key).chance(0.6)))) return ruler;
  const known = w.generals.get(r.id);
  if (known !== undefined && w.people[known].died < 0 && ageOf(w, w.people[known]) < 68) return w.people[known];
  const rng = w.rng(47, r.key);
  const g = spawn(w, { key: mix(r.key, w.year, 47), place: r.capital, age: rng.int(26, 50), culture: r.culture, faith: r.faith, role: 'commander', realm: r.id });
  g.war = clamp(g.war + 1.8, 0, 10);
  w.generals.set(r.id, g.id);
  return g;
}

interface Front {
  p: number;
  by: number;
  held: number;
  sea: boolean;
  barrier: number;
}

/** Places one side could attack next: enemy-held provinces touching its own. */
function fronts(w: World, ours: number[], theirs: number[]): Front[] {
  const out: Front[] = [];
  const seen = new Set<number>();
  for (const id of [...theirs, ...ours]) {
    for (const p of w.realms[id].provinces) {
      const held = w.control(p);
      if (seen.has(p) || !theirs.includes(held)) continue;
      let best: Front | undefined;
      for (const l of w.land[p].links) {
        const by = w.control(l.to);
        if (!ours.includes(by) || (l.sea && l.cost > w.seaReach(w.realms[by]) * 1.4)) continue;
        if (!best || (best.sea && !l.sea) || l.barrier < best.barrier) best = { p, by, held, sea: l.sea, barrier: l.barrier };
      }
      if (best) {
        seen.add(p);
        out.push(best);
      }
    }
  }
  return out;
}

export function runWars(w: World): void {
  for (const id of [...w.activeWars]) {
    const war = w.wars[id];
    const live = (x: number) => w.realms[x].ended < 0;
    war.attackers = war.attackers.filter((x, i) => i === 0 || live(x));
    war.defenders = war.defenders.filter((x, i) => i === 0 || live(x));
    if (!live(war.attackers[0]) || !live(war.defenders[0])) {
      war.end = w.year;
      war.outcome = live(war.attackers[0]) ? 'attackers' : live(war.defenders[0]) ? 'defenders' : 'stalemate';
      w.activeWars.delete(id);
      release(w, war);
      const camp = w.realms[war.defenders[0]];
      if (war.kind === 'civil' && live(camp.id)) {
        // The throne they were fighting over is gone. Whoever is left is the realm now.
        camp.claimantOf = NONE;
        const old = w.realms[war.attackers[0]];
        const e = w.record('survival', camp.provinces.size > 5 ? 3 : 2, { realm: camp.id, foe: old.heir >= 0 ? old.heir : undefined, person: camp.ruler, province: camp.capital, war: war.id, causes: [war.cause, old.last.defeat ?? NONE] });
        camp.last.founding = e.id;
      }
      continue;
    }
    if (war.start < w.year) campaign(w, war);
    // A ruler killed in the field can end a realm outright, by passing its crown to another.
    if (live(war.attackers[0]) && live(war.defenders[0])) settle(w, war);
  }
}

function might(w: World, side: number[]): number {
  let s = 0;
  side.forEach((x, i) => {
    const r = w.realms[x];
    // Rebels fight for their lives; allies do not.
    const zeal = i ? 0.6 : w.year - r.founded < 12 && r.parent >= 0 ? 1.7 : 1;
    s += (r.strength / Math.sqrt(Math.max(1, w.warsOf(x).length))) * zeal;
  });
  return s + 1;
}

function campaign(w: World, war: War): void {
  const rng = w.rng(50, war.key);
  const rounds = 1 + Number(rng.chance(0.4));
  for (let round = 0; round < rounds; round++) {
    if ([...war.attackers, ...war.defenders].some((x) => w.realms[x].ended >= 0)) return;
    const sa = might(w, war.attackers);
    const sd = might(w, war.defenders);
    const attackersMove = rng.chance(clamp(0.12 + (0.76 * sa) / (sa + sd) + (w.year - war.start === 1 ? 0.15 : 0)));
    const ours = attackersMove ? war.attackers : war.defenders;
    const theirs = attackersMove ? war.defenders : war.attackers;
    const options = fronts(w, ours, theirs);
    if (!options.length) return;
    const f = rng.weighted(options, (o) => {
      const home = ours.includes(w.owner[o.p]) ? 2.6 : 1;
      const goal = o.p === war.goal ? 3.5 : 1;
      const capital = w.realms[w.owner[o.p]].capital === o.p ? 0.9 : 1;
      return (home * goal * capital * (0.4 + w.city[o.p] / 30000) * (o.sea ? 0.35 : 1)) / (1 + o.barrier);
    })!;
    const siege = w.city[f.p] > 9000 && rng.chance(0.42);
    const A = w.realms[f.by];
    const D = w.realms[f.held];
    const ca = commander(w, A);
    const cd = commander(w, D);
    const land = w.land[f.p];
    const [mine, foe] = attackersMove ? [sa, sd] : [sd, sa];
    const atk = mine * rng.range(0.55, 1.45) * (0.8 + 0.04 * ca.war) * (ca.conqueror ? 1.25 : 1);
    const def = foe * rng.range(0.55, 1.45) * (0.8 + 0.04 * cd.war) * (1.12 + 0.3 * land.rugged + 0.25 * f.barrier + (f.sea ? 0.35 : 0) + (siege ? Math.min(0.5, w.city[f.p] / 160000) : 0));
    const won = atk > def;
    const engaged = Math.min(mine, foe * 1.6) * 0.55 + Math.min(foe, mine * 1.6) * 0.55;
    const dead = Math.round(Math.min(90000, engaged * rng.range(0.05, 0.19)));
    war.dead += dead;
    const drain = (r: Realm, share: number) => {
      r.levy = clamp(r.levy - ((dead * share) / (r.strength + 500)) * 0.75, 0.05, 1);
      r.exhaustion = clamp(r.exhaustion + 0.035 + ((dead * share) / (r.strength + 500)) * 0.22);
    };
    drain(A, won ? 0.38 : 0.62);
    drain(D, won ? 0.62 : 0.38);
    w.pop[f.p] = Math.max(60, w.pop[f.p] - dead * 0.4);

    const fatal = (won ? cd : ca).id;
    const slain = rng.chance(0.07);
    const large = dead > 9000 || slain || f.p === war.goal;
    const e = w.record(siege ? 'siege' : 'battle', dead > 32000 ? 3 : large ? 2 : 1, {
      war: war.id, province: f.p, realm: A.id, foe: D.id, person: ca.id, rival: cd.id, amount: dead, won, causes: [war.cause],
    });
    const battle: Battle = { year: w.year, province: f.p, attacker: A.id, defender: D.id, attackerCommander: ca.id, defenderCommander: cd.id, attackerWon: won, siege, dead, event: e.id };
    war.battles.push(battle);
    const winner = won ? A : D;
    const reign = winner.reigns[winner.reigns.length - 1];
    if (reign) reign.won++;
    // Deaths come last: losing a ruler can redraw the map.
    const bury = () => {
      if (slain) die(w, w.people[fatal], `fell at ${w.cityName(f.p)}`, [e.id]);
    };

    const swing = (6 + 12 * clamp(dead / 25000)) * (attackersMove === won ? 1 : -1);
    war.score += swing;
    if (!won) {
      bury();
      continue;
    }
    const taken = [f.p];
    const spill = rng.int(0, mine > foe * 1.5 ? 5 : 3) + (ca.conqueror ? 2 : 0);
    for (const l of land.links) {
      if (taken.length > spill) break;
      // Land the enemy holds from someone outside this war is not ours to take.
      const own = w.owner[l.to];
      if (!l.sea && theirs.includes(w.control(l.to)) && (theirs.includes(own) || ours.includes(own)) && w.realms[own].capital !== l.to) taken.push(l.to);
    }
    for (const p of taken) {
      if (ours.includes(w.owner[p])) w.setOccupier(p, NONE);
      else w.setOccupier(p, A.id);
    }
    if (w.realms[w.owner[f.p]].capital === f.p && !ours.includes(w.owner[f.p])) {
      const victim = w.realms[w.owner[f.p]];
      war.score += attackersMove ? 24 : -24;
      victim.stability -= 12;
      victim.exhaustion = clamp(victim.exhaustion + 0.18);
      if (rng.chance(0.45)) {
        const lost = w.city[f.p] * rng.range(0.2, 0.55);
        w.city[f.p] -= lost;
        w.pop[f.p] -= lost * 0.5;
        const s = w.record('sack', lost > 22000 ? 4 : lost > 4000 ? 3 : 1, { war: war.id, province: f.p, realm: A.id, foe: victim.id, person: ca.id, amount: Math.round(lost * 0.5), causes: [e.id] });
        victim.last.defeat = s.id;
        plunder(w, victim, A, s.id);
        loseWorksAt(w, f.p, 0.35, s.id);
      }
    }
    bury();
  }
}

/** Decide whether a war is over, and on whose terms. */
function settle(w: World, war: War): void {
  const a = w.realms[war.attackers[0]];
  const d = w.realms[war.defenders[0]];
  const years = w.year - war.start;
  if (years < 1) return;
  a.exhaustion = clamp(a.exhaustion + 0.022);
  d.exhaustion = clamp(d.exhaustion + 0.022);
  const crushed = (r: Realm, by: number[]): boolean => [...r.provinces].every((p) => by.includes(w.control(p)));
  const endA = crushed(a, war.defenders);
  const endD = crushed(d, war.attackers);
  const lead = Math.abs(war.score);
  const tired = Math.max(a.exhaustion, d.exhaustion);
  const chance = endA || endD ? 1 : clamp((lead - 16) / 75, 0, 0.7) + Math.max(0, years - 3) * 0.04 + Math.max(0, tired - 0.45) * 0.7;
  if (!w.rng(51, war.key).chance(chance)) return;
  const outcome = endD || (!endA && war.score > 13) ? 'attackers' : endA || war.score < -13 ? 'defenders' : 'stalemate';
  if (war.kind === 'civil') {
    if (outcome === 'stalemate' && years < 7) return;
    endCivilWar(w, war, a, d, outcome);
  } else makePeace(w, war, outcome);
}

function close(w: World, war: War, outcome: War['outcome']): void {
  war.end = w.year;
  war.outcome = outcome;
  w.activeWars.delete(war.id);
}

/** Occupying armies go home. */
function release(w: World, war: War): void {
  for (const [side, other] of [[war.attackers, war.defenders], [war.defenders, war.attackers]]) {
    for (const id of side) for (const p of w.realms[id].provinces) if (other.includes(w.occupier[p])) w.setOccupier(p, NONE);
  }
}

function endCivilWar(w: World, war: War, crownSide: Realm, camp: Realm, outcome: War['outcome']): void {
  const claimant = camp.ruler >= 0 ? w.people[camp.ruler] : undefined;
  const holder = crownSide.ruler >= 0 ? w.people[crownSide.ruler] : undefined;
  close(w, war, outcome);
  release(w, war);
  const cause = [war.battles.length ? war.battles[war.battles.length - 1].event : war.cause, war.cause];
  if (outcome === 'stalemate' && camp.provinces.size > 1) {
    camp.claimantOf = NONE;
    Object.assign(camp, nameRealm(w, camp.capital, w.culture[camp.capital], mix(camp.key, 12)));
    camp.culture = w.culture[camp.capital];
    const e = w.record('partition', 4, { realm: crownSide.id, foe: camp.id, war: war.id, person: holder?.id, rival: claimant?.id, province: camp.capital, causes: cause });
    war.peace = e.id;
    camp.last.founding = e.id;
    crownSide.last.crisis = e.id;
    w.truce.set(w.pair(crownSide.id, camp.id), w.year + 14);
    return;
  }
  const rebelWins = outcome === 'defenders' && claimant !== undefined;
  const e = w.record('civil war ends', crownSide.provinces.size + camp.provinces.size > 12 ? 3 : 2, {
    realm: crownSide.id, war: war.id, person: rebelWins ? claimant.id : holder?.id, rival: rebelWins ? holder?.id : claimant?.id, province: crownSide.capital, won: rebelWins, causes: cause,
  });
  war.peace = e.id;
  crownSide.last.crisis = e.id;
  mergeRealm(w, camp, crownSide, e.id);
  for (const p of crownSide.provinces) if (w.takenIn[p] === w.year) w.cores[p].set(crownSide.id, w.year);
  if (rebelWins) {
    crown(w, crownSide, claimant, 'usurpation', [e.id], true);
    if (holder && w.rng(52, war.key).chance(0.6)) die(w, holder, 'was executed', [e.id]);
  } else if (claimant && w.rng(52, war.key).chance(0.65)) die(w, claimant, 'was executed', [e.id]);
  crownSide.stability = Math.max(crownSide.stability, 46);
  crownSide.vigour = Math.min(1, crownSide.vigour + (rebelWins ? 0.35 : 0.15));
}

function makePeace(w: World, war: War, outcome: 'attackers' | 'defenders' | 'stalemate'): void {
  const a = w.realms[war.attackers[0]];
  const d = w.realms[war.defenders[0]];
  close(w, war, outcome);
  for (const x of war.attackers) for (const y of war.defenders) {
    w.truce.set(w.pair(x, y), w.year + (outcome === 'stalemate' ? 9 : 14));
    w.feel(x, y, -12);
  }
  const lastBattle = war.battles.length ? war.battles[war.battles.length - 1].event : NONE;
  const causes = [lastBattle, war.cause];
  if (outcome === 'stalemate') {
    release(w, war);
    war.peace = w.record('peace', 1, { war: war.id, realm: a.id, foe: d.id, province: d.capital, amount: 0, causes }).id;
    return;
  }
  const winners = outcome === 'attackers' ? war.attackers : war.defenders;
  const losers = outcome === 'attackers' ? war.defenders : war.attackers;
  const W = w.realms[winners[0]];
  const L = w.realms[losers[0]];
  const ruler = W.ruler >= 0 ? w.people[W.ruler] : undefined;
  const boost = ruler?.conqueror ? 9 : 0;

  // What changes hands: held land first, the war goal and old claims before the rest.
  const held: number[] = [];
  for (const id of losers) for (const p of w.realms[id].provinces) if (winners.includes(w.occupier[p])) held.push(p);
  if (outcome === 'attackers' && war.goal >= 0 && losers.includes(w.owner[war.goal]) && !held.includes(war.goal) && war.goal !== L.capital) held.push(war.goal);
  const rank = (p: number) => (p === war.goal ? 5 : 0) + (w.cores[p].has(W.id) ? 2 : 0) + (w.culture[p] === W.culture ? 1.4 : 0) + w.city[p] / 60000 - w.distance(p, W.capital) / 130 - (p === w.realms[w.owner[p]].capital ? 3 : 0);
  held.sort((x, y) => rank(y) - rank(x) || x - y);
  const all = [...L.provinces].every((p) => winners.includes(w.control(p)));
  const swallow = all && (L.provinces.size <= 6 + boost || war.kind === 'independence' || war.kind === 'claim');
  let quota = 1 + Math.floor(Math.abs(war.score) / 13) + boost;
  if (war.kind === 'independence') quota = outcome === 'attackers' ? L.provinces.size : 0;
  if (war.kind === 'claim') quota += 2;
  // Nobody bargains for land they cannot march to.
  const reachable = (p: number) => w.land[p].links.some((l) => winners.includes(w.owner[l.to]) && (!l.sea || l.cost < 30)) || w.cores[p].has(W.id);
  const take = swallow ? [...L.provinces] : held.filter((p) => p !== w.realms[w.owner[p]].capital && reachable(p)).slice(0, quota);
  if (war.kind === 'independence' && outcome === 'attackers' && take.length < L.provinces.size) take.push(...[...L.provinces].filter((p) => !take.includes(p)));

  const ends = take.filter((p) => w.owner[p] === L.id).length === L.provinces.size;
  const kind = ends ? 'annexation' : 'peace';
  const weight = ends ? (L.provinces.size > 7 || L.reigns.length > 8 ? 4 : 3) : take.length > 7 ? 4 : take.length > 3 ? 3 : 2;
  const e = w.record(kind, war.kind === 'independence' ? Math.min(weight, L.provinces.size > 5 ? 3 : 2) : weight, { war: war.id, realm: W.id, foe: L.id, province: take[0] ?? L.capital, amount: take.length, person: W.ruler, causes });
  war.peace = e.id;
  war.ceded = take;
  const got = W.reigns[W.reigns.length - 1];
  const gave = L.reigns[L.reigns.length - 1];
  for (const p of take) {
    const by = winners.includes(w.occupier[p]) ? w.occupier[p] : W.id;
    w.setOwner(p, by, e.id);
    w.unrest[p] = w.cores[p].has(by) ? 0.15 : w.culture[p] === w.realms[by].culture ? 0.32 : 0.55;
  }
  if (got) got.gained += take.length;
  if (gave) gave.lost += take.length;
  release(w, war);
  W.prestige += 4 + take.length * 1.6 + (ends ? 5 : 0);
  W.stability += 5;
  L.prestige *= 0.8;
  L.stability -= 9 + Math.min(10, take.length * 1.5);
  W.last.victory = e.id;
  L.last.defeat = e.id;
  if (ends || L.provinces.size === 0) {
    const fallen = L.ruler >= 0 ? w.people[L.ruler] : undefined;
    endRealm(w, L, W, e.id);
    if (fallen && w.rng(53, war.key).chance(0.4)) die(w, fallen, 'was killed when the realm fell', [e.id]);
  }
}
