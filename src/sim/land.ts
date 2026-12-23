import { bell, clamp, exp } from '../util/dmath.ts';
import { MinHeap } from '../util/heap.ts';
import { mix } from '../util/rng.ts';
import { has, INOCULATION, level } from './crafts.ts';
import { loseWorksAt } from './making.ts';
import { NONE, type World } from './world.ts';

/** Births, deaths, cities and the drift of people towards room. */
export function growPopulation(w: World): void {
  const { n, pop, city, growth, harvest, trade, owner, land } = w;
  for (let p = 0; p < n; p++) {
    const crafts = w.craftsAt(p);
    const wealth = Math.min(1, trade[p] / 30);
    const blessed = w.bounty[p] > w.year ? 1.6 : 1;
    const K = w.capacity(p, crafts) * (1 + 0.22 * wealth) * harvest[p] * blessed;
    const full = pop[p] / K;
    let g = full < 1 ? 0.0125 * (1 - full) : -Math.min(0.09, 0.16 * (full - 1));
    if (w.occupier[p] >= 0) g -= 0.012;
    growth[p] = g;
    pop[p] = Math.max(60, pop[p] * (1 + g));

    const realm = owner[p] >= 0 ? w.realms[owner[p]] : undefined;
    const skill = 0.75 + 0.09 * level(crafts, 'state') + 0.05 * level(crafts, 'mind');
    let target = pop[p] * (0.015 + 0.06 * Math.min(1, full) * (realm ? 1 : 0.3)) * skill + trade[p] * 950 * skill;
    if (realm && realm.capital === p) target = target * 1.5 + 0.02 * w.realmPop(realm);
    target = Math.min(target, pop[p] * 0.6);
    const before = city[p];
    city[p] += (target - before) * (target > before ? 0.032 : 0.045);
    for (const mark of [100000, 40000]) {
      if (before < mark && city[p] >= mark && w.citySamples.every((s) => s[p] < mark)) {
        w.record('city rises', mark === 100000 ? 3 : 2, { province: p, realm: owner[p], amount: mark });
      }
    }
  }
  if (w.year % 3 === 0) {
    for (let p = 0; p < n; p++) {
      for (const l of land[p].links) {
        if (l.sea && l.cost > 60) continue;
        const q = l.to;
        const pull = growth[q] - growth[p];
        if (pull <= 0.002) continue;
        const moving = Math.min(pop[p] * 0.01, pop[p] * pull * 0.4) * (1 - 0.6 * l.barrier);
        pop[p] -= moving;
        pop[q] += moving;
      }
    }
  }
  for (let p = 0; p < n; p++) w.immunity[p] *= 0.988;
}

/** Goods flow between the busiest towns along the cheapest roads and sea lanes. */
export function runTrade(w: World): void {
  const { land, n, city, trade } = w;
  const flow = new Float32Array(w.geo.paths.length);
  const through = new Float64Array(n);
  const hubs = Array.from({ length: n }, (_, p) => p)
    .map((p) => {
      const q = land[p];
      const pull = Math.sqrt(city[p] + 200) * (1 + 0.8 * q.harbour + (q.river >= 0 ? 0.35 : 0)) * (q.resource === 'grain' ? 0.9 : 1.15);
      return { p, pull };
    })
    .sort((a, b) => b.pull - a.pull || a.p - b.p)
    .slice(0, Math.min(46, Math.ceil(n / 7)));

  const dist = new Float64Array(n);
  const via = new Int32Array(n);
  const viaPath = new Int32Array(n);
  const heap = new MinHeap(n * 4);
  for (const hub of hubs) {
    dist.fill(Infinity);
    via.fill(-1);
    dist[hub.p] = 0;
    heap.push(hub.p, 0);
    const mine = w.craftsAt(hub.p);
    const sail = level(mine, 'sea');
    while (heap.size) {
      const p = heap.pop();
      if (heap.key > dist[p] || dist[p] > 150) continue;
      for (const l of land[p].links) {
        if (l.sea && l.cost > 30 + 55 * sail) continue;
        let c = l.sea ? l.cost * (0.62 - 0.08 * sail) + 5 : l.cost * (1 + 0.5 * l.barrier);
        const a = w.owner[p];
        const b = w.owner[l.to];
        if (a !== b) c += a >= 0 && b >= 0 && w.atWar(a, b) ? 60 : 5;
        const d = dist[p] + c;
        if (d < dist[l.to]) {
          dist[l.to] = d;
          via[l.to] = p;
          viaPath[l.to] = l.path;
          heap.push(l.to, d);
        }
      }
    }
    for (const other of hubs) {
      if (other.p <= hub.p || dist[other.p] > 150) continue;
      const variety = land[hub.p].resource === land[other.p].resource ? 0.55 : 1;
      const volume = (hub.pull * other.pull * variety * exp(-dist[other.p] / 55)) / 2600;
      for (let p = other.p; p !== hub.p; p = via[p]) {
        flow[viaPath[p]] += volume;
        through[p] += volume * (p === other.p ? 1 : 0.35);
      }
      through[hub.p] += volume;
    }
  }
  for (let p = 0; p < n; p++) trade[p] = 0.55 * trade[p] + 0.45 * through[p];
  w.routeSamples.push(flow);
}

const SICKNESS = [
  'the Grey Death', 'the Weeping Sickness', 'the Red Fever', 'the Sleeping Plague', 'the Black Cough', 'the Blue Shivers',
  'the Hollow Pox', 'the Long Fever', 'the White Flux', 'the Dancing Death', 'the Ash Sickness', 'the Quiet Plague',
];

export function startPlague(w: World, origin: number, causes: number[] = []): void {
  const rng = w.rng(61, origin);
  const used = new Set(w.plagues.map((p) => p.name));
  const fresh = SICKNESS.filter((s) => !used.has(s));
  const name = fresh.length ? rng.pick(fresh) : `${rng.pick(SICKNESS)} of ${w.year}`;
  const id = w.plagues.length;
  const e = w.record('plague', 4, { province: origin, realm: w.owner[origin], plague: id, causes });
  w.plagues.push({ id, name, start: w.year, end: NONE, origin, dead: 0, event: e.id, struck: new Map([[origin, w.year]]) });
  strike(w, id, origin);
}

function strike(w: World, id: number, p: number): void {
  const plague = w.plagues[id];
  const severity = 0.16 + 0.24 * w.rng(62, mix(plague.start, plague.origin)).next();
  const crafts = w.craftsAt(p);
  const share = severity * w.rng(63, p).range(0.6, 1.3) * (1 - w.immunity[p]) * (has(crafts, INOCULATION) ? 0.25 : 1);
  const dead = w.pop[p] * share;
  w.pop[p] -= dead;
  w.city[p] *= 1 - Math.min(0.75, share * 1.35);
  w.immunity[p] = 0.85;
  plague.dead += dead;
  const o = w.owner[p];
  if (o >= 0) {
    const r = w.realms[o];
    r.stability -= share * 26 / Math.max(1, Math.sqrt(r.provinces.size));
    r.last.plague = plague.event;
  }
}

function spreadPlagues(w: World): void {
  for (const plague of w.plagues) {
    if (plague.end !== NONE || plague.start === w.year) continue;
    let caught = 0;
    const fading = Math.min(1, 7 / (w.year - plague.start + 1));
    // Two rounds a year: a sickness outruns the seasons on busy roads.
    for (let round = 0; round < 2; round++) {
      const fresh = [...plague.struck].filter(([, y]) => y >= w.year - 1).map(([p]) => p);
      for (const p of fresh) {
        for (const l of w.land[p].links) {
          if (plague.struck.has(l.to) || (l.sea && w.trade[p] < 2 && w.trade[l.to] < 2)) continue;
          const risk = clamp(0.1 + 0.02 * Math.min(w.trade[p], w.trade[l.to]) + (l.sea ? 0 : 0.14) - 0.2 * l.barrier - 0.35 * w.immunity[l.to]);
          if (!w.rng(64, plague.start, round, p, l.to).chance(risk * fading * fading)) continue;
          plague.struck.set(l.to, w.year);
          strike(w, plague.id, l.to);
          caught++;
        }
      }
    }
    if (caught === 0 || w.year - plague.start > 11) {
      plague.end = w.year;
      const wide = plague.struck.size / w.n;
      w.events[plague.event].weight = wide > 0.3 ? 5 : wide > 0.08 ? 4 : 2;
      w.record('plague ends', wide > 0.08 ? 3 : 1, { province: plague.origin, plague: plague.id, amount: Math.round(plague.dead), causes: [plague.event] });
    }
  }
}

export function shakeEarth(w: World, p: number, causes: number[] = []): void {
  const loss = w.rng(65, p).range(0.25, 0.6);
  const dead = w.city[p] * loss * 0.6;
  const big = w.city[p] > 20000;
  w.pop[p] -= dead;
  w.city[p] *= 1 - loss;
  const o = w.owner[p];
  if (o >= 0) w.realms[o].stability -= w.realms[o].capital === p ? 12 : 4;
  const e = w.record('earthquake', big ? 3 : 2, { province: p, realm: o, amount: Math.round(dead), causes });
  loseWorksAt(w, p, 0.75, e.id);
}

/** Droughts, eruptions, earthquakes and sickness. */
export function runNature(w: World): void {
  const { land, n, harvest } = w;
  const rng = w.rng(60);
  if (rng.chance(0.045)) {
    const c = land[rng.int(0, n - 1)];
    w.droughts.push({ x: c.x, y: c.y, r: rng.range(45, 120), until: w.year + rng.int(1, 5), depth: rng.range(0.15, 0.42) });
  }
  if (rng.chance(0.0022)) {
    const p = rng.weighted(land, (q) => q.fault * q.fault * (0.2 + q.rugged))!.id;
    w.droughts.push({ x: 0, y: 0, r: 1e6, until: w.year + rng.int(2, 4), depth: rng.range(0.22, 0.36) });
    w.pop[p] *= 0.5;
    w.city[p] *= 0.2;
    const e = w.record('eruption', 5, { province: p, realm: w.owner[p] });
    loseWorksAt(w, p, 0.9, e.id);
    for (const r of w.activeRealms) w.realms[r].last.famine = e.id;
  }
  harvest.fill(1);
  for (const d of w.droughts) {
    if (d.until <= w.year) continue;
    for (let p = 0; p < n; p++) {
      const dx = land[p].x - d.x;
      const dy = land[p].y - d.y;
      const near = d.r > 1e5 ? 1 : bell(Math.sqrt(dx * dx + dy * dy) / d.r);
      // Irrigated river land rides out a dry spell better.
      harvest[p] *= 1 - d.depth * near * (land[p].river >= 0 ? 0.7 : 1);
    }
  }
  // One famine notice per realm and dry spell.
  for (const id of w.activeRealms) {
    const r = w.realms[id];
    let hungry = 0;
    let worst = NONE;
    let least = 1;
    for (const p of r.provinces) {
      if (harvest[p] >= 0.84 || w.growth[p] > -0.012) continue;
      hungry += w.pop[p];
      if (harvest[p] < least) {
        least = harvest[p];
        worst = p;
      }
    }
    if (worst === NONE || hungry < 0.3 * w.realmPop(r)) continue;
    r.stability -= 2.2;
    const last = r.last.famine !== undefined ? w.events[r.last.famine] : undefined;
    if (last && w.year - last.year < 12) continue;
    const e = w.record('famine', r.provinces.size > 7 ? 3 : 2, { province: worst, realm: id });
    r.last.famine = e.id;
    r.stability -= 5;
  }

  if (rng.chance(0.022)) {
    const q = rng.weighted(land, (l) => (l.fault > 0.35 ? l.fault * (w.city[l.id] + 500) : 0));
    if (q) shakeEarth(w, q.id);
  }
  if (rng.chance(0.012)) {
    const q = rng.weighted(land, (l) => (l.river >= 0 && l.elevation < 0.1 ? w.city[l.id] : 0));
    if (q && w.city[q.id] > 4000) {
      const dead = w.pop[q.id] * rng.range(0.02, 0.07);
      w.pop[q.id] -= dead;
      w.record('flood', 1, { province: q.id, realm: w.owner[q.id], amount: Math.round(dead) });
    }
  }

  spreadPlagues(w);
  const active = w.plagues.some((p) => p.end === NONE);
  const last = w.plagues.length ? w.plagues[w.plagues.length - 1].start : -200;
  if (!active && w.year > 60 && rng.chance(0.0035 + 0.00005 * Math.min(200, w.year - last))) {
    const q = rng.weighted(land, (l) => w.trade[l.id] * Math.sqrt(w.city[l.id]) * (1 - w.immunity[l.id]));
    if (q) startPlague(w, q.id);
  }
}
