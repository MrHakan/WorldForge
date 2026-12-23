import { Rng } from '../util/rng.ts';

// Sixteen unit gradients, written out so no trigonometry is involved.
const D = 0.9238795325112867;
const E = 0.3826834323650898;
const S = 0.7071067811865476;
const GX = [1, D, S, E, 0, -E, -S, -D, -1, -D, -S, -E, 0, E, S, D];
const GY = [0, E, S, D, 1, D, S, E, 0, -E, -S, -D, -1, -D, -S, -E];

/** Seeded gradient noise in roughly [-1, 1]. */
export class Noise {
  private perm = new Uint8Array(512);

  constructor(...key: number[]) {
    const order = new Rng(...key).shuffle(Array.from({ length: 256 }, (_, i) => i));
    for (let i = 0; i < 512; i++) this.perm[i] = order[i & 255];
  }

  at(x: number, y: number): number {
    const p = this.perm;
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const fx = x - xi;
    const fy = y - yi;
    const X = xi & 255;
    const Y = yi & 255;
    const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
    const v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    const a = p[p[X] + Y] & 15;
    const b = p[p[X + 1] + Y] & 15;
    const c = p[p[X] + Y + 1] & 15;
    const d = p[p[X + 1] + Y + 1] & 15;
    const n00 = GX[a] * fx + GY[a] * fy;
    const n10 = GX[b] * (fx - 1) + GY[b] * fy;
    const n01 = GX[c] * fx + GY[c] * (fy - 1);
    const n11 = GX[d] * (fx - 1) + GY[d] * (fy - 1);
    const t = n00 + u * (n10 - n00);
    return 1.45 * (t + v * (n01 + u * (n11 - n01) - t));
  }

  fbm(x: number, y: number, octaves: number, gain = 0.5): number {
    let sum = 0;
    let amp = 1;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      sum += amp * this.at(x, y);
      norm += amp;
      amp *= gain;
      x = x * 2.03 + 17.17;
      y = y * 2.03 - 9.31;
    }
    return sum / norm;
  }
}
