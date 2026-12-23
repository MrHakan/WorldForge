export type Point = [number, number];
export type Polygon = Point[];

/** Keep the part of a convex polygon where a·x + b·y <= c. */
export function clip(poly: Polygon, a: number, b: number, c: number): Polygon {
  const out: Polygon = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    const dp = a * p[0] + b * p[1] - c;
    const dq = a * q[0] + b * q[1] - c;
    if (dp <= 0) out.push(p);
    if ((dp < 0 && dq > 0) || (dp > 0 && dq < 0)) {
      const t = dp / (dp - dq);
      out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
    }
  }
  return out;
}

export function area(poly: Polygon): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x0, y0] = poly[i];
    const [x1, y1] = poly[(i + 1) % poly.length];
    s += x0 * y1 - x1 * y0;
  }
  return Math.abs(s) / 2;
}

export function centre(poly: Polygon): Point {
  let x = 0;
  let y = 0;
  for (const p of poly) {
    x += p[0];
    y += p[1];
  }
  return [x / poly.length, y / poly.length];
}

/** Move every side of a convex polygon inwards. Empty if nothing is left. */
export function inset(poly: Polygon, by: number): Polygon {
  const [cx, cy] = centre(poly);
  let out = poly;
  for (let i = 0; i < poly.length && out.length > 2; i++) {
    const [x0, y0] = poly[i];
    const [x1, y1] = poly[(i + 1) % poly.length];
    const len = Math.sqrt((x1 - x0) * (x1 - x0) + (y1 - y0) * (y1 - y0));
    if (len < 1e-6) continue;
    let a = (y1 - y0) / len;
    let b = (x0 - x1) / len;
    if (a * (cx - x0) + b * (cy - y0) > 0) {
      a = -a;
      b = -b;
    }
    out = clip(out, a, b, a * x0 + b * y0 - by);
  }
  return out.length > 2 ? out : [];
}

/** Voronoi cells of a set of points inside a square of the given half-width. */
export function voronoi(sites: Point[], half: number): Polygon[] {
  return sites.map((s, i) => {
    let cell: Polygon = [[-half, -half], [half, -half], [half, half], [-half, half]];
    // Nearest first, so that most of the others can be skipped.
    const others = sites.map((t, j) => ({ t, j, d: (t[0] - s[0]) * (t[0] - s[0]) + (t[1] - s[1]) * (t[1] - s[1]) })).filter((o) => o.j !== i).sort((a, b) => a.d - b.d || a.j - b.j);
    for (const { t, d } of others) {
      let reach = 0;
      for (const p of cell) reach = Math.max(reach, (p[0] - s[0]) * (p[0] - s[0]) + (p[1] - s[1]) * (p[1] - s[1]));
      if (d > 4 * reach) break;
      const a = t[0] - s[0];
      const b = t[1] - s[1];
      cell = clip(cell, a, b, (t[0] * t[0] + t[1] * t[1] - s[0] * s[0] - s[1] * s[1]) / 2);
    }
    return cell;
  });
}

/** Distance from a point to a polyline. */
export function toLine(p: Point, line: Point[]): number {
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1];
    const dx = line[i][0] - ax;
    const dy = line[i][1] - ay;
    const t = Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / (dx * dx + dy * dy || 1)));
    const ex = p[0] - ax - dx * t;
    const ey = p[1] - ay - dy * t;
    best = Math.min(best, ex * ex + ey * ey);
  }
  return Math.sqrt(best);
}

const round = (v: number): string => String(Math.round(v * 10) / 10);
export const path = (poly: Point[], closed = true): string => (poly.length ? `M${poly.map((p) => `${round(p[0])},${round(p[1])}`).join('L')}${closed ? 'Z' : ''}` : '');

/** Names can be anything a player types, and plans are assembled as markup. */
export const escape = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
