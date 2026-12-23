import { bell, clamp, cos, exp, hypot, pow, sin, smoothstep } from '../util/dmath.ts';
import { MinHeap } from '../util/heap.ts';
import { Rng } from '../util/rng.ts';
import { Noise } from './noise.ts';
import type { Climate, Shape } from './types.ts';

export const GRID_W = 768;
export const GRID_H = 480;
const ASPECT = GRID_W / GRID_H;

const DX = [1, 1, 0, -1, -1, -1, 0, 1];
const DY = [0, 1, 1, 1, 0, -1, -1, -1];
const DL = [1, Math.SQRT2, 1, Math.SQRT2, 1, Math.SQRT2, 1, Math.SQRT2];

export interface Relief {
  w: number;
  h: number;
  height: Float32Array;
  land: Uint8Array;
  fault: Float32Array;
}

const LAND_SHARE: Record<Shape, number> = { continent: 0.35, twins: 0.32, inland: 0.36, archipelago: 0.24 };

/** Broad landmasses for each world shape, as [x, y, radius, weight] in map-normalised space. */
function landmasses(shape: Shape, rng: Rng): number[][] {
  const blobs: number[][] = [];
  const blob = (x: number, y: number, r: number, w = 1) =>
    blobs.push([x + rng.range(-0.1, 0.1), y + rng.range(-0.1, 0.1), r * rng.range(0.85, 1.15), w]);
  /** Bites out of the coast, set around an oval about the middle of the map. */
  const gulfs = (n: number, r: number, reach: number) => {
    for (let i = 0; i < n; i++) {
      const a = 6.2832 * ((i + rng.range(0.1, 0.9)) / n);
      blob(cos(a) * reach * 1.35, sin(a) * reach, r * rng.range(0.7, 1.4), -1.1);
    }
  };
  const islets = (n: number) => {
    for (let i = 0; i < n; i++) {
      const a = 6.2832 * rng.next();
      blob(cos(a) * 1.18, sin(a) * 0.72, rng.range(0.06, 0.13), rng.range(0.7, 1.2));
    }
  };
  switch (shape) {
    case 'continent': {
      const tilt = rng.range(-0.3, 0.3);
      blob(-0.45, tilt, 0.6);
      blob(0.35, -tilt, 0.65);
      blob(rng.range(-0.3, 0.3), rng.range(-0.4, 0.4), 0.5);
      blob(rng.range(-1.1, 1.1), rng.chance(0.5) ? 0.6 : -0.6, 0.32, 0.8);
      gulfs(3, 0.24, 0.62);
      islets(5);
      break;
    }
    case 'twins': {
      const tilt = rng.range(-0.25, 0.25);
      blob(-0.92, tilt, 0.46);
      blob(-0.72, -tilt - 0.35, 0.4);
      blob(0.88, -tilt, 0.48);
      blob(0.76, tilt + 0.38, 0.38);
      blob(rng.range(-0.1, 0.1), rng.range(-0.5, 0.5), 0.2, 0.7);
      blob(0.02, 0, 0.42, -0.9);
      gulfs(3, 0.2, 0.8);
      islets(6);
      break;
    }
    case 'inland': {
      // A ring of coasts around a middle sea, open to the ocean on one side.
      const gap = rng.int(0, 7);
      const ring = [
        [0.98, 0], [0.72, 0.5], [0, 0.6], [-0.72, 0.5], [-0.98, 0], [-0.72, -0.5], [0, -0.6], [0.72, -0.5],
      ];
      ring.forEach(([x, y], i) => blob(x, y, rng.range(0.28, 0.4), i === gap ? 0.1 : rng.range(0.8, 1.15)));
      blob(0, 0, 0.42, -1.4);
      for (let i = 0; i < 4; i++) blob(rng.range(-0.5, 0.5), rng.range(-0.22, 0.22), 0.09, rng.range(0.8, 1.5));
      islets(3);
      break;
    }
    case 'archipelago': {
      // One seat per tile of a loose grid keeps the islands scattered instead of merging.
      for (let i = 0; i < 18; i++) {
        const x = ((i % 6) + rng.range(0.15, 0.85)) / 6;
        const y = (Math.floor(i / 6) + rng.range(0.15, 0.85)) / 3;
        blob((x - 0.5) * 2.7, (y - 0.5) * 1.6, rng.range(0.09, 0.25), rng.range(0.5, 1.15));
      }
      break;
    }
  }
  return blobs;
}

/** Routes water over a surface: every cell drains to the sea, filling hollows on the way. */
class Drainage {
  receiver: Int32Array;
  order: Int32Array;
  filled: Float32Array;
  private seen: Uint8Array;
  private heap: MinHeap;
  w: number;
  h: number;

  constructor(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.receiver = new Int32Array(w * h);
    this.order = new Int32Array(w * h);
    this.filled = new Float32Array(w * h);
    this.seen = new Uint8Array(w * h);
    this.heap = new MinHeap(w * h);
  }

  /** Priority flood. Returns the number of land cells, listed in `order` from mouth to source. */
  route(height: Float32Array, land: Uint8Array): number {
    const { w, h, receiver, order, filled, seen, heap } = this;
    seen.fill(0);
    heap.size = 0;
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        if (land[i]) continue;
        seen[i] = 1;
        filled[i] = 0;
        if (land[i - 1] || land[i + 1] || land[i - w] || land[i + w]) heap.push(i, 0);
      }
    }
    let n = 0;
    while (heap.size) {
      const i = heap.pop();
      const x = i % w;
      const y = (i - x) / w;
      if (land[i]) {
        order[n++] = i;
        // Prefer the steepest way down among already drained neighbours.
        let best = 0;
        for (let d = 0; d < 8; d++) {
          const j = i + DX[d] + DY[d] * w;
          if (!seen[j]) continue;
          const s = (filled[i] - filled[j]) / DL[d];
          if (s > best) {
            best = s;
            receiver[i] = j;
          }
        }
      }
      for (let d = 0; d < 8; d++) {
        const nx = x + DX[d];
        const ny = y + DY[d];
        if (nx < 1 || ny < 1 || nx >= w - 1 || ny >= h - 1) continue;
        const j = ny * w + nx;
        if (seen[j]) continue;
        seen[j] = 1;
        receiver[j] = i;
        filled[j] = Math.max(height[j], filled[i] + 1e-6);
        heap.push(j, filled[j]);
      }
    }
    return n;
  }

  /** Sum `source` downstream. */
  accumulate(n: number, source: Float32Array | null, out: Float32Array): void {
    const { order, receiver } = this;
    if (source) out.set(source);
    else out.fill(1);
    for (let k = n - 1; k >= 0; k--) out[receiver[order[k]]] += out[order[k]];
  }
}

/** One implicit step of stream-power erosion against tectonic uplift, then a little soil creep. */
function erode(flow: Drainage, height: Float32Array, land: Uint8Array, uplift: Float32Array, area: Float32Array, k: number, creep: number): void {
  const n = flow.route(height, land);
  flow.accumulate(n, null, area);
  const { order, receiver, w } = flow;
  for (let c = 0; c < n; c++) {
    const i = order[c];
    const r = receiver[i];
    const d = i - r;
    const len = d === 1 || d === -1 || d === w || d === -w ? 1 : Math.SQRT2;
    const f = (k * Math.sqrt(area[i])) / len;
    height[i] = (height[i] + uplift[i] + f * (land[r] ? height[r] : 0)) / (1 + f);
  }
  if (creep > 0) {
    for (let c = 0; c < n; c++) {
      const i = order[c];
      height[i] += creep * (height[i - 1] + height[i + 1] + height[i - w] + height[i + w] - 4 * height[i]);
    }
  }
}

function removeSpecks(land: Uint8Array, w: number, h: number, minimum: number, value: 0 | 1): void {
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  for (let s = 0; s < land.length; s++) {
    if (seen[s] || land[s] !== value) continue;
    const cells = [s];
    seen[s] = 1;
    stack.push(s);
    let edge = false;
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % w;
      const y = (i - x) / w;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) edge = true;
      for (let d = 0; d < 8; d += 2) {
        const nx = x + DX[d];
        const ny = y + DY[d];
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx;
        if (seen[j] || land[j] !== value) continue;
        seen[j] = 1;
        cells.push(j);
        stack.push(j);
      }
    }
    if (cells.length < minimum && !(edge && value === 0)) for (const i of cells) land[i] = value ? 0 : 1;
  }
}

/**
 * Raise a landscape from drifting plates and carve it with rivers.
 * `onStage` receives coarse snapshots, so the page can show the land being shaped.
 */
export function buildRelief(key: number, shape: Shape, onStage?: (height: Float32Array, land: Uint8Array, w: number, h: number, t: number) => void): Relief {
  const rng = new Rng(key, 1);
  const w = GRID_W / 2;
  const h = GRID_H / 2;
  const warp = new Noise(key, 2);
  const shapeNoise = new Noise(key, 3);
  const hills = new Noise(key, 4);
  const blobs = landmasses(shape, rng);

  // --- Continents: broad masses roughened at every scale, cut to a fixed share of land.
  const mass = new Float32Array(w * h);
  const rough = shape === 'archipelago' ? 0.95 : 0.72;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u0 = ((x + 0.5) / w - 0.5) * 2 * ASPECT;
      const v0 = ((y + 0.5) / h - 0.5) * 2;
      const u = u0 + 0.34 * warp.fbm(u0 * 1.4 + 5, v0 * 1.4, 4);
      const v = v0 + 0.34 * warp.fbm(u0 * 1.4, v0 * 1.4 + 9, 4);
      let m = 0;
      for (const [bx, by, r, weight] of blobs) m += weight * bell(hypot(u - bx, v - by) / r);
      m = Math.min(m, 1.05) + rough * shapeNoise.fbm(u0 * 1.9, v0 * 1.9, 7, 0.6);
      // Fade out towards the sheet's edge along a wandering oval, never a straight line.
      const oval = Math.sqrt(hypot((u0 * u0) / (ASPECT * ASPECT), v0 * v0)) + 0.2 * warp.fbm(u0 * 1.8 + 70, v0 * 1.8, 4);
      const rim = Math.max(Math.abs(u0) - (ASPECT - 0.14), Math.abs(v0) - 0.86) + 0.16 * warp.fbm(u0 * 2.6, v0 * 2.6 + 70, 4);
      mass[y * w + x] = m - 1.1 * smoothstep(0.74, 1.06, oval) - 3 * smoothstep(-0.08, 0.08, rim);
    }
  }
  const sorted = Float32Array.from(mass).sort();
  const level = sorted[Math.floor(sorted.length * (1 - LAND_SHARE[shape]))];
  const land = new Uint8Array(w * h);
  for (let i = 0; i < land.length; i++) land[i] = mass[i] > level ? 1 : 0;
  removeSpecks(land, w, h, 5, 1);
  removeSpecks(land, w, h, 40, 0);

  // --- Plates: mountains rise where two of them close on each other.
  const plates = Array.from({ length: 13 }, (_, i) => {
    const vx = rng.gauss();
    const vy = rng.gauss();
    const n = hypot(vx, vy) + 0.2;
    return { x: (((i % 5) + rng.next()) / 5 - 0.5) * 2 * ASPECT, y: ((Math.floor(i / 5) + rng.next()) / 3 - 0.5) * 2, vx: vx / n, vy: vy / n };
  });
  const uplift = new Float32Array(w * h);
  const fault = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const u0 = ((x + 0.5) / w - 0.5) * 2 * ASPECT;
      const v0 = ((y + 0.5) / h - 0.5) * 2;
      const u = u0 + 0.3 * warp.fbm(u0 * 1.1 + 31, v0 * 1.1, 4);
      const v = v0 + 0.3 * warp.fbm(u0 * 1.1, v0 * 1.1 + 47, 4);
      let a = 0;
      let b = 0;
      let da = 1e9;
      let db = 1e9;
      for (let p = 0; p < plates.length; p++) {
        const dx = u - plates[p].x;
        const dy = v - plates[p].y;
        const d = dx * dx + dy * dy;
        if (d < da) {
          db = da;
          b = a;
          da = d;
          a = p;
        } else if (d < db) {
          db = d;
          b = p;
        }
      }
      const A = plates[a];
      const B = plates[b];
      const gap = hypot(B.x - A.x, B.y - A.y) + 1e-6;
      const dist = (db - da) / (2 * gap);
      const closing = ((A.vx - B.vx) * (B.x - A.x) + (A.vy - B.vy) * (B.y - A.y)) / gap;
      const belt = 0.55 + 0.75 * (0.5 + 0.5 * hills.fbm(u0 * 2.4 + 80, v0 * 2.4, 3));
      const mountain = Math.max(0, closing) * bell(dist / (0.13 * belt)) * belt;
      fault[i] = clamp(Math.abs(closing) * bell(dist / 0.07));
      const inland = smoothstep(0, 0.3, mass[i] - level);
      const rolling = Math.max(0, 0.25 + hills.fbm(u0 * 2.1, v0 * 2.1, 4));
      // Worn stubs of older ranges, and enough unevenness that ridges branch instead of combing.
      const old = pow(1 - Math.abs(hills.fbm(u0 * 1.25 + 140, v0 * 1.25, 4)), 9);
      const uneven = clamp(1 + 1.5 * hills.fbm(u0 * 6.5, v0 * 6.5 + 60, 4), 0.15, 2.2);
      uplift[i] = land[i] ? (0.045 + 0.14 * rolling + 0.3 * old + mountain * (0.35 + 0.65 * inland)) * uneven * (0.25 + 0.75 * inland) : 0;
    }
  }

  // --- Rivers carve the uplift into ranges and valleys.
  const height = new Float32Array(w * h);
  for (let i = 0; i < height.length; i++) height[i] = land[i] ? uplift[i] * 4 + 0.02 * (1 + shapeNoise.at((i % w) * 0.31, Math.floor(i / w) * 0.31)) : 0;
  const flow = new Drainage(w, h);
  const area = new Float32Array(w * h);
  const ROUNDS = 46;
  for (let round = 0; round < ROUNDS; round++) {
    erode(flow, height, land, uplift, area, 0.075, 0.015);
    if (onStage && round % 5 === 0) onStage(normalised(height, land), land, w, h, round / ROUNDS);
  }

  // --- Double the resolution and carve the finer valleys.
  const W = GRID_W;
  const H = GRID_H;
  const fine = new Float32Array(W * H);
  const fineLand = new Uint8Array(W * H);
  const fineUplift = new Float32Array(W * H);
  const fineFault = new Float32Array(W * H);
  const sample = (src: Float32Array, x: number, y: number): number => {
    const x0 = clamp(Math.floor(x), 0, w - 2);
    const y0 = clamp(Math.floor(y), 0, h - 2);
    const fx = clamp(x - x0);
    const fy = clamp(y - y0);
    const i = y0 * w + x0;
    return (src[i] * (1 - fx) + src[i + 1] * fx) * (1 - fy) + (src[i + w] * (1 - fx) + src[i + w + 1] * fx) * fy;
  };
  const scale = normaliser(height, land);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const sx = (x + 0.5) / 2 - 0.5;
      const sy = (y + 0.5) / 2 - 0.5;
      const m = sample(mass, sx, sy) - level + 0.05 * shapeNoise.fbm(x * 0.09, y * 0.09, 3);
      fineLand[i] = m > 0 ? 1 : 0;
      fineFault[i] = sample(fault, sx, sy);
      const base = sample(height, sx, sy) * scale;
      fine[i] = fineLand[i] ? Math.max(0.003, base + (0.012 + 0.05 * base) * hills.fbm(x * 0.12, y * 0.12, 4)) : 0;
      fineUplift[i] = fineLand[i] ? sample(uplift, sx, sy) * scale * 0.22 : 0;
    }
  }
  removeSpecks(fineLand, W, H, 14, 1);
  removeSpecks(fineLand, W, H, 90, 0);
  const fineFlow = new Drainage(W, H);
  const fineArea = new Float32Array(W * H);
  for (let round = 0; round < 7; round++) erode(fineFlow, fine, fineLand, fineUplift, fineArea, 0.03, 0.03);

  // --- Let the sea rise a little, drowning the lowest valleys into bays and inlets.
  const top = normaliser(fine, fineLand);
  for (let i = 0; i < fine.length; i++) {
    if (!fineLand[i]) continue;
    fine[i] = fine[i] * top - 0.009;
    if (fine[i] <= 0) fineLand[i] = 0;
  }
  removeSpecks(fineLand, W, H, 16, 1);
  removeSpecks(fineLand, W, H, 60, 0);
  for (let i = 0; i < fine.length; i++) fine[i] = fineLand[i] ? Math.max(0.002, fine[i]) : 0;

  // --- Sagging basins, some of which will hold lakes.
  const basins = 7;
  for (let b = 0, tries = 0; b < basins && tries < 400; tries++) {
    const cx = rng.int(40, W - 40);
    const cy = rng.int(40, H - 40);
    const c = cy * W + cx;
    if (!fineLand[c] || fine[c] < 0.02 || fine[c] > 0.3) continue;
    const r = rng.range(5, 13);
    const squash = rng.range(0.5, 1);
    const R = Math.ceil(r * 2.4);
    let dry = true;
    for (let y = -R; y <= R && dry; y += 3) for (let x = -R; x <= R; x += 3) if (!fineLand[(cy + y) * W + cx + x]) dry = false;
    if (!dry) continue;
    for (let y = -R; y <= R; y++) {
      for (let x = -R; x <= R; x++) {
        const i = (cy + y) * W + cx + x;
        const wob = 1 + 0.5 * hills.fbm((cx + x) * 0.13, (cy + y) * 0.13, 2);
        fine[i] = Math.max(0.002, fine[i] - 0.045 * bell((hypot(x * squash, y) / r) * wob));
      }
    }
    b++;
  }
  return { w: W, h: H, height: fine, land: fineLand, fault: fineFault };
}

/** Scale factor that puts the high peaks near 1 without letting a single spike decide it. */
function normaliser(height: Float32Array, land: Uint8Array): number {
  const v: number[] = [];
  for (let i = 0; i < height.length; i += 3) if (land[i]) v.push(height[i]);
  v.sort((a, b) => a - b);
  return 0.86 / (v[Math.floor(v.length * 0.995)] || 1);
}

function normalised(height: Float32Array, land: Uint8Array): Float32Array {
  const s = normaliser(height, land);
  return height.map((v) => v * s);
}

/** Exact Euclidean distance to the nearest cell where `inside` differs (Felzenszwalb & Huttenlocher). */
export function distanceTo(target: (i: number) => boolean, w: number, h: number): Float32Array {
  const INF = 1e12;
  const f = new Float64Array(w * h);
  for (let i = 0; i < f.length; i++) f[i] = target(i) ? 0 : INF;
  const n = Math.max(w, h);
  const line = new Float64Array(n);
  const v = new Int32Array(n);
  const z = new Float64Array(n + 1);
  const pass = (start: number, step: number, count: number) => {
    for (let i = 0; i < count; i++) line[i] = f[start + i * step];
    let k = 0;
    v[0] = 0;
    z[0] = -INF;
    z[1] = INF;
    for (let q = 1; q < count; q++) {
      let s = (line[q] + q * q - (line[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (s <= z[k]) {
        k--;
        s = (line[q] + q * q - (line[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      }
      k++;
      v[k] = q;
      z[k] = s;
      z[k + 1] = INF;
    }
    k = 0;
    for (let q = 0; q < count; q++) {
      while (z[k + 1] < q) k++;
      const d = q - v[k];
      f[start + q * step] = d * d + line[v[k]];
    }
  };
  for (let x = 0; x < w; x++) pass(x, w, h);
  for (let y = 0; y < h; y++) pass(y * w, 1, w);
  const out = new Float32Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = Math.sqrt(f[i]);
  return out;
}

export function blur(src: Float32Array, w: number, h: number, passes: number): Float32Array {
  let a = Float32Array.from(src);
  let b = new Float32Array(src.length);
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        b[i] = (a[x > 0 ? i - 1 : i] + 2 * a[i] + a[x < w - 1 ? i + 1 : i]) / 4;
      }
    }
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        a[i] = (b[y > 0 ? i - w : i] + 2 * b[i] + b[y < h - 1 ? i + w : i]) / 4;
      }
    }
  }
  return a;
}

const LATITUDES: Record<Climate, [number, number]> = { cold: [66, 31], temperate: [62, 20], warm: [46, 2] };

/** Temperature from latitude and height; rain from winds that lose their moisture over mountains. */
export function buildClimate(key: number, climate: Climate, relief: Relief): { temp: Float32Array; rain: Float32Array } {
  const { w, h, height, land } = relief;
  const noise = new Noise(key, 21);
  const [north, south] = LATITUDES[climate];
  const temp = new Float32Array(w * h);
  const latitude = (y: number) => north + ((south - north) * y) / h;
  for (let y = 0; y < h; y++) {
    const lat = latitude(y);
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      temp[i] = 27.5 - 0.0084 * lat * lat - 26 * height[i] * land[i] + 2.2 * noise.fbm(x * 0.008, y * 0.008, 3);
    }
  }

  const smooth = blur(height.map((v, i) => (land[i] ? v : 0)), w, h, 3);
  const march = (dir: 1 | -1): Float32Array => {
    const out = new Float32Array(w * h);
    let hum = new Float32Array(h).fill(0.7);
    let next = new Float32Array(h);
    const from = dir === 1 ? 0 : w - 1;
    for (let c = 0; c < w; c++) {
      const x = from + dir * c;
      for (let y = 0; y < h; y++) {
        const i = y * w + x;
        const warm = clamp(0.35 + temp[i] / 34, 0.2, 1.1);
        let m = hum[y];
        if (!land[i]) m += (warm - m) * 0.045;
        else {
          const before = c === 0 ? smooth[i] : smooth[i - dir];
          const rise = Math.max(0, smooth[i] - before);
          const fall = m * Math.min(0.5, 0.0075 + rise * 2.6 + 0.012 * smooth[i]);
          out[i] = fall;
          m -= fall * 0.62;
        }
        next[y] = m;
      }
      for (let y = 0; y < h; y++) hum[y] = 0.36 * next[y] + 0.32 * (next[Math.max(0, y - 1)] + next[Math.min(h - 1, y + 1)]);
    }
    return out;
  };
  const westerly = march(1);
  const easterly = march(-1);
  let rain = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const lat = latitude(y) + 9 * noise.fbm(x * 0.006 + 90, y * 0.006, 3);
      const west = smoothstep(18, 40, lat) * (1 - 0.6 * smoothstep(60, 70, lat));
      // Dry belts sit under sinking air near 27°; the tropics are wet.
      const belt = 1 - 0.5 * bell((lat - 27) / 9) + 0.55 * smoothstep(18, 6, lat);
      rain[i] = (west * westerly[i] + (1 - west) * easterly[i] + 0.35 * Math.min(westerly[i], easterly[i])) * belt;
    }
  }
  rain = blur(rain, w, h, 9) as Float32Array<ArrayBuffer>;
  let sum = 0;
  let n = 0;
  for (let i = 0; i < rain.length; i++) if (land[i]) {
    sum += rain[i];
    n++;
  }
  const mean = sum / Math.max(1, n);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const r = (rain[i] / mean) * exp(0.38 * noise.fbm(x * 0.017 + 50, y * 0.017, 4));
      rain[i] = 900 * pow(r, 0.8);
    }
  }
  return { temp, rain };
}

export { Drainage };
