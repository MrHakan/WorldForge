import { log } from '../util/dmath.ts';
import { blur, distanceTo, Drainage, type Relief } from './terrain.ts';
import type { River } from './types.ts';

export interface Waters {
  /** Rain-weighted upstream area at each land cell. */
  discharge: Float32Array;
  /** Lake number + 1 for lake cells, else 0. */
  lakes: Uint16Array;
  lakeCells: number[][];
  rivers: River[];
  /** River index + 1 on river cells. */
  riverAt: Uint16Array;
  water: Float32Array;
  coast: Float32Array;
}

const RIVER_THRESHOLD = 130;

/** Find lakes, trace rivers from mouth to source, and give the sea floor some depth. */
export function buildWaters(relief: Relief, rain: Float32Array): Waters {
  const { w, h, height, land } = relief;
  const flow = new Drainage(w, h);
  let n = flow.route(height, land);

  // Hollows deep and wide enough become lakes; the rest silt up.
  const lakes = new Uint16Array(w * h);
  const lakeCells: number[][] = [];
  const wet = (i: number) => land[i] && flow.filled[i] - height[i] > 0.0022;
  const seen = new Uint8Array(w * h);
  for (let k = 0; k < n; k++) {
    const s = flow.order[k];
    if (seen[s] || !wet(s)) continue;
    const cells = [s];
    seen[s] = 1;
    for (let c = 0; c < cells.length; c++) {
      const i = cells[c];
      for (const j of [i - 1, i + 1, i - w, i + w]) {
        if (!seen[j] && wet(j)) {
          seen[j] = 1;
          cells.push(j);
        }
      }
    }
    if (cells.length >= 18) {
      lakeCells.push(cells);
      for (const i of cells) lakes[i] = lakeCells.length;
    }
  }
  for (let i = 0; i < height.length; i++) if (land[i] && !lakes[i]) height[i] = Math.max(height[i], flow.filled[i]);

  n = flow.route(height, land);
  const source = new Float32Array(w * h);
  for (let i = 0; i < source.length; i++) source[i] = land[i] ? rain[i] / 1000 : 0;
  const discharge = new Float32Array(w * h);
  flow.accumulate(n, source, discharge);

  const isRiver = (i: number) => land[i] === 1 && lakes[i] === 0 && discharge[i] > RIVER_THRESHOLD;
  const mainDonor = new Int32Array(w * h).fill(-1);
  for (let k = 0; k < n; k++) {
    const i = flow.order[k];
    if (!isRiver(i)) continue;
    const r = flow.receiver[i];
    if (isRiver(r) && (mainDonor[r] < 0 || discharge[i] > discharge[mainDonor[r]])) mainDonor[r] = i;
  }
  const rivers: River[] = [];
  const riverAt = new Uint16Array(w * h);
  for (let k = 0; k < n; k++) {
    const start = flow.order[k];
    if (!isRiver(start)) continue;
    const r = flow.receiver[start];
    if (isRiver(r) && mainDonor[r] === start) continue;
    const cells: number[] = [r];
    for (let i = start; i >= 0; i = mainDonor[i]) cells.push(i);
    if (cells.length < 7) continue;
    cells.reverse();
    rivers.push(trace(cells, discharge, w));
    for (const i of cells) if (!riverAt[i]) riverAt[i] = rivers.length;
  }

  // --- Water surface as a smooth signed field, so shores draw cleanly at any zoom.
  const mask = new Float32Array(w * h);
  for (let i = 0; i < mask.length; i++) mask[i] = land[i] && !lakes[i] ? 0 : 1;
  const water = blur(mask, w, h, 1);
  for (let i = 0; i < water.length; i++) water[i] -= 0.5;

  const toLand = distanceTo((i) => land[i] === 1, w, h);
  const toSea = distanceTo((i) => land[i] === 0, w, h);
  const coast = new Float32Array(w * h);
  for (let i = 0; i < coast.length; i++) {
    coast[i] = land[i] ? 0.5 - toSea[i] : toLand[i] - 0.5;
    if (!land[i]) {
      const d = toLand[i];
      const shelf = Math.min(1, d / 16);
      const deep = Math.min(1, Math.max(0, d - 12) / 70);
      height[i] = -(0.05 * shelf + 0.75 * deep * deep * (3 - 2 * deep));
    }
  }
  return { discharge, lakes, lakeCells, rivers, riverAt, water, coast };
}

function trace(cells: number[], discharge: Float32Array, w: number): River {
  let xs = cells.map((i) => (i % w) + 0.5);
  let ys = cells.map((i) => Math.floor(i / w) + 0.5);
  for (let pass = 0; pass < 3; pass++) {
    const smooth = (v: number[]) => v.map((p, i) => (i === 0 || i === v.length - 1 ? p : (v[i - 1] + 2 * p + v[i + 1]) / 4));
    xs = smooth(xs);
    ys = smooth(ys);
  }
  const points: number[] = [];
  const flow: number[] = [];
  let carried = 0;
  cells.forEach((cell, k) => {
    if (k % 2 && k !== cells.length - 1) return;
    points.push(xs[k], ys[k]);
    carried = Math.max(carried, log(1 + discharge[cell] / RIVER_THRESHOLD));
    flow.push(carried);
  });
  return { points: Float32Array.from(points), flow: Float32Array.from(flow), feature: -1 };
}
