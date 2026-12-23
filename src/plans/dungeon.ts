import type { Passage, Room } from '../chronicle/layout.ts';
import type { Chronicle } from '../chronicle/chronicle.ts';
import { roomsOf, type Site } from '../chronicle/sites.ts';
import { Rng } from '../util/rng.ts';

const INK = '#14293a';
const S = 20;

/** The plan as SVG, drawn the way a careful surveyor would: white floors, inked walls, hatched rock. */
export function drawDungeon(c: Chronicle, site: Site, year: number, level: number): { svg: string; box: [number, number, number, number] } {
  const { plan, chambers } = roomsOf(c, site, year, level);
  const rng = new Rng(site.key, 5, level);
  const f = (v: number) => String(Math.round(v * 10) / 10);
  const floor = new Set<string>();
  for (const r of [...plan.rooms, ...plan.passages]) for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) floor.add(`${x},${y}`);
  const [ex, ey] = plan.entry;
  floor.add(`${ex},${ey}`);
  floor.add(`${ex},${ey + 1}`);

  // Rock: three short strokes to a half-cell, each patch at its own angle.
  let hatch = '';
  const half = new Set<string>();
  for (const cell of floor) {
    const [cx, cy] = cell.split(',').map(Number);
    for (let y = cy * 2 - 2; y < cy * 2 + 4; y++) for (let x = cx * 2 - 2; x < cx * 2 + 4; x++) if (!floor.has(`${Math.floor(x / 2)},${Math.floor(y / 2)}`)) half.add(`${x},${y}`);
  }
  for (const cell of [...half].sort()) {
    const [hx, hy] = cell.split(',').map(Number);
    const [cx, cy] = [(hx + 0.5 + rng.range(-0.2, 0.2)) * (S / 2), (hy + 0.5 + rng.range(-0.2, 0.2)) * (S / 2)];
    const [dx, dy] = rng.pick([[1, 0.15], [0.8, 0.6], [0.3, 0.95], [-0.45, 0.9], [-0.85, 0.5]]);
    for (const k of [-1, 0, 1]) {
      const reach = rng.range(4, 5.8);
      hatch += `M${f(cx - dx * reach - dy * k * 3.1)},${f(cy - dy * reach + dx * k * 3.1)}L${f(cx + dx * reach - dy * k * 3.1)},${f(cy + dy * reach + dx * k * 3.1)}`;
    }
  }

  const shape = (r: Room, attrs: string) =>
    r.round ? `<ellipse cx="${(r.x + r.w / 2) * S}" cy="${(r.y + r.h / 2) * S}" rx="${(r.w * S) / 2}" ry="${(r.h * S) / 2}" ${attrs}/>` : `<rect x="${r.x * S}" y="${r.y * S}" width="${r.w * S}" height="${r.h * S}" ${attrs}/>`;
  // Corridors run half a cell into round rooms, whose walls curve away from them.
  const tunnel = (p: Passage, attrs: string) => {
    const lap = plan.rooms[p.a].round || plan.rooms[p.b].round ? S * 0.8 : 1;
    const wide = !p.upright;
    return `<rect x="${p.x * S - (wide ? lap : 0)}" y="${p.y * S - (wide ? 0 : lap)}" width="${p.w * S + (wide ? lap * 2 : 0)}" height="${p.h * S + (wide ? 0 : lap * 2)}" ${attrs}/>`;
  };
  const stairs = `<rect x="${ex * S}" y="${ey * S - 1}" width="${S}" height="${S * 2}"`;
  const wall = `fill="${INK}" stroke="${INK}" stroke-width="5" stroke-linejoin="round"`;
  const ground = 'fill="#fdfefe"';
  const outline = plan.passages.map((p) => tunnel(p, wall)).join('') + plan.rooms.map((r) => shape(r, wall)).join('') + `${stairs} ${wall}/>`;
  const floors = plan.passages.map((p) => tunnel(p, ground)).join('') + plan.rooms.map((r) => shape(r, `${ground} data-room="${r.n}"`)).join('') + `${stairs} ${ground}/>`;

  let grid = '';
  for (const r of plan.rooms) {
    if (r.round) continue;
    for (let x = r.x + 1; x < r.x + r.w; x++) grid += `M${x * S},${r.y * S + 3}V${(r.y + r.h) * S - 3}`;
    for (let y = r.y + 1; y < r.y + r.h; y++) grid += `M${r.x * S + 3},${y * S}H${(r.x + r.w) * S - 3}`;
  }

  let marks = '';
  for (let k = 0; k < 6; k++) marks += `<path d="M${ex * S + 2 + k},${ey * S + 6 + k * 6}h${S - 4 - k * 2}" stroke="${INK}" stroke-width="1.4"/>`;
  for (const p of plan.passages) {
    const cx = (p.x + p.w / 2) * S;
    const cy = (p.y + p.h / 2) * S;
    const [w, h] = p.upright ? [S - 2, 7] : [7, S - 2];
    if (p.door === 'door') marks += `<rect x="${cx - w / 2}" y="${cy - h / 2}" width="${w}" height="${h}" fill="#fdfefe" stroke="${INK}" stroke-width="1.6"/>`;
    else if (p.door === 'locked') marks += `<rect x="${cx - w / 2}" y="${cy - h / 2}" width="${w}" height="${h}" fill="${INK}"/>`;
    else if (p.door === 'secret') marks += `<text x="${cx}" y="${cy + 4.500}" class="secret">S</text>`;
    else if (p.door === 'fallen') for (let k = 0; k < 7; k++) marks += `<circle cx="${f(cx + rng.range(-7, 7))}" cy="${f(cy + rng.range(-7, 7))}" r="${f(rng.range(1.2, 3))}" fill="${INK}"/>`;
  }
  for (const r of plan.rooms) {
    const cx = (r.x + r.w / 2) * S;
    const cy = (r.y + r.h / 2) * S;
    const mark = chambers[r.n]?.mark ?? (r.w * r.h >= 20 ? 'pillars' : undefined);
    if (mark === 'pillars') {
      for (let x = r.x + 1; x < r.x + r.w; x += 2) {
        if (r.round && (x < r.x + 2 || x > r.x + r.w - 2)) continue;
        for (const y of [r.y + 1, r.y + r.h - 1]) marks += `<circle cx="${x * S}" cy="${y * S}" r="3.600" fill="${INK}"/>`;
      }
    } else if (mark === 'tomb') marks += `<rect x="${cx - 9}" y="${r.y * S + 5}" width="18" height="${Math.min(26, r.h * S - 22)}" fill="#dfe8ea" stroke="${INK}" stroke-width="1.4"/>`;
    else if (mark === 'altar') marks += `<rect x="${cx - 16}" y="${r.y * S + 12}" width="32" height="9" fill="${INK}"/>`;
    else if (mark === 'water') marks += `<ellipse cx="${cx}" cy="${f(cy)}" rx="${f(r.w * S * 0.33)}" ry="${f(r.h * S * 0.27)}" fill="#a5d0e2" stroke="#3f87a8"/>`;
    else if (mark === 'rubble') for (let k = 0; k < 8; k++) marks += `<circle cx="${f(cx + rng.range(-0.38, 0.38) * r.w * S)}" cy="${f(cy + rng.range(-0.38, 0.38) * r.h * S)}" r="${f(rng.range(0.9, 2.6))}" fill="#46606f"/>`;
  }
  const labels = plan.rooms.map((r) => {
    const cx = (r.x + r.w / 2) * S;
    const cy = chambers[r.n]?.mark === 'tomb' ? (r.y + r.h) * S - 9 : (r.y + r.h / 2) * S;
    return `<g class="mark" data-room="${r.n}"><circle cx="${cx}" cy="${cy}" r="8.500" fill="${chambers[r.n]?.prize ? '#ecd05f' : '#fff'}" stroke="${INK}" stroke-width="1.2"/><text x="${cx}" y="${cy + 3.800}">${r.n + 1}</text></g>`;
  }).join('');

  const [x0, y0, x1, y1] = plan.box;
  return {
    box: [x0 * S, y0 * S, (x1 - x0) * S, (y1 - y0) * S],
    svg: `<path d="${hatch}" stroke="${INK}" stroke-width="1" fill="none" stroke-linecap="round"/>${outline}${floors}<path d="${grid}" stroke="#c3d3da" stroke-width=".7" fill="none"/>${marks}${labels}`,
  };
}

