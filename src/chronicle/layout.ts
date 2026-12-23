import { Rng } from '../util/rng.ts';
import type { SiteKind } from './sites.ts';

export interface Room {
  /** Grid cells; the corner nearest the top left. */
  x: number;
  y: number;
  w: number;
  h: number;
  round: boolean;
  /** Order of discovery: 0 is the way in, the last is the furthest. */
  n: number;
}

export type Door = 'open' | 'door' | 'locked' | 'secret' | 'fallen';

export interface Passage {
  a: number;
  b: number;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Runs north to south. */
  upright: boolean;
  door: Door;
}

export interface Layout {
  rooms: Room[];
  passages: Passage[];
  /** Bounds in cells, with a margin. */
  box: [number, number, number, number];
  /** Where the way in meets the first room. */
  entry: [number, number];
}

const ROOMS: Record<SiteKind, [number, number]> = { undercity: [9, 13], crypt: [9, 14], barrow: [6, 8], ruin: [8, 10], shrine: [8, 9], buried: [7, 9] };

/** Corridors one cell wide join rooms wall to wall, so everything can be reached by construction. */
export function layoutOf(key: number, kind: SiteKind, level = 0): Layout {
  const rng = new Rng(key, 3, level);
  const wanted = rng.int(...ROOMS[kind]);
  const solemn = kind === 'crypt' || kind === 'shrine' || kind === 'barrow';
  const taken = new Set<string>();
  const rooms: Omit<Room, 'n'>[] = [];
  const passages: Passage[] = [];
  const at = (x: number, y: number) => `${x},${y}`;

  const clear = (x: number, y: number, w: number, h: number, ignore?: Set<string>): boolean => {
    for (let j = y - 1; j <= y + h; j++) for (let i = x - 1; i <= x + w; i++) if (taken.has(at(i, j)) && !ignore?.has(at(i, j))) return false;
    return true;
  };
  const fill = (x: number, y: number, w: number, h: number) => {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) taken.add(at(i, j));
  };
  const cellsOf = (r: { x: number; y: number; w: number; h: number }): Set<string> => {
    const s = new Set<string>();
    for (let j = r.y; j < r.y + r.h; j++) for (let i = r.x; i < r.x + r.w; i++) s.add(at(i, j));
    return s;
  };
  const odd = (n: number) => (n % 2 ? n : n + 1);
  const place = (r: Omit<Room, 'n'>): number => {
    fill(r.x, r.y, r.w, r.h);
    rooms.push(r);
    return rooms.length - 1;
  };
  const doorOf = (): Door => rng.weighted<[Door, number]>([['open', 4], ['door', 5], ['locked', 1.3], ['secret', 1], ['fallen', 0.7]], (d) => d[1])![0];

  /** Build a room out from the side of another. Returns its index, or -1 if there is no space. */
  const attach = (from: number, side: number, w: number, h: number, length: number, slideA: number, slideB: number, round: boolean, door: Door): number => {
    const a = rooms[from];
    const along = side % 2 === 0 ? a.w : a.h;
    const cross = side % 2 === 0 ? w : h;
    const ca = Math.floor(slideA * along);
    const cb = Math.floor(slideB * cross);
    let c: { x: number; y: number; w: number; h: number };
    let r: { x: number; y: number };
    if (side === 0) {
      c = { x: a.x + ca, y: a.y - length, w: 1, h: length };
      r = { x: c.x - cb, y: c.y - h };
    } else if (side === 1) {
      c = { x: a.x + a.w, y: a.y + ca, w: length, h: 1 };
      r = { x: c.x + length, y: c.y - cb };
    } else if (side === 2) {
      c = { x: a.x + ca, y: a.y + a.h, w: 1, h: length };
      r = { x: c.x - cb, y: c.y + length };
    } else {
      c = { x: a.x - length, y: a.y + ca, w: length, h: 1 };
      r = { x: c.x - w, y: c.y - cb };
    }
    if (r.x < -20 || r.y < -30 || r.x + w > 21 || r.y + h > 6) return -1;
    const own = cellsOf(a);
    if (!clear(r.x, r.y, w, h) || !clear(c.x, c.y, c.w, c.h, own)) return -1;
    fill(c.x, c.y, c.w, c.h);
    const id = place({ ...r, w, h, round });
    passages.push({ a: from, b: id, ...c, upright: side % 2 === 0, door });
    return id;
  };

  const first = solemn ? { w: 3, h: 3 } : { w: rng.int(3, 5), h: rng.int(3, 4) };
  place({ x: -Math.floor(first.w / 2), y: 0, ...first, round: false });

  if (solemn) {
    // One long axis, with chambers answering each other on either side.
    let spine = 0;
    while (rooms.length < wanted) {
      const last = rooms.length >= wanted - 3;
      const w = last ? 7 : rng.pick([3, 5, 5]);
      const h = last ? odd(rng.int(5, 7)) : odd(rng.int(3, 7));
      const next = attach(spine, 0, w, h, rng.int(1, 3), 0.5, 0.5, last && kind !== 'crypt', rooms.length === 1 ? 'door' : doorOf());
      if (next < 0) break;
      spine = next;
      const pairs = kind === 'barrow' ? 1 : h > 4 ? 2 : 1;
      for (let k = 0; k < pairs && rooms.length < wanted - 1; k++) {
        const slide = pairs === 1 ? 0.5 : k ? 0.8 : 0.2;
        const size = h > 4 && pairs === 2 ? { w: 3, h: 2 } : { w: rng.pick([3, 4]), h: 3 };
        const length = rng.int(1, 2);
        const door = doorOf();
        for (const side of [3, 1]) if (rooms.length < wanted) attach(spine, side, size.w, size.h, length, slide, 0.5, false, door);
      }
    }
  } else {
    for (let tries = 0; rooms.length < wanted && tries < 900; tries++) {
      // Lean towards the newest rooms, so the place goes on rather than clumping.
      const from = Math.max(0, rooms.length - 1 - Math.floor(rng.next() * rng.next() * rooms.length));
      const round = kind === 'ruin' ? rng.chance(0.3) : rng.chance(0.1);
      const w = round ? odd(rng.int(3, 6)) : rng.int(2, 7);
      const h = round ? w : rng.int(2, 5);
      const side = rng.weighted([0, 1, 2, 3], (k) => [3, 2, 0.6, 2][k])!;
      attach(from, side, w, h, rng.int(1, 4), rng.next(), rng.next(), round, rooms.length === 1 ? 'open' : doorOf());
    }
  }

  // A few ways round: short straight tunnels between rooms that already face each other.
  let loops = solemn ? 1 : 3;
  for (let i = 0; i < rooms.length && loops > 0; i++) {
    for (let j = 0; j < rooms.length && loops > 0; j++) {
      const a = rooms[i];
      const b = rooms[j];
      if (i === j || passages.some((p) => (p.a === i && p.b === j) || (p.a === j && p.b === i)) || !rng.chance(0.5)) continue;
      const gap = b.x - (a.x + a.w);
      const top = Math.max(a.y, b.y);
      const low = Math.min(a.y + a.h, b.y + b.h);
      if (gap < 1 || gap > 7 || low - top < 1) continue;
      const c = { x: a.x + a.w, y: top + Math.floor(rng.next() * (low - top)), w: gap, h: 1 };
      const own = new Set([...cellsOf(a), ...cellsOf(b)]);
      if (!clear(c.x, c.y, c.w, c.h, own)) continue;
      fill(c.x, c.y, c.w, c.h);
      passages.push({ a: i, b: j, ...c, upright: false, door: rng.pick(['secret', 'fallen', 'open'] as const) });
      loops--;
    }
  }

  // Number the rooms by how far they are from daylight.
  const far = rooms.map(() => Infinity);
  far[0] = 0;
  const queue = [0];
  while (queue.length) {
    const i = queue.shift()!;
    for (const p of passages) {
      const j = p.a === i ? p.b : p.b === i ? p.a : -1;
      if (j >= 0 && far[j] === Infinity) {
        far[j] = far[i] + 1;
        queue.push(j);
      }
    }
  }
  const order = rooms.map((_, i) => i).sort((a, b) => far[a] - far[b] || a - b);
  const n = rooms.map(() => 0);
  order.forEach((room, k) => (n[room] = k));
  const numbered: Room[] = rooms.map((r, i) => ({ ...r, n: n[i] }));

  let [x0, y0, x1, y1] = [1e9, 1e9, -1e9, -1e9];
  for (const r of [...rooms, ...passages]) {
    x0 = Math.min(x0, r.x);
    y0 = Math.min(y0, r.y);
    x1 = Math.max(x1, r.x + r.w);
    y1 = Math.max(y1, r.y + r.h);
  }
  const door = rooms[0];
  return { rooms: numbered, passages, box: [x0 - 3, y0 - 3, x1 + 3, y1 + 4], entry: [door.x + Math.floor(door.w / 2), door.y + door.h] };
}
