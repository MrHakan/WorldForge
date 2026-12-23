import { hypot } from '../util/dmath.ts';
import type { Waters } from './hydrology.ts';
import type { Regions } from './provinces.ts';
import { blur, type Relief } from './terrain.ts';
import { NO_PROVINCE, type Feature, type FeatureKind, type Province } from './types.ts';

/** Centre and long axis of a scatter of points. */
function axisOf(points: [number, number, number][]): { x: number; y: number; ax: number; ay: number; span: number } {
  let sw = 0;
  let mx = 0;
  let my = 0;
  for (const [x, y, k] of points) {
    sw += k;
    mx += x * k;
    my += y * k;
  }
  mx /= sw;
  my /= sw;
  let xx = 0;
  let xy = 0;
  let yy = 0;
  for (const [x, y, k] of points) {
    xx += k * (x - mx) * (x - mx);
    xy += k * (x - mx) * (y - my);
    yy += k * (y - my) * (y - my);
  }
  const d = Math.sqrt((xx - yy) * (xx - yy) + 4 * xy * xy);
  const major = (xx + yy + d) / 2;
  let ax = xy;
  let ay = major - xx;
  if (Math.abs(xy) < 1e-6) [ax, ay] = xx >= yy ? [1, 0] : [0, 1];
  const n = hypot(ax, ay) || 1;
  ax /= n;
  ay /= n;
  // Labels read left to right.
  if (ax < 0) {
    ax = -ax;
    ay = -ay;
  }
  return { x: mx, y: my, ax, ay, span: 1.9 * Math.sqrt(major / sw) };
}

/** Seas, lakes, rivers, ranges, woods, wastes and islands large enough to be named. */
export function buildFeatures(relief: Relief, waters: Waters, regions: Regions): Feature[] {
  const { w, h, height, land } = relief;
  const { provinces, raster } = regions;
  const out: Feature[] = [];
  const add = (kind: FeatureKind, shape: ReturnType<typeof axisOf>, size: number, touching: number[]): Feature => {
    const f: Feature = { id: out.length, kind, size, provinces: touching, ...shape };
    out.push(f);
    return f;
  };
  const touching = (cells: Iterable<number>): number[] => {
    const count = new Map<number, number>();
    for (const i of cells) if (raster[i] !== NO_PROVINCE) count.set(raster[i], (count.get(raster[i]) ?? 0) + 1);
    return [...count].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map((e) => e[0]);
  };
  const nearest = (x: number, y: number): number[] =>
    provinces
      .filter((p) => p.coastal)
      .map((p) => [p.id, hypot(p.x - x, p.y - y)] as const)
      .sort((a, b) => a[1] - b[1] || a[0] - b[0])
      .slice(0, 6)
      .map((e) => e[0]);

  // --- Rivers, longest and fullest first.
  waters.rivers
    .map((r, i) => ({ r, i, rank: r.points.length * r.flow[r.flow.length - 1] }))
    .filter((e) => e.r.points.length > 36)
    .sort((a, b) => b.rank - a.rank || a.i - b.i)
    .slice(0, 34)
    .forEach(({ r, rank }) => {
      const pts: [number, number, number][] = [];
      const cells: number[] = [];
      for (let k = 0; k < r.points.length; k += 2) {
        pts.push([r.points[k], r.points[k + 1], 1]);
        cells.push(Math.floor(r.points[k + 1]) * w + Math.floor(r.points[k]));
      }
      r.feature = add('river', axisOf(pts), rank, touching(cells)).id;
    });

  // --- Lakes.
  for (const cells of waters.lakeCells) {
    if (cells.length < 26) continue;
    const near = new Set<number>();
    for (const i of cells) for (const j of [i, i - 2, i + 2, i - 2 * w, i + 2 * w]) near.add(j);
    add('lake', axisOf(cells.map((i) => [i % w, Math.floor(i / w), 1])), cells.length, touching(near));
  }

  // --- Mountain ranges: connected high ground.
  const smooth = blur(height.map((v) => Math.max(0, v)), w, h, 6);
  const seen = new Uint8Array(w * h);
  for (let s = 0; s < smooth.length; s++) {
    if (seen[s] || !land[s] || smooth[s] < 0.3) continue;
    const cells = [s];
    seen[s] = 1;
    for (let c = 0; c < cells.length; c++) {
      const i = cells[c];
      for (const j of [i - 1, i + 1, i - w, i + w]) {
        if (!seen[j] && land[j] && smooth[j] >= 0.3) {
          seen[j] = 1;
          cells.push(j);
        }
      }
    }
    if (cells.length < 260) continue;
    // Long chains are named in stretches.
    const whole = axisOf(cells.map((i) => [i % w, Math.floor(i / w), smooth[i]]));
    const parts = Math.min(5, Math.max(1, Math.round(whole.span / 58)));
    for (let part = 0; part < parts; part++) {
      const lo = -whole.span + (2 * whole.span * part) / parts;
      const hi = lo + (2 * whole.span) / parts;
      const mine = cells.filter((i) => {
        const t = ((i % w) - whole.x) * whole.ax + (Math.floor(i / w) - whole.y) * whole.ay;
        return (part === 0 || t >= lo) && (part === parts - 1 || t < hi);
      });
      if (mine.length > 200) add('range', axisOf(mine.map((i) => [i % w, Math.floor(i / w), smooth[i]])), mine.length, touching(mine));
    }
  }

  // --- Seas and gulfs: the roomiest stretches of open water, well apart.
  const room = new Float32Array(w * h);
  const spots: number[] = [];
  for (let y = 6; y < h - 6; y += 3) {
    for (let x = 6; x < w - 6; x += 3) {
      const i = y * w + x;
      if (land[i]) continue;
      room[i] = Math.min(waters.coast[i], x * 0.55, (w - x) * 0.55, y, h - y);
      if (room[i] > 11) spots.push(i);
    }
  }
  spots.sort((a, b) => room[b] - room[a] || a - b);
  const taken: { x: number; y: number; r: number }[] = [];
  for (const i of spots) {
    if (taken.length >= 11) break;
    const x = i % w;
    const y = Math.floor(i / w);
    if (taken.some((t) => hypot(t.x - x, t.y - y) < 105 + t.r * 0.9)) continue;
    // How much of the horizon is land?
    let shut = 0;
    for (const [dx, dy] of [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]]) {
      for (let k = 1; k < 90; k++) {
        const nx = x + dx * k;
        const ny = y + dy * k;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) break;
        if (land[ny * w + nx]) {
          shut++;
          break;
        }
      }
    }
    if (shut < 2 && taken.length > 3) continue;
    taken.push({ x, y, r: room[i] });
    const kind = shut >= 5 && room[i] < 34 ? 'bay' : 'sea';
    add(kind, { x, y, ax: 1, ay: 0, span: room[i] * 1.25 }, room[i] * 20, nearest(x, y));
  }

  // --- Woods, wastes, plains and marshes: neighbouring provinces that share a landscape.
  const groups: [FeatureKind, (p: Province) => boolean, number][] = [
    ['forest', (p) => p.biome === 'taiga' || p.biome === 'temperate forest' || p.biome === 'rainforest', 4],
    ['desert', (p) => p.biome === 'desert' || p.biome === 'ice', 2],
    ['plain', (p) => p.biome === 'steppe' || p.biome === 'grassland' || p.biome === 'savanna', 4],
    ['marsh', (p) => p.biome === 'wetland', 1],
  ];
  for (const [kind, test, least] of groups) {
    const done = new Set<number>();
    for (const p of provinces) {
      if (done.has(p.id) || !test(p)) continue;
      const group = [p];
      done.add(p.id);
      // Cap the spread so that one label does not claim half a continent.
      for (let c = 0; c < group.length && group.length < 13; c++) {
        for (const l of group[c].links) {
          const q = provinces[l.to];
          if (l.sea || done.has(q.id) || !test(q) || q.biome !== p.biome || group.length >= 13) continue;
          done.add(q.id);
          group.push(q);
        }
      }
      if (group.length < least) continue;
      add(kind, axisOf(group.map((q) => [q.x, q.y, q.area])), group.reduce((s, q) => s + q.area, 0), group.map((q) => q.id));
    }
  }

  // --- Islands with a settlement or several, but not the mainland.
  const byIsland = new Map<number, Province[]>();
  for (const p of provinces) byIsland.set(p.island, [...(byIsland.get(p.island) ?? []), p]);
  for (const [island, list] of byIsland) {
    const cells = regions.islandCells[island];
    if (cells > 14000 || list.length > 16) continue;
    add('island', axisOf(list.map((q) => [q.x, q.y, q.area])), cells, list.map((q) => q.id));
  }
  return out;
}
