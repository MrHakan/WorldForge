import { bell, clamp, log, smoothstep } from '../util/dmath.ts';
import { MinHeap } from '../util/heap.ts';
import { Rng } from '../util/rng.ts';
import type { Waters } from './hydrology.ts';
import type { Relief } from './terrain.ts';
import { NO_PROVINCE, type Biome, type Link, type Province, type Resource, type Size } from './types.ts';

const TARGET: Record<Size, number> = { small: 150, medium: 290, large: 520 };
const DX = [1, 1, 0, -1, -1, -1, 0, 1];
const DY = [0, 1, 1, 1, 0, -1, -1, -1];
const DL = [1, Math.SQRT2, 1, Math.SQRT2, 1, Math.SQRT2, 1, Math.SQRT2];

export function fertilityOf(temp: number, rain: number): number {
  const warmth = bell((temp - 17) / 13.5);
  const moisture = smoothstep(120, 850, rain) * (1 - 0.55 * smoothstep(1700, 3200, rain));
  return clamp(warmth * moisture);
}

function biomeOf(temp: number, rain: number, elevation: number, wet: number): Biome {
  if (temp < -7) return 'ice';
  if (temp < -1) return 'tundra';
  if (elevation > 0.4) return 'highland';
  if (temp < 5) return rain > 280 ? 'taiga' : 'tundra';
  if (rain < 190) return 'desert';
  if (wet > 0.5 && rain > 800 && elevation < 0.06) return 'wetland';
  if (temp < 18) return rain > 760 ? 'temperate forest' : rain > 480 ? 'grassland' : 'steppe';
  if (rain > 1500) return 'rainforest';
  if (temp > 22) return rain > 420 ? 'savanna' : 'desert';
  return rain > 900 ? 'temperate forest' : rain > 330 ? 'scrubland' : 'desert';
}

export interface Regions {
  provinces: Province[];
  raster: Uint16Array;
  paths: Float32Array[];
  /** Landmass number per cell, -1 at sea. */
  islandOf: Int32Array;
  islandCells: number[];
}

/**
 * Pick the best places to live, then let each spread over the land around it at the pace
 * of a traveller. Borders form where two spreads meet, which puts them on ridges and big
 * rivers, and the same search yields the roads between neighbours for free.
 */
export function buildProvinces(key: number, size: Size, relief: Relief, waters: Waters, temp: Float32Array, rain: Float32Array): Regions {
  const { w, h, height, land } = relief;
  const { discharge, lakes, coast } = waters;
  const dry = (i: number) => land[i] === 1 && lakes[i] === 0;

  const islandOf = new Int32Array(w * h).fill(-1);
  const islandCells: number[] = [];
  for (let s = 0; s < land.length; s++) {
    if (!land[s] || islandOf[s] >= 0) continue;
    const id = islandCells.length;
    const stack = [s];
    islandOf[s] = id;
    let count = 0;
    while (stack.length) {
      const i = stack.pop()!;
      count++;
      for (let d = 0; d < 8; d++) {
        const j = i + DX[d] + DY[d] * w;
        if (land[j] && islandOf[j] < 0) {
          islandOf[j] = id;
          stack.push(j);
        }
      }
    }
    islandCells.push(count);
  }

  // --- Score every cell as a place to found a town.
  const harbourAt = (i: number): number => {
    const x = i % w;
    const y = (i - x) / w;
    let sea = 0;
    let all = 0;
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        if (dx * dx + dy * dy > 17) continue;
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        all++;
        if (!land[ny * w + nx]) sea++;
      }
    }
    // Sheltered water beats an open shore or an exposed cape.
    return bell((sea / all - 0.36) / 0.2);
  };
  const cells: number[] = [];
  const score = new Float32Array(w * h);
  let landCount = 0;
  for (let i = 0; i < land.length; i++) {
    if (!dry(i)) continue;
    landCount++;
    const slope = Math.abs(height[i + 1] - height[i - 1]) + Math.abs(height[i + w] - height[i - w]);
    const fert = fertilityOf(temp[i], rain[i]);
    const riverside = clamp(log(1 + Math.max(discharge[i], discharge[i - 1], discharge[i + 1], discharge[i - w], discharge[i + w]) / 180) / 3.2);
    const shore = coast[i] > -2.2 ? harbourAt(i) : 0;
    score[i] = 0.1 + 0.55 * fert + 0.5 * riverside + 0.42 * shore + 0.12 * riverside * shore - 7 * slope - 0.35 * height[i];
    if (discharge[i] > 700) score[i] -= 0.08;
    if ((i & 1) === (Math.floor(i / w) & 1)) cells.push(i);
  }
  const jitter = (i: number) => new Rng(key, 32, i).next() * 0.16;
  const rank = new Float32Array(w * h);
  for (const i of cells) rank[i] = score[i] + jitter(i);
  cells.sort((a, b) => rank[b] - rank[a] || a - b);

  const spacing = Math.sqrt(landCount / (TARGET[size] * 3.1416)) * 1.18;
  const blocked = new Uint8Array(w * h);
  const seats: number[] = [];
  const settled = new Set<number>();
  const block = (i: number) => {
    const x0 = i % w;
    const y0 = (i - x0) / w;
    const r = spacing * clamp(1.75 - 1.05 * score[i], 0.8, 2);
    const R = Math.ceil(r);
    for (let dy = -R; dy <= R; dy++) {
      for (let dx = -R; dx <= R; dx++) {
        const nx = x0 + dx;
        const ny = y0 + dy;
        if (nx >= 0 && ny >= 0 && nx < w && ny < h && dx * dx + dy * dy <= r * r) blocked[ny * w + nx] = 1;
      }
    }
  };
  for (const i of cells) {
    if (blocked[i]) continue;
    if (islandCells[islandOf[i]] < 26) continue;
    seats.push(i);
    settled.add(islandOf[i]);
    block(i);
  }
  // Every island big enough to matter gets at least one seat.
  for (const i of cells) {
    if (settled.has(islandOf[i]) || islandCells[islandOf[i]] < 40) continue;
    seats.push(i);
    settled.add(islandOf[i]);
  }

  // --- Spread out over land.
  const owner = new Uint16Array(w * h).fill(NO_PROVINCE);
  const dist = new Float32Array(w * h).fill(Infinity);
  const parent = new Int32Array(w * h).fill(-1);
  const heap = new MinHeap(w * h);
  seats.forEach((s, p) => {
    owner[s] = p;
    dist[s] = 0;
    heap.push(s, 0);
  });
  const step = (i: number, j: number, len: number): number => {
    if (lakes[j]) return len * 2.6;
    const slope = Math.abs(height[j] - height[i]) / len;
    let c = len * (1 + 55 * slope + 2.2 * Math.max(0, height[j] - 0.12));
    if (discharge[j] > 500 && discharge[i] <= 500) c += 2.4;
    return c;
  };
  while (heap.size) {
    const i = heap.pop();
    if (heap.key > dist[i] + 1e-6) continue;
    for (let d = 0; d < 8; d++) {
      const j = i + DX[d] + DY[d] * w;
      if (!land[j]) continue;
      const nd = dist[i] + step(i, j, DL[d]);
      if (nd < dist[j] - 1e-6) {
        dist[j] = nd;
        owner[j] = owner[i];
        parent[j] = i;
        heap.push(j, nd);
      }
    }
  }

  // --- Neighbours, and the cheapest road over each shared border.
  const N = seats.length;
  type Meeting = { a: number; b: number; cost: number; i: number; j: number; length: number; ridge: number };
  const meetings = new Map<number, Meeting>();
  const paths: Float32Array[] = [];
  const meet = (map: Map<number, Meeting>, owners: Uint16Array, dists: Float32Array, i: number, j: number) => {
    let a = owners[i];
    let b = owners[j];
    if (a === b || a === NO_PROVINCE || b === NO_PROVINCE) return;
    if (a > b) [a, b, i, j] = [b, a, j, i];
    const cost = dists[i] + dists[j] + 1;
    const id = a * N + b;
    let m = map.get(id);
    if (!m) map.set(id, (m = { a, b, cost, i, j, length: 0, ridge: 0 }));
    else if (cost < m.cost) {
      m.cost = cost;
      m.i = i;
      m.j = j;
    }
    m.length++;
    m.ridge += clamp((height[i] - 0.14) * 3) + (discharge[i] > 500 || discharge[j] > 500 ? 0.45 : 0);
  };
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (!land[i]) continue;
      if (land[i + 1]) meet(meetings, owner, dist, i, i + 1);
      if (land[i + w]) meet(meetings, owner, dist, i, i + w);
    }
  }

  // --- Sea lanes: the same search again, over water, from each province's port.
  const port = new Int32Array(N).fill(-1);
  const portDist = new Float32Array(N).fill(Infinity);
  for (let i = w; i < w * (h - 1); i++) {
    if (!land[i]) continue;
    for (const j of [i - 1, i + 1, i - w, i + w]) {
      if (land[j]) continue;
      const p = owner[i];
      if (p !== NO_PROVINCE && dist[i] < portDist[p]) {
        portDist[p] = dist[i];
        port[p] = j;
      }
    }
  }
  const seaOwner = new Uint16Array(w * h).fill(NO_PROVINCE);
  const seaDist = new Float32Array(w * h).fill(Infinity);
  const seaParent = new Int32Array(w * h).fill(-1);
  heap.size = 0;
  for (let p = 0; p < N; p++) {
    if (port[p] < 0 || seaOwner[port[p]] !== NO_PROVINCE) continue;
    seaOwner[port[p]] = p;
    seaDist[port[p]] = 0;
    heap.push(port[p], 0);
  }
  while (heap.size) {
    const i = heap.pop();
    if (heap.key > seaDist[i] + 1e-6 || seaDist[i] > 130) continue;
    const x = i % w;
    const y = (i - x) / w;
    if (x < 2 || y < 2 || x > w - 3 || y > h - 3) continue;
    for (let d = 0; d < 8; d++) {
      const j = i + DX[d] + DY[d] * w;
      if (land[j]) continue;
      const nd = seaDist[i] + DL[d] * (coast[j] < 2.5 ? 1.9 : coast[j] < 14 ? 1 : 1.12);
      if (nd < seaDist[j] - 1e-6) {
        seaDist[j] = nd;
        seaOwner[j] = seaOwner[i];
        seaParent[j] = i;
        heap.push(j, nd);
      }
    }
  }
  const crossings = new Map<number, Meeting>();
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (land[i]) continue;
      if (!land[i + 1]) meet(crossings, seaOwner, seaDist, i, i + 1);
      if (!land[i + w]) meet(crossings, seaOwner, seaDist, i, i + w);
    }
  }

  const walk = (from: number, parents: Int32Array): number[] => {
    const out: number[] = [];
    for (let i = from; i >= 0; i = parents[i]) out.push(i);
    return out;
  };
  const addPath = (route: number[]): number => {
    let xs = route.map((i) => (i % w) + 0.5);
    let ys = route.map((i) => Math.floor(i / w) + 0.5);
    for (let pass = 0; pass < 4; pass++) {
      const smooth = (v: number[]) => v.map((q, i) => (i === 0 || i === v.length - 1 ? q : (v[i - 1] + 2 * q + v[i + 1]) / 4));
      xs = smooth(xs);
      ys = smooth(ys);
    }
    const flat: number[] = [];
    for (let k = 0; k < xs.length; k++) if (k % 2 === 0 || k === xs.length - 1) flat.push(xs[k], ys[k]);
    paths.push(Float32Array.from(flat));
    return paths.length - 1;
  };

  // --- Describe each province.
  const totals = Array.from({ length: N }, () => ({ n: 0, t: 0, r: 0, e: 0, s: 0, f: 0, wet: 0, shore: 0, fault: 0 }));
  for (let i = w; i < w * (h - 1); i++) {
    if (!dry(i) || owner[i] === NO_PROVINCE) continue;
    const t = totals[owner[i]];
    t.n++;
    t.t += temp[i];
    t.r += rain[i];
    t.e += height[i];
    t.s += Math.abs(height[i + 1] - height[i]) + Math.abs(height[i + w] - height[i]);
    t.f += fertilityOf(temp[i], rain[i]) * clamp(1.15 - 1.5 * height[i]) * (1 + 0.5 * clamp(log(1 + discharge[i] / 60) / 3));
    t.wet += discharge[i] > 45 ? 1 : 0;
    t.fault = Math.max(t.fault, relief.fault[i]);
    if (coast[i] > -1.2) t.shore++;
  }
  const provinces: Province[] = seats.map((s, id) => {
    const t = totals[id];
    const n = Math.max(1, t.n);
    const mean = { temp: t.t / n, rain: t.r / n, elevation: t.e / n };
    const river = Math.max(waters.riverAt[s], waters.riverAt[s + 1], waters.riverAt[s - 1], waters.riverAt[s + w], waters.riverAt[s - w]);
    const p: Province = {
      id,
      x: (s % w) + 0.5,
      y: Math.floor(s / w) + 0.5,
      area: n,
      biome: biomeOf(mean.temp, mean.rain, mean.elevation, (t.wet / n) * 3),
      ...mean,
      rugged: clamp((t.s / n) * 16),
      fertility: clamp(t.f / n),
      coastal: port[id] >= 0 && t.shore > 3,
      harbour: port[id] >= 0 ? clamp(harbourAt(s) * (portDist[id] < 6 ? 1 : 0.4)) : 0,
      river: river - 1,
      resource: 'grain',
      fault: t.fault,
      island: islandOf[s],
      links: [],
    };
    p.resource = resourceOf(p, new Rng(key, 33, id));
    return p;
  });

  const link = (m: Meeting, sea: boolean, path: number) => {
    const common = { sea, cost: m.cost, barrier: sea ? 0.6 : clamp(m.ridge / m.length), path };
    provinces[m.a].links.push({ to: m.b, ...common } satisfies Link);
    provinces[m.b].links.push({ to: m.a, ...common } satisfies Link);
  };
  for (const m of [...meetings.values()].sort((x, y) => x.a - y.a || x.b - y.b)) {
    if (m.length < 3) continue;
    link(m, false, addPath([...walk(m.i, parent).reverse(), ...walk(m.j, parent)]));
  }
  for (const m of [...crossings.values()].sort((x, y) => x.cost - y.cost || x.a - y.a || x.b - y.b)) {
    const a = provinces[m.a];
    if (m.cost > 230 || a.links.some((l) => l.to === m.b)) continue;
    link(m, true, addPath([...walk(m.i, seaParent).reverse(), ...walk(m.j, seaParent)]));
  }

  // --- Extend ownership over the shallows so that coastal borders draw cleanly.
  const raster = Uint16Array.from(owner);
  heap.size = 0;
  const reach = new Float32Array(w * h).fill(Infinity);
  for (let i = 0; i < raster.length; i++) {
    if (raster[i] === NO_PROVINCE) continue;
    reach[i] = 0;
    if (coast[i] > -2) heap.push(i, 0);
  }
  while (heap.size) {
    const i = heap.pop();
    if (heap.key > reach[i] || reach[i] > 12) continue;
    const x = i % w;
    const y = (i - x) / w;
    for (let d = 0; d < 8; d++) {
      const nx = x + DX[d];
      const ny = y + DY[d];
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const j = ny * w + nx;
      const nd = reach[i] + DL[d];
      if (nd < reach[j]) {
        reach[j] = nd;
        raster[j] = raster[i];
        heap.push(j, nd);
      }
    }
  }
  return { provinces, raster, paths, islandOf, islandCells };
}

function resourceOf(p: Province, rng: Rng): Resource {
  const b = p.biome;
  const hills = p.elevation > 0.16 || p.rugged > 0.4 ? 1 : 0;
  const forest = b === 'taiga' || b === 'temperate forest' || b === 'rainforest' ? 1 : 0;
  const open = b === 'steppe' || b === 'grassland' || b === 'savanna' ? 1 : 0;
  const cold = p.temp < 6 ? 1 : 0;
  const hot = p.temp > 20 ? 1 : 0;
  const mild = p.temp > 11 && p.temp < 21 ? 1 : 0;
  const table: [Resource, number][] = [
    ['grain', 5 * p.fertility * (1 - 0.6 * hills)],
    ['cattle', 1.5 * open + 0.5],
    ['fish', p.coastal ? 1.1 + 0.8 * cold : p.river >= 0 ? 0.3 : 0],
    ['timber', 1.8 * forest],
    ['furs', 2.2 * cold * (forest || b === 'tundra' ? 1 : 0.3)],
    ['salt', (p.coastal ? 0.5 : 0.1) + (b === 'desert' ? 1.1 : 0)],
    ['iron', 1.3 * hills + 0.15],
    ['copper', 0.9 * hills + 0.1],
    ['silver', 0.45 * hills],
    ['gold', 0.22 * hills + (b === 'desert' || b === 'savanna' ? 0.2 : 0.02)],
    ['marble', 0.5 * hills * (mild || hot ? 1 : 0.4)],
    ['gems', 0.18 * hills + 0.03 * hot],
    ['horses', 1.7 * (b === 'steppe' ? 1 : 0) + 0.7 * (b === 'grassland' ? 1 : 0)],
    ['wine', 1.5 * mild * (p.rain > 380 && p.rain < 1000 ? 1 : 0)],
    ['olives', 1.7 * (b === 'scrubland' ? 1 : 0)],
    ['amber', 0.5 * cold * (p.coastal ? 1 : 0)],
    ['spice', 0.95 * hot * (b === 'rainforest' ? 1 : 0.15)],
    ['silk', 0.35 * mild * forest],
    ['incense', 0.95 * hot * (b === 'desert' ? 1 : 0)],
    ['ivory', 0.7 * (b === 'savanna' ? 1 : 0)],
  ];
  return rng.weighted(table, (t) => t[1])![0];
}

