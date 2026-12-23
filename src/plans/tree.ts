import type { Chronicle } from '../chronicle/chronicle.ts';
import type { Person } from '../sim/types.ts';
import { INKS } from '../util/inks.ts';
import { escape } from './geometry.ts';
import { portrait } from './portrait.ts';

const INK = '#14293a';
const PW = 60;
const PH = 70;
const GAP = 24;
const ROW = 178;

interface Node {
  p: Person;
  mate?: Person;
  kids: Node[];
  x: number;
  row: number;
  wide: number;
}

const reigned = (c: Chronicle, p: Person, year: number) => p.roles.find((r) => r.kind === 'ruler' && r.from <= year && c.w.realms[r.realm].claimantOf < 0);

/** The oldest forebear worth starting from: up to three generations back through the ruling line. */
export function rootOf(c: Chronicle, id: number): number {
  let p = c.w.people[id];
  for (let k = 0; k < 3; k++) {
    const parents = [p.father, p.mother].filter((i) => i >= 0).map((i) => c.w.people[i]);
    const up = parents.find((x) => x.house === p.house) ?? parents[0];
    if (!up) break;
    p = up;
  }
  return p.id;
}

export interface TreePlan {
  svg: string;
  box: [number, number, number, number];
  /** Everyone shown. */
  people: Set<number>;
}

/** A family drawn as a tree of portraits, trimmed to those who mattered and those close to `focus`. */
export function drawTree(c: Chronicle, root: number, focus: number, year: number): TreePlan {
  const { w } = c;
  const lead = new Map<number, boolean>();
  const line = new Set<number>();
  for (let p: Person | undefined = w.people[focus]; p; p = p.father >= 0 || p.mother >= 0 ? w.people[[p.father, p.mother].find((i) => i >= 0 && w.people[i].house === p!.house) ?? Math.max(p.father, p.mother)] : undefined) line.add(p.id);
  const f = w.people[focus];
  const close = new Set([focus, ...f.children, ...(f.father >= 0 ? w.people[f.father].children : [])]);
  // Worth a place: anyone who ruled, anyone who leads to someone who did, and the near family.
  const matters = (p: Person, depth: number): boolean => {
    const known = lead.get(p.id);
    if (known !== undefined) return known;
    lead.set(p.id, false);
    const v = close.has(p.id) || line.has(p.id) || reigned(c, p, year) !== undefined || (depth < 7 && p.children.some((k) => w.people[k].born <= year && matters(w.people[k], depth + 1)));
    lead.set(p.id, v);
    return v;
  };
  const people = new Set<number>();
  let room = 64;
  const build = (p: Person, row: number): Node => {
    people.add(p.id);
    room--;
    const mates = p.spouses.map((s) => w.people[s]);
    const mate = mates.find((m) => m.children.some((k) => p.children.includes(k))) ?? mates[0];
    if (mate) people.add(mate.id);
    const kids = p.children.map((k) => w.people[k]).filter((k) => k.born <= year && !people.has(k.id) && matters(k, 0)).sort((a, b) => a.born - b.born || a.id - b.id);
    return { p, mate, row, x: 0, wide: 0, kids: row < 6 ? kids.flatMap((k) => (room > 0 && !people.has(k.id) ? [build(k, row + 1)] : [])) : [] };
  };
  const top = build(w.people[root], 0);

  const own = (n: Node) => (n.mate ? PW * 1.82 : PW) + GAP + 18;
  const measure = (n: Node): number => (n.wide = Math.max(own(n), n.kids.reduce((s, k) => s + measure(k), 0)));
  const place = (n: Node, left: number): void => {
    const under = n.kids.reduce((s, k) => s + k.wide, 0);
    let x = left + (n.wide - under) / 2;
    for (const k of n.kids) {
      place(k, x);
      x += k.wide;
    }
    n.x = n.kids.length ? (n.kids[0].x + n.kids[n.kids.length - 1].x) / 2 : left + n.wide / 2;
  };
  measure(top);
  place(top, 0);

  const lines: string[] = [];
  const faces: string[] = [];
  let [x0, x1, low] = [1e9, -1e9, 0];
  const face = (p: Person, x: number, y: number, s: number) => {
    const role = reigned(c, p, year);
    const lit = p.id === focus;
    const frame = lit ? '#cf2f27' : role ? INK : '#8aa1ad';
    const image = portrait(c, p.id, year, PW).replace('<svg ', `<svg x="${x}" y="${y}" `).replace(/width="\d+" height="\d+"/, `width="${PW * s}" height="${PH * s}"`);
    return `<g class="kin" data-person="${p.id}">${image}<rect x="${x}" y="${y}" width="${PW * s}" height="${PH * s}" fill="none" stroke="${frame}" stroke-width="${lit ? 4 : role ? 2.4 : 1.2}"/>${role ? `<rect x="${x}" y="${y + PH * s}" width="${PW * s}" height="5" fill="${INKS[w.realms[role.realm].color]}" stroke="${INK}" stroke-width=".8"/>` : ''}</g>`;
  };
  const draw = (n: Node): void => {
    const y = n.row * ROW;
    const left = n.x - (n.mate ? PW * 0.91 : PW / 2);
    x0 = Math.min(x0, n.x - own(n) / 2);
    x1 = Math.max(x1, n.x + own(n) / 2);
    low = Math.max(low, y + ROW - 24);
    if (n.mate) faces.push(face(n.mate, left + PW * 1.04, y + PH * 0.24, 0.76));
    faces.push(face(n.p, left, y, 1));
    const role = reigned(c, n.p, year);
    const years = `${Math.max(0, n.p.born)}–${n.p.died >= 0 && n.p.died <= year ? n.p.died : ''}`;
    const middle = n.mate ? n.x : left + PW / 2;
    faces.push(`<text x="${middle}" y="${y + PH + 20}" class="kin-name">${escape(c.person(n.p.id).text)}</text>`);
    if (n.p.epithet && n.p.died >= 0 && n.p.died <= year) faces.push(`<text x="${middle}" y="${y + PH + 34}" class="kin-by">${escape(n.p.epithet)}</text>`);
    faces.push(`<text x="${middle}" y="${y + PH + (n.p.epithet && n.p.died >= 0 && n.p.died <= year ? 47 : 34)}" class="kin-years">${role ? `ruled ${role.from}–${role.to >= 0 && role.to <= year ? role.to : ''}` : years}</text>`);
    if (n.kids.length) {
      const bar = y + ROW - 34;
      lines.push(`M${n.x},${y + PH + (n.p.epithet ? 52 : 40)}V${bar}M${n.kids[0].x},${bar}H${n.kids[n.kids.length - 1].x}`);
      for (const k of n.kids) {
        lines.push(`M${k.x},${bar}V${(n.row + 1) * ROW - 4}`);
        draw(k);
      }
    }
  };
  draw(top);
  return { svg: `<path d="${lines.join('')}" fill="none" stroke="${INK}" stroke-width="1.6"/>${faces.join('')}`, box: [x0 - 20, -14, x1 - x0 + 40, low + 24], people };
}
