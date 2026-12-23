import type { Chronicle } from '../chronicle/chronicle.ts';
import { townLife, wallsOf, wardsFor, type Building } from '../chronicle/town-life.ts';
import { clamp, cos, hypot, sin } from '../util/dmath.ts';
import { Rng } from '../util/rng.ts';
import { area, centre, clip, escape, inset, path, toLine, voronoi, type Point, type Polygon } from './geometry.ts';

/** One unit is about four metres. */
const SPACING = 30;
const HALF = 640;

interface Lot {
  shape: Polygon;
  /** 0..1: lots with a low number are built on first and burn last. */
  rank: number;
  luck: number;
}

interface Ward {
  shape: Polygon;
  mid: Point;
  lots: Lot[];
}

/** The parts of a town that never change: the ground, the water, and where wards will go. */
interface Ground {
  /** In the order they are built on, from the market outwards. */
  wards: Ward[];
  fields: Polygon[];
  sea: Polygon;
  shore: Point[];
  river: Point[];
  riverWidth: number;
  roads: { line: Point[]; to: number }[];
}

const grounds = new Map<string, Ground>();

function split(shape: Polygon, rng: Rng, least: number, out: Lot[]): void {
  const size = area(shape);
  if (size < least * rng.range(1.2, 2.3) || shape.length < 3) {
    if (size > 9) out.push({ shape, rank: rng.next(), luck: rng.next() });
    return;
  }
  // Cut across the longest side, leaving an alley if the block is still large.
  let k = 0;
  let long = 0;
  for (let i = 0; i < shape.length; i++) {
    const [p, q] = [shape[i], shape[(i + 1) % shape.length]];
    const d = hypot(q[0] - p[0], q[1] - p[1]);
    if (d > long) {
      long = d;
      k = i;
    }
  }
  const [p, q] = [shape[k], shape[(k + 1) % shape.length]];
  const t = rng.range(0.38, 0.62);
  const lean = rng.range(-0.12, 0.12);
  let a = (q[0] - p[0]) / long;
  let b = (q[1] - p[1]) / long;
  [a, b] = [a - b * lean, b + a * lean];
  const c = a * (p[0] + (q[0] - p[0]) * t) + b * (p[1] + (q[1] - p[1]) * t);
  const gap = size > least * 7 ? 0.9 : 0.16;
  split(clip(shape, a, b, c - gap), rng, least, out);
  split(clip(shape, -a, -b, -c - gap), rng, least, out);
}

function groundOf(c: Chronicle, p: number): Ground {
  const { w } = c;
  const id = `${w.key}:${p}`;
  const known = grounds.get(id);
  if (known) return known;
  const { geo, land } = w;
  const q = land[p];
  const rng = new Rng(w.key, 200, p);

  // The sea lies where the sea lies: look around the real site.
  let sx = 0;
  let sy = 0;
  let wet = 0;
  for (let dy = -5; dy <= 5; dy++) {
    for (let dx = -5; dx <= 5; dx++) {
      const i = (Math.floor(q.y) + dy) * geo.w + Math.floor(q.x) + dx;
      if (geo.coast[i] > 0) {
        sx += dx;
        sy += dy;
        wet++;
      }
    }
  }
  const near = geo.coast[Math.floor(q.y) * geo.w + Math.floor(q.x)] > -2.6 && wet > 6;
  const shore: Point[] = [];
  let sea: Polygon = [];
  if (near) {
    const d = hypot(sx, sy) || 1;
    const [ux, uy] = [sx / d, sy / d];
    const away = 34 + rng.range(0, 14);
    const bay = q.harbour * 34;
    const [f1, f2] = [rng.range(0, 6), rng.range(0, 6)];
    for (let t = -HALF * 1.4; t <= HALF * 1.4; t += 9) {
      // A good harbour bites into the town; a poor one is a straight strand.
      const bite = away - bay * (1 / (1 + (t * t) / 2600)) + 9 * sin(t / 47 + f1) + 4 * sin(t / 17 + f2) + (t * t) / 5200;
      shore.push([ux * bite - uy * t, uy * bite + ux * t]);
    }
    sea = [...shore, [ux * HALF * 2 - uy * HALF * 1.4, uy * HALF * 2 + ux * HALF * 1.4], [ux * HALF * 2 + uy * HALF * 1.4, uy * HALF * 2 - ux * HALF * 1.4]];
  }
  const inSea = (pt: Point): boolean => within(pt, sea);

  // The river runs the way the real one does past this place.
  const river: Point[] = [];
  let riverWidth = 0;
  if (q.river >= 0) {
    const r = geo.rivers[q.river];
    let k = 0;
    let best = 1e9;
    for (let i = 0; i < r.flow.length; i++) {
      const d = hypot(r.points[i * 2] - q.x, r.points[i * 2 + 1] - q.y);
      if (d < best) {
        best = d;
        k = i;
      }
    }
    const a = Math.max(0, k - 2);
    const b = Math.min(r.flow.length - 1, k + 2);
    let dx = r.points[b * 2] - r.points[a * 2];
    let dy = r.points[b * 2 + 1] - r.points[a * 2 + 1];
    const n = hypot(dx, dy) || 1;
    dx /= n;
    dy /= n;
    riverWidth = 5 + 3.4 * Math.min(3.2, r.flow[k]);
    const side = (rng.chance(0.5) ? 1 : -1) * (riverWidth / 2 + 24);
    const f = rng.range(0, 6);
    for (let t = -HALF * 1.3; t <= HALF * 1.3; t += 14) {
      const wave = side + 15 * sin(t / 74 + f) + 5 * sin(t / 29 + f * 2);
      const pt: Point = [dx * t - dy * wave, dy * t + dx * wave];
      river.push(pt);
      if (t > 0 && inSea(pt)) break;
    }
  }
  const blocked = (pt: Point, slack: number): boolean => inSea(pt) || (river.length > 1 && toLine(pt, river) < riverWidth / 2 + slack);

  // Ward seats on a loose spiral, so that the town can grow for a thousand years without moving.
  const seats: Point[] = [];
  for (let i = 0; i < 330; i++) {
    const a = i * 2.399963 + rng.range(-0.22, 0.22);
    const r = SPACING * Math.sqrt(i + 0.3) * rng.range(0.93, 1.07);
    seats.push([cos(a) * r * 0.62, sin(a) * r * 0.62]);
  }
  const cells = voronoi(seats, HALF);
  const directions = land[p].links
    .filter((l) => !l.sea)
    .map((l) => ({ to: l.to, a: [land[l.to].x - q.x, land[l.to].y - q.y] as Point, cost: l.cost }))
    .sort((x, y) => x.cost - y.cost || x.to - y.to)
    .slice(0, 5);
  const roads = directions.map(({ to, a }) => {
    const n = hypot(a[0], a[1]) || 1;
    const [ux, uy] = [a[0] / n, a[1] / n];
    const bow = rng.range(-26, 26);
    const line: Point[] = [];
    for (let t = 0; t <= HALF * 1.2; t += 20) {
      const off = bow * sin(Math.min(1, t / 420) * 3.1416) + 4 * sin(t / 37 + bow);
      const pt: Point = [ux * t - uy * off, uy * t + ux * off];
      // A road that would run into the water simply is not one.
      if (inSea(pt)) break;
      line.push(pt);
    }
    return { line, to };
  }).filter((r) => r.line.length > 9);

  const wards: (Ward & { order: number })[] = [];
  const fields: Polygon[] = [];
  cells.forEach((cell, i) => {
    const mid = centre(cell);
    if (cell.length < 3 || inSea(mid)) return;
    const far = hypot(mid[0], mid[1]);
    const road = Math.min(...roads.map((r) => toLine(mid, r.line)), 200);
    const lots: Lot[] = [];
    const lotRng = new Rng(w.key, 201, p, i);
    const block = inset(cell, 1.5);
    if (i < 230 && block.length) split(block, lotRng, far < 60 ? 26 : 34, lots);
    const keep = lots.filter((l) => l.shape.every((pt) => !blocked(pt, 2.5)) && roads.every((r) => toLine(centre(l.shape), r.line) > 3.4));
    // Towns creep out along their roads before they fill the gaps, and cross water late.
    const over = river.length > 1 && crosses([0, 0], mid, river) ? 34 : 0;
    wards.push({ shape: cell, mid, lots: keep, order: far + road * 0.22 + over + lotRng.range(-9, 9) });
    if (far > 40) fields.push(cell);
  });
  wards.sort((a, b) => a.order - b.order);
  const ground = { wards, fields, sea, shore, river, riverWidth, roads };
  if (grounds.size > 24) grounds.delete(grounds.keys().next().value!);
  grounds.set(id, ground);
  return ground;
}

function within(pt: Point, poly: Polygon): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [a, b] = [poly[i], poly[j]];
    if (a[1] > pt[1] !== b[1] > pt[1] && pt[0] < ((b[0] - a[0]) * (pt[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

function crosses(a: Point, b: Point, line: Point[]): boolean {
  const turn = (p: Point, q: Point, r: Point) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  for (let i = 1; i < line.length; i++) {
    const [c, d] = [line[i - 1], line[i]];
    if (turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0) return true;
  }
  return false;
}

/** The outline of a set of wards, as closed loops. */
export function outline(shapes: Polygon[]): Point[][] {
  const key = (p: Point) => `${Math.round(p[0] * 20)},${Math.round(p[1] * 20)}`;
  const edges = new Map<string, [Point, Point]>();
  for (const s of shapes) {
    const turned = signed(s) < 0 ? [...s].reverse() : s;
    for (let i = 0; i < turned.length; i++) {
      const [a, b] = [turned[i], turned[(i + 1) % turned.length]];
      const [ka, kb] = [key(a), key(b)];
      if (ka === kb) continue;
      // Shared edges run both ways and cancel out.
      if (!edges.delete(`${kb}|${ka}`)) edges.set(`${ka}|${kb}`, [a, b]);
    }
  }
  const next = new Map<string, [Point, Point][]>();
  for (const e of edges.values()) next.set(key(e[0]), [...(next.get(key(e[0])) ?? []), e]);
  const loops: Point[][] = [];
  for (const start of edges.values()) {
    const from = next.get(key(start[0]));
    if (!from?.includes(start)) continue;
    const loop: Point[] = [];
    let e: [Point, Point] | undefined = start;
    while (e) {
      const list: [Point, Point][] = next.get(key(e[0]))!;
      list.splice(list.indexOf(e), 1);
      loop.push(e[0]);
      e = next.get(key(e[1]))?.[0];
    }
    if (loop.length > 5) loops.push(loop);
  }
  return loops.sort((a, b) => b.length - a.length);
}

/** Fill the small notches in a loop: nobody builds a wall around a missing corner. */
function straighten(loop: Point[]): Point[] {
  const out = [...loop];
  const way = signed(out) < 0 ? -1 : 1;
  for (let pass = 0; pass < 40; pass++) {
    let best = -1;
    let least = 520;
    for (let i = 0; i < out.length && out.length > 7; i++) {
      const [a, b, c] = [out[(i + out.length - 1) % out.length], out[i], out[(i + 1) % out.length]];
      const turn = ((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])) * way;
      if (turn < 0 && -turn / 2 < least) {
        least = -turn / 2;
        best = i;
      }
    }
    if (best < 0) break;
    out.splice(best, 1);
  }
  return out;
}

const signed = (poly: Polygon): number => poly.reduce((s, [x, y], i) => s + x * poly[(i + 1) % poly.length][1] - poly[(i + 1) % poly.length][0] * y, 0);

export interface TownPlan {
  svg: string;
  /** Half-width of the built-up area at its greatest so far: the frame does not jump as years pass. */
  reach: number;
  notes: string[];
}

const INK = '#14293a';

/** Draw the town as it stood in a year. */
export function drawTown(c: Chronicle, p: number, year: number): TownPlan {
  const { w } = c;
  const g = groundOf(c, p);
  const q = w.land[p];
  const people = c.cityAt(p, year);
  const n = Math.min(g.wards.length, wardsFor(people));
  const built = g.wards.slice(0, n);
  let peak = 0;
  for (const s of w.citySamples) peak = Math.max(peak, s[p]);
  let reach = 60;
  for (const x of g.wards.slice(0, wardsFor(peak))) reach = Math.max(reach, hypot(x.mid[0], x.mid[1]) + 26);

  const notes: string[] = [];

  // Sackings and earthquakes leave burnt lots that take a generation to fill again.
  let harm = 0;
  for (const e of c.eventsOf({ kind: 'province', id: p })) {
    if ((e.kind !== 'sack' && e.kind !== 'earthquake') || e.year > year || year - e.year > 34) continue;
    harm = Math.max(harm, (e.kind === 'sack' ? 0.62 : 0.5) * (1 - (year - e.year) / 35));
    notes.push(e.kind === 'sack' ? `Outlined lots were burnt in the sack of ${e.year}.` : `Outlined lots fell in the earthquake of ${e.year}.`);
  }

  // Which wards are given over to something other than houses, and which single lots.
  const life = townLife(c, p, year);
  type Civic = { ward: number; label: string; room: number; draw: (x: Ward) => string };
  const civic: Civic[] = [];
  const landmarks: { room: number; lot: Lot }[] = [];
  const marks: { room: number; at: Point }[] = [];
  const dry = (pt: Point): boolean => !(g.sea.length && toLine(pt, g.shore) < 11) && !(g.river.length > 1 && toLine(pt, g.river) < g.riverWidth / 2 + 11);
  const free = (from: number, to: number, seed: number): number => {
    const rng = new Rng(w.key, 202, p, seed);
    for (let i = 0; i < 30; i++) {
      const k = rng.int(from, Math.min(to, n - 1));
      if (k >= 0 && !civic.some((x) => x.ward === k) && area(g.wards[k].shape) > 300 && dry(g.wards[k].mid)) return k;
    }
    return -1;
  };
  const solid = (poly: Polygon) => `<path d="${path(poly)}" fill="${INK}"/>`;
  const oblong = ([x, y]: Point, a: number, b: number, turn: number): Polygon => {
    const [cx, sx] = [cos(turn), sin(turn)];
    return ([[-a, -b], [a, -b], [a, b], [-a, b]] as Point[]).map(([u, v]) => [x + u * cx - v * sx, y + u * sx + v * cx]);
  };
  const open = (x: Ward, by = 1.5) => `<path d="${path(inset(x.shape, by))}" class="open"/>`;
  const drawings: Record<string, (b: Building) => { ward: number; draw: (x: Ward) => string }> = {
    market: () => ({ ward: 0, draw: (x) => `${open(x)}${solid(oblong(x.mid, 2.6, 2.6, 0.6))}` }),
    temple: () => {
      const s = people > 20000 ? 1 : 0.65;
      const turn = new Rng(w.key, 203, p).range(0, 3);
      return { ward: free(1, 3, 1), draw: (x) => `${open(x)}${solid(oblong(x.mid, 9.5 * s, 3.6 * s, turn))}${solid(oblong(x.mid, 3.6 * s, 6.6 * s, turn))}` };
    },
    palace: () => ({ ward: n > 5 ? free(3, 6, 2) : -1, draw: (x) => {
      const court = inset(x.shape, 3.2);
      return `${open(x, 1.2)}<path d="${path(court)}${path([...inset(court, 3.6)].reverse())}" fill="${INK}" fill-rule="evenodd"/>`;
    } }),
    wonder: (b) => {
      const x = w.works[b.work!];
      const gone = x.lost >= 0 && x.lost <= year;
      return { ward: free(2, 16, 10 + (x.key % 97)), draw: (ward) => {
        const [cx, cy] = ward.mid;
        const turn = new Rng(x.key, 1).range(0, 3);
        const body = /Garden/.test(x.form) ? `<circle cx="${cx}" cy="${cy}" r="9.500" class="green"/><circle cx="${cx}" cy="${cy}" r="4.500" fill="${INK}"/>`
          : /Tower|Lighthouse|Colossus|Observatory/.test(x.form) ? `<circle cx="${cx}" cy="${cy}" r="8" class="open"/><circle cx="${cx}" cy="${cy}" r="5" fill="${INK}"/>`
          : `${solid(oblong([cx, cy], 11, 4.2, turn))}${solid(oblong([cx, cy], 4.6, 8.6, turn))}`;
        return `${open(ward)}<g${gone ? ' class="ruined"' : ''}>${body}</g>`;
      } };
    },
  };
  const size = reach * 0.04;
  const spread = size * 1.45;
  life.buildings.forEach((b, room) => {
    const make = drawings[b.where];
    if (make) {
      const { ward, draw } = make(b);
      if (ward < 0) return;
      civic.push({ ward, room, draw, label: b.label ?? '' });
      marks.push({ room, at: g.wards[ward].mid });
    }
  });
  // Everything smaller takes over a single good plot, where its mark can be read.
  life.buildings.forEach((b, room) => {
    if (drawings[b.where]) return;
    const rng = new Rng(b.key, 206);
    const from = b.where === 'centre' ? 1 : b.where === 'mid' ? 2 : Math.floor(n * 0.5);
    const to = b.where === 'centre' ? Math.min(8, n - 1) : b.where === 'mid' ? Math.max(4, Math.floor(n * 0.7)) : n - 1;
    const wards = b.where === 'quay' && g.sea.length ? built.map((_, i) => i).sort((i, j) => toLine(built[i].mid, g.shore) + i * 0.4 - toLine(built[j].mid, g.shore) - j * 0.4).slice(0, 5) : Array.from({ length: 14 }, () => rng.int(Math.min(from, n - 1), Math.min(to, n - 1)));
    for (const slack of [1, 0.55]) for (const k of wards) {
      if (civic.some((x) => x.ward === k)) continue;
      const lots = built[k].lots.filter((l) => l.rank < 0.8 && !landmarks.some((x) => x.lot === l)).sort((x, y) => area(y.shape) - area(x.shape)).slice(0, 5);
      const lot = lots.find((l) => marks.every((m) => hypot(m.at[0] - centre(l.shape)[0], m.at[1] - centre(l.shape)[1]) > spread * slack));
      if (!lot) continue;
      landmarks.push({ room, lot });
      marks.push({ room, at: centre(lot.shape) });
      return;
    }
  });

  // Lettering keeps clear of itself. What matters most is set first.
  const boxes: [number, number, number, number][] = marks.map(({ at: [x, y] }) => [x - size * 0.6, y - size * 0.6, x + size * 0.6, y + size * 0.6]);
  const labels: string[] = [];
  const letter = ([x, y]: Point, words: string, cls: string, must = false) => {
    const wide = words.length * size * 0.29 + 2;
    for (const dy of [0, size * 1.25, -size * 1.25, size * 2.4, -size * 2.4]) {
      const box: [number, number, number, number] = [x - wide, y + dy - size * 0.85, x + wide, y + dy + size * 0.3];
      if (boxes.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) continue;
      boxes.push(box);
      labels.push(text([x, y + dy], words, cls));
      return;
    }
    if (must) labels.push(text([x, y], words, cls));
  };
  for (const x of civic) if (x.label) letter([g.wards[x.ward].mid[0], g.wards[x.ward].mid[1] + size * 1.5], x.label, 'civic-name', x.label === 'Market');

  // --- Paint, from the ground up.
  const out: string[] = [];
  const green = q.biome === 'desert' || q.biome === 'savanna' || q.biome === 'steppe' || q.biome === 'scrubland' ? ['#efe3bf', '#e6d6a6'] : q.temp < 3 ? ['#e3e8e2', '#d5ddd3'] : ['#dbe6bf', '#d0deaf'];
  out.push(`<rect x="${-HALF * 2}" y="${-HALF * 2}" width="${HALF * 4}" height="${HALF * 4}" fill="${green[0]}"/>`);
  const edge = built.length ? Math.max(...built.map((x) => hypot(x.mid[0], x.mid[1]))) : 0;
  let furrow = '';
  let strips = '';
  g.wards.slice(n).forEach((x, i) => {
    const far = hypot(x.mid[0], x.mid[1]);
    if (far > edge + 70 + Math.sqrt(people) * 0.35) return;
    const rng = new Rng(w.key, 204, p, Math.round(x.mid[0]), Math.round(x.mid[1]));
    if (rng.chance(0.22)) return;
    const field = inset(x.shape, 1.6);
    if (!field.length) return;
    if (i % 2) strips += path(field);
    const turn = rng.range(0, 3.14);
    const [a, b] = [cos(turn), sin(turn)];
    const base = a * x.mid[0] + b * x.mid[1];
    for (let k = -7; k <= 7; k++) {
      const strip = clip(clip(field, a, b, base + k * 3.6 + 0.05), -a, -b, -(base + k * 3.6 - 0.05));
      if (strip.length > 2) furrow += path([strip[0], strip[Math.floor(strip.length / 2)]], false);
    }
  });
  out.push(`<path d="${strips}" fill="${green[1]}"/><path d="${furrow}" class="furrow"/>`);
  const paved = built.map((x) => path(x.shape)).join('');
  out.push(`<path d="${paved}" fill="#f7f3e6" stroke="#f7f3e6" stroke-width="1.5"/>`);
  // Walls: the newest strong, the older ones worn down inside the town.
  const walls = wallsOf(c, p, year);
  const after: string[] = [];
  walls.forEach((x, i) => {
    const newest = i === walls.length - 1;
    const [ring] = outline(g.wards.slice(0, Math.min(x.wards, g.wards.length)).map((k) => k.shape));
    if (!ring) return;
    const loop = straighten(ring);
    if (!newest) {
      out.push(`<path d="${path(loop)}" class="old-wall"/>`);
      return;
    }
    // The wall stands over the houses against it, and stops where the water starts.
    let run = '';
    loop.forEach((a, k) => {
      const b = loop[(k + 1) % loop.length];
      const steps = Math.max(1, Math.ceil(hypot(b[0] - a[0], b[1] - a[1]) / 5));
      let from = -1;
      for (let t = 0; t <= steps; t++) {
        const at = (u: number): Point => [a[0] + ((b[0] - a[0]) * u) / steps, a[1] + ((b[1] - a[1]) * u) / steps];
        const wet = t === steps || within(at(t + 0.5), g.sea) || (g.sea.length > 0 && toLine(at(t + 0.5), g.shore) < 11) || (g.river.length > 1 && toLine(at(t + 0.5), g.river) < g.riverWidth / 2 + 1);
        if (!wet && from < 0) from = t;
        else if (wet && from >= 0) {
          run += path([at(from), at(t)], false);
          from = -1;
        }
      }
    });
    after.push(`<path d="${run}" class="wall"/>`);
    after.push(loop.filter((pt) => !(g.sea.length && toLine(pt, g.shore) < 11) && !within(pt, g.sea) && !(g.river.length > 1 && toLine(pt, g.river) < g.riverWidth / 2 + 2)).map(([tx, ty]) => `<circle cx="${Math.round(tx * 10) / 10}" cy="${Math.round(ty * 10) / 10}" r="2.100" fill="${INK}"/>`).join(''));
    for (const r of g.roads) {
      for (let k = 1; k < r.line.length; k++) {
        if (!crosses(r.line[k - 1], r.line[k], [...loop, loop[0]])) continue;
        const [gx, gy] = r.line[k];
        after.push(`<path d="${path(oblong([(gx + r.line[k - 1][0]) / 2, (gy + r.line[k - 1][1]) / 2], 5, 3.4, Math.abs(gx) > Math.abs(gy) ? 1.57 : 0))}" class="gate"/>`);
        letter([gx * 1.05, gy * 1.05 - 5], `${c.place(r.to, year).text} Gate`, 'gate-name');
        break;
      }
    }
    notes.push(`The walls ${walls.length > 1 ? 'in use ' : ''}were raised about ${x.year}${walls.length > 1 ? `, outside older ones of ${walls.slice(0, -1).map((o) => o.year).join(' and ')}` : ''}.`);
  });
  // Water covers whatever ran into it, walls included: a harbour is open to its ships.
  const stream = (width: number, color: string) => out.push(`<path d="${path(g.river, false)}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linejoin="round"/>`);
  if (g.river.length) stream(g.riverWidth + 1.6, '#1f5c7d');
  if (g.sea.length) out.push(`<path d="${path(g.sea)}" fill="#a5d0e2"/>${[7, 15, 26].map((d, i) => `<path d="${path(g.shore.map((s) => shift(s, g, d)), false)}" fill="none" stroke="#5f9dba" stroke-width=".7" opacity="${0.8 - i * 0.22}"/>`).join('')}<path d="${path(g.shore, false)}" fill="none" stroke="#1f5c7d" stroke-width="1.4"/>`);
  // The river's own colour goes on last, so that it opens into the sea instead of stopping at a line.
  if (g.river.length) stream(g.riverWidth, '#a5d0e2');
  for (const r of g.roads) out.push(`<path d="${path(r.line, false)}" class="road-edge"/>`);
  for (const r of g.roads) out.push(`<path d="${path(r.line, false)}" class="road"/>`);

  let houses = '';
  let burnt = '';
  let gardens = '';
  built.forEach((x, i) => {
    if (civic.some((k) => k.ward === i)) return;
    // The middle is packed; the edge is still half orchard.
    const full = clamp(1.12 - 0.72 * ((i + 1) / n) * ((i + 1) / n), 0.3, 1);
    for (const lot of x.lots) {
      if (landmarks.some((k) => k.lot === lot)) continue;
      if (lot.rank > full) gardens += lot.luck < 0.4 ? path(lot.shape) : '';
      else if (lot.luck < harm) burnt += path(lot.shape);
      else houses += path(lot.shape);
    }
  });
  out.push(`<path d="${gardens}" class="green"/><path d="${houses}" class="house"/><path d="${burnt}" class="burnt"/>`);
  for (const x of civic) out.push(`<g data-room="${x.room}">${x.draw(g.wards[x.ward])}</g>`);
  for (const x of landmarks) out.push(`<path d="${path(x.lot.shape)}" class="landmark" data-room="${x.room}"/>`);

  // Bridges, where a road out of town meets the river.
  if (g.river.length > 1) {
    for (const r of g.roads) {
      for (let k = 1; k < r.line.length; k++) {
        if (hypot(r.line[k][0], r.line[k][1]) > edge + 60) break;
        if (crosses(r.line[k - 1], r.line[k], g.river)) out.push(`<path d="${path([r.line[k - 1], r.line[k]], false)}" class="bridge-edge"/><path d="${path([r.line[k - 1], r.line[k]], false)}" class="bridge"/>`);
      }
    }
  }

  out.push(...after);
  if (g.sea.length && n > 4) {
    const quay = built.filter((x) => toLine(x.mid, g.shore) < 26);
    if (quay.length) {
      const [k] = quay.sort((a, b) => hypot(a.mid[0], a.mid[1]) - hypot(b.mid[0], b.mid[1]));
      for (const t of [-14, 0, 14]) out.push(pier(k.mid, g, t));
      letter(shift(k.mid, g, 40 + size), 'Harbour', 'water-name');
    }
  }

  // Quarters are lettered over the middle of the ground they have come to cover.
  const seeds: number[] = [];
  g.wards.forEach((x, i) => {
    if (seeds.length < 10 && seeds.every((k) => hypot(g.wards[k].mid[0] - x.mid[0], g.wards[k].mid[1] - x.mid[1]) > 54)) seeds.push(i);
  });
  const quarters = life.quarters.map(() => [] as Point[]);
  for (const x of built) {
    let best = 0;
    seeds.slice(0, quarters.length).forEach((k, i) => {
      if (hypot(g.wards[k].mid[0] - x.mid[0], g.wards[k].mid[1] - x.mid[1]) < hypot(g.wards[seeds[best]].mid[0] - x.mid[0], g.wards[seeds[best]].mid[1] - x.mid[1])) best = i;
    });
    quarters[best].push(x.mid);
  }
  quarters.forEach((area, i) => {
    if (area.length < 3) return;
    const mid: Point = [area.reduce((s, m) => s + m[0], 0) / area.length, area.reduce((s, m) => s + m[1], 0) / area.length];
    letter(mid, life.quarters[i].name.toUpperCase(), 'quarter-name');
  });

  // Roads and lanes carry their names where there is room; they can be read from close by.
  const f = (v: number) => Math.round(v * 10) / 10;
  const along = (a: Point, b: Point, words: string, cls: string, px: number) => {
    // Turned to run with the street, and never upside down.
    const long = hypot(b[0] - a[0], b[1] - a[1]) * (b[0] < a[0] ? -1 : 1);
    const [ux, uy] = [Math.round(((b[0] - a[0]) / long) * 1000) / 1000, Math.round(((b[1] - a[1]) / long) * 1000) / 1000];
    return `<text transform="matrix(${ux} ${uy} ${-uy} ${ux} ${f((a[0] + b[0]) / 2)} ${f((a[1] + b[1]) / 2)})" y="${f(px * 0.34)}" font-size="${px}" class="${cls}">${escape(words)}</text>`;
  };
  const small: string[] = [];
  for (const r of g.roads) {
    const words = `${c.place(r.to, year).text} Road`;
    const k = r.line.findIndex((pt) => hypot(pt[0], pt[1]) > Math.max(34, edge * 0.55));
    if (k > 1 && k < r.line.length - 2) small.push(along(r.line[k - 1], r.line[k + 1], words, 'lane-name', 3.4));
  }
  const edges: { a: Point; b: Point; long: number }[] = [];
  built.forEach((x) => x.shape.forEach((a, i) => {
    const b = x.shape[(i + 1) % x.shape.length];
    const long = hypot(b[0] - a[0], b[1] - a[1]);
    const mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if (long > 14 && a[0] < b[0] && dry(mid) && g.roads.every((r) => toLine(mid, r.line) > 9)) edges.push({ a, b, long });
  }));
  const taken: Point[] = marks.map((m) => m.at);
  for (const lane of life.lanes) {
    const need = lane.name.length * 1.05 + 1;
    const spot = edges.find(({ a, b, long }) => long > need && taken.every((t) => hypot(t[0] - (a[0] + b[0]) / 2, t[1] - (a[1] + b[1]) / 2) > 13));
    if (!spot) continue;
    taken.push([(spot.a[0] + spot.b[0]) / 2, (spot.a[1] + spot.b[1]) / 2]);
    small.push(along(spot.a, spot.b, lane.name, 'lane-name', 2.1));
  }
  const r = size * 0.56;
  const pins = marks.map(({ room, at: [x, y] }) => `<g class="mark" data-room="${room}"><circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="#fff" stroke="${INK}" stroke-width="${f(r * 0.14)}"/><text x="${f(x)}" y="${f(y + r * 0.42)}" style="font-size:${f(r * 1.2)}px">${room + 1}</text></g>`);
  return { svg: `${out.join('')}<g>${small.join('')}</g><g font-size="${f(size)}">${labels.join('')}</g>${pins.join('')}`, reach, notes };
}

/** Move a point out to sea. */
function shift([x, y]: Point, g: Ground, by: number): Point {
  const a = g.sea[g.sea.length - 1];
  const b = g.sea[g.sea.length - 2];
  const mx = (a[0] + b[0]) / 2;
  const my = (a[1] + b[1]) / 2;
  const d = hypot(mx, my) || 1;
  return [x + (mx / d) * by, y + (my / d) * by];
}

function pier(from: Point, g: Ground, side: number): string {
  const [hx, hy] = shift(from, g, 1);
  const [ux, uy] = [hx - from[0], hy - from[1]];
  const root: Point = [from[0] - uy * side, from[1] + ux * side];
  const reach = toLine(root, g.shore);
  return `<path d="${path([[root[0] + ux * (reach - 2), root[1] + uy * (reach - 2)], [root[0] + ux * (reach + 17), root[1] + uy * (reach + 17)]], false)}" stroke="${INK}" stroke-width="2.4"/>`;
}

const text = ([x, y]: Point, s: string, cls: string): string => `<text x="${Math.round(x * 10) / 10}" y="${Math.round(y * 10) / 10}" class="${cls}">${escape(s)}</text>`;

