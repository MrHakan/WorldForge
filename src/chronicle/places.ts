import type { Ref } from '../sim/types.ts';
import { hypot } from '../util/dmath.ts';
import { mix, Rng } from '../util/rng.ts';
import type { Province } from '../world/types.ts';
import { plain, type Chronicle } from './chronicle.ts';

export type SpotKind = 'village' | 'deserted' | 'peak' | 'pass' | 'mine' | 'crop' | 'castle' | 'monastery' | 'bridge' | 'field' | 'ruin' | 'mound';

/** Something small enough to appear on the map only when the reader leans in. */
export interface Spot {
  kind: SpotKind;
  x: number;
  y: number;
  province: number;
  name: string;
  /** What to say when it is pointed at. */
  note: string;
  ref?: Ref;
  /** How much it matters, for deciding what to letter first. */
  rank: number;
}

const MINES: Record<string, string> = { iron: 'Iron mines', copper: 'Copper mines', silver: 'Silver mines', gold: 'Gold workings', gems: 'Gem pits', salt: 'Salt pans', marble: 'Marble quarries' };
const CROPS: Record<string, string> = { wine: 'Vineyards', olives: 'Olive groves', spice: 'Spice gardens', silk: 'Mulberry orchards', incense: 'Incense trees', horses: 'Horse pastures', amber: 'Amber shore' };

/** A dry, low, unremarkable cell inside a province: somewhere a thing could stand. */
function standing(c: Chronicle, q: Province, rng: Rng, near: number, far: number): [number, number] {
  const { geo } = c.w;
  for (let i = 0; i < 24; i++) {
    const [x, y] = [q.x + rng.range(-far, far), q.y + rng.range(-far, far)];
    const cell = Math.floor(y) * geo.w + Math.floor(x);
    if (x < 1 || y < 1 || x >= geo.w - 1 || y >= geo.h - 1 || hypot(x - q.x, y - q.y) < near) continue;
    if (geo.province[cell] === q.id && geo.water[cell] < -0.2 && geo.height[cell] < 0.55) return [x, y];
  }
  return [q.x + near, q.y + near * 0.4];
}

export interface Hamlet {
  x: number;
  y: number;
  name: string;
  gloss: string;
}

/** Places that never move: hamlets, peaks, passes and workings. Built once for each world. */
export class Countryside {
  readonly hamlets: Hamlet[][];
  readonly fixed: Spot[] = [];

  constructor(c: Chronicle) {
    const { w } = c;
    const { geo, land } = w;
    const tongue = (p: number) => w.cultures[w.cultureLog.at(p, 0)].language;
    const known = new Set(w.placeNames.map((n) => n[0].text));
    this.hamlets = land.map((q) => {
      const n = Math.max(2, Math.min(10, Math.round(q.area / 34)));
      const { traits, kinds } = w.describe(q);
      const out: Hamlet[] = [];
      for (let k = 0; k < n; k++) {
        const rng = new Rng(w.key, 700, q.id, k);
        const [x, y] = standing(c, q, rng, 2.4, Math.sqrt(q.area) * 0.72);
        if (out.some((o) => hypot(o.x - x, o.y - y) < 1.7)) continue;
        let { text, gloss } = tongue(q.id).name(mix(w.key, 701, q.id, k), traits, kinds);
        for (let i = 1; i < 6 && known.has(text); i++) ({ text, gloss } = tongue(q.id).name(mix(w.key, 701, q.id, k, i), traits, kinds));
        known.add(text);
        out.push({ x, y, name: text, gloss: gloss ?? '' });
      }
      return out;
    });

    // Summits: the highest ground within reach of itself.
    const tops: { x: number; y: number; h: number }[] = [];
    for (let y = 8; y < geo.h - 8; y += 2) for (let x = 8; x < geo.w - 8; x += 2) if (geo.height[y * geo.w + x] > 0.42) tops.push({ x, y, h: geo.height[y * geo.w + x] });
    tops.sort((a, b) => b.h - a.h || a.x - b.x);
    const kept: typeof tops = [];
    for (const t of tops) {
      if (kept.length >= 46) break;
      if (kept.some((k) => hypot(k.x - t.x, k.y - t.y) < 17)) continue;
      kept.push(t);
      const p = geo.province[t.y * geo.w + t.x];
      if (p >= w.n) continue;
      const { text, gloss } = tongue(p).name(mix(w.key, 702, t.x, t.y), ['white', 'eagle', 'god', 'winter', 'old', 'iron', 'black', 'star', 'moon'], ['mountain', 'rock', 'hill', 'gate']);
      const metres = Math.round((t.h * 5000) / 10) * 10;
      this.fixed.push({ kind: 'peak', x: t.x + 0.5, y: t.y + 0.5, province: p, name: text, note: `${metres.toLocaleString('en')} metres. “${gloss}”`, rank: 40 + t.h * 40 });
    }

    // Passes: the top of each road that goes over a barrier.
    for (const q of land) for (const l of q.links) {
      if (l.sea || l.to < q.id || l.barrier < 0.5 || l.path < 0) continue;
      const path = geo.paths[l.path];
      let best = 0;
      let high = -1;
      for (let k = 4; k < path.length - 4; k += 2) {
        const h = geo.height[Math.floor(path[k + 1]) * geo.w + Math.floor(path[k])];
        if (h > high) {
          high = h;
          best = k;
        }
      }
      if (high < 0.24) continue;
      const { text } = tongue(q.id).name(mix(w.key, 703, q.id, l.to), ['wind', 'winter', 'wolf', 'old', 'king', 'snow', 'deep'], ['gate', 'gate', 'rock']);
      this.fixed.push({ kind: 'pass', x: path[best], y: path[best + 1], province: q.id, name: `${text} Pass`, note: `${Math.round((high * 5000) / 10) * 10} metres, on the road from ${plain([c.place(q.id, 0)])} to ${plain([c.place(l.to, 0)])}`, rank: 30 });
    }

    for (const q of land) {
      const work = MINES[q.resource] ?? CROPS[q.resource];
      if (!work) continue;
      const rng = new Rng(w.key, 704, q.id);
      const [x, y] = standing(c, q, rng, 3, Math.sqrt(q.area) * 0.6);
      this.fixed.push({ kind: MINES[q.resource] ? 'mine' : 'crop', x, y, province: q.id, name: '', note: work, rank: 12 });
    }
  }

  /** Everything worth marking in a year, over and above the towns. */
  at(c: Chronicle, year: number): Spot[] {
    const { w } = c;
    const { geo } = w;
    const out = [...this.fixed];
    for (const q of w.land) {
      const list = this.hamlets[q.id];
      const rural = (y: number) => Math.max(0, c.popAt(q.id, y) - c.cityAt(q.id, y));
      const now = rural(year);
      const living = Math.max(1, Math.min(list.length, Math.round(now / 3400)));
      // Villages emptied within living memory still show as names and nettles.
      let most = living;
      for (const back of [15, 35, 60]) if (year > back) most = Math.max(most, Math.min(list.length, Math.round(rural(year - back) / 3400)));
      list.slice(0, most).forEach((v, k) => {
        const gone = k >= living;
        const people = Math.max(30, Math.round((now / Math.max(1, living)) * (1.35 - 0.7 * (k / list.length)) / 100) * 10);
        out.push({ kind: gone ? 'deserted' : 'village', x: v.x, y: v.y, province: q.id, name: v.name, note: gone ? `Deserted. “${v.gloss}”` : `A village of ${people.toLocaleString('en')}. “${v.gloss}”`, rank: gone ? 4 : 8 - k * 0.3 });
      });
    }
    for (const e of w.events) {
      if (e.year > year) break;
      const p = e.province ?? -1;
      if (p < 0) continue;
      const q = w.land[p];
      const rng = new Rng(w.key, 710, e.kind.length, p);
      const ref: Ref = { kind: 'event', id: e.id };
      if (e.kind === 'castle built') {
        const l = q.links.find((x) => x.to === e.amount);
        const path = l ? geo.paths[l.path] : undefined;
        // On the road it watches, a third of the way out.
        const from = path && hypot(path[0] - q.x, path[1] - q.y) < hypot(path[path.length - 2] - q.x, path[path.length - 1] - q.y);
        const k = path ? 2 * Math.floor((path.length / 2) * (from ? 0.36 : 0.64)) : 0;
        const [x, y] = path && path.length > 8 ? [path[k], path[k + 1]] : standing(c, q, rng, 2.6, 7);
        out.push({ kind: 'castle', x, y, province: p, name: e.note!, note: `Castle, built in ${e.year}`, ref, rank: 26 });
      } else if (e.kind === 'monastery founded') {
        const [x, y] = standing(c, q, rng, 2.4, Math.sqrt(q.area) * 0.55);
        out.push({ kind: 'monastery', x, y, province: p, name: e.note!, note: `Monastery of ${plain([c.faith(e.faith!)])}, founded in ${e.year}`, ref, rank: 20 });
      } else if (e.kind === 'bridge built' && q.river >= 0) {
        const r = geo.rivers[q.river];
        let best = 0;
        let near = 1e9;
        for (let k = 0; k < r.points.length; k += 2) {
          const d = hypot(r.points[k] - q.x, r.points[k + 1] - q.y);
          if (d < near) {
            near = d;
            best = k;
          }
        }
        out.push({ kind: 'bridge', x: r.points[best], y: r.points[best + 1], province: p, name: '', note: `The stone bridge at ${plain([c.place(p, year)])}, finished in ${e.year}`, ref, rank: 14 });
      } else if ((e.kind === 'battle' || e.kind === 'siege') && e.amount! > 4500 && e.year < year - 3) {
        const spot = new Rng(w.key, 711, e.year, p);
        const [x, y] = standing(c, q, spot, 1.8, 6);
        out.push({ kind: 'field', x, y, province: p, name: String(e.year), note: `The ${e.kind} of ${plain([c.place(p, e.year)])}, ${e.year}`, ref, rank: 10 + Math.min(12, e.amount! / 4000) });
      }
    }
    for (const s of c.sites) {
      if (s.year > year) break;
      const [x, y] = standing(c, w.land[s.province], new Rng(s.key, 712), 1.9, 6);
      const name = plain([c.site(s.id)]);
      out.push({ kind: s.kind === 'barrow' || s.kind === 'crypt' ? 'mound' : 'ruin', x, y, province: s.province, name: name.charAt(0).toUpperCase() + name.slice(1), note: `Can be entered. Since ${s.year}`, ref: { kind: 'site', id: s.id }, rank: 24 });
    }
    return out;
  }
}

/** Marches of recent years: from land the attacker held, into the battle. */
export function marchesAt(c: Chronicle, year: number): { from: number; to: number; realm: number; won: boolean; age: number; dead: number }[] {
  const { w } = c;
  const out: ReturnType<typeof marchesAt> = [];
  for (const x of w.wars) {
    if (x.start > year || (x.end >= 0 && x.end < year - 2)) continue;
    for (const b of x.battles) {
      if (b.year > year || b.year < year - 2) continue;
      const before = b.year - 1;
      const side = x.attackers.includes(b.attacker) ? x.attackers : x.defenders;
      const held = (p: number) => {
        const o = w.occupierLog.at(p, before);
        return side.includes(o >= 0 ? o : w.ownerLog.at(p, before));
      };
      const from = [...w.land[b.province].links].filter((l) => held(l.to)).sort((p, q) => Number(p.sea) - Number(q.sea) || p.cost - q.cost)[0];
      if (from) out.push({ from: from.to, to: b.province, realm: b.attacker, won: b.attackerWon, age: year - b.year, dead: b.dead });
    }
  }
  return out;
}

