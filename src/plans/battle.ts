import type { Account, Side } from '../chronicle/battles.ts';
import type { Chronicle } from '../chronicle/chronicle.ts';
import { count } from '../chronicle/prose.ts';
import { INKS } from '../util/inks.ts';
import { cos, sin } from '../util/dmath.ts';
import { mix, Rng } from '../util/rng.ts';
import { escape, path, type Point } from './geometry.ts';

const INK = '#14293a';
const W = 900;
const H = 640;

/** A staff-map of a battle: who stood where, how many, and the move that settled it. */
export function drawBattle(c: Chronicle, a: Account): { svg: string; box: [number, number, number, number] } {
  const { w } = c;
  const { battle: b } = a;
  const q = w.land[b.province];
  const rng = new Rng(w.key, 610, mix(b.province, b.year, b.event));
  const f = (n: number) => Math.round(n * 10) / 10;
  const out: string[] = [];
  const dry = q.biome === 'desert' || q.biome === 'savanna' || q.biome === 'scrubland' || q.biome === 'steppe';
  const base = a.weather === 'snow' ? '#eef2f1' : dry ? '#efe3bf' : '#dbe6bf';
  const dark = a.weather === 'snow' ? '#d3dedd' : dry ? '#d9c48d' : '#b9cf96';
  out.push(`<rect x="-400" y="-300" width="${W + 800}" height="${H + 600}" fill="${base}"/>`);

  // --- Ground
  const trees = (cx: number, cy: number, rx: number, ry: number, n: number) => {
    for (let i = 0; i < n; i++) {
      const t = rng.range(0, 6.283);
      const r = Math.sqrt(rng.next());
      const [x, y] = [cx + cos(t) * rx * r, cy + sin(t) * ry * r];
      out.push(`<circle cx="${f(x)}" cy="${f(y)}" r="${f(rng.range(8, 14))}" fill="${dark}" stroke="#4c6b46" stroke-width="1"/>`);
    }
  };
  const hill = (cx: number, cy: number, rx: number, ry: number) => {
    for (let k = 0; k < 4; k++) {
      const s = 1 - k * 0.22;
      out.push(`<ellipse cx="${cx}" cy="${cy}" rx="${f(rx * s)}" ry="${f(ry * s)}" fill="${k % 2 ? base : dark}" opacity="${0.35 + k * 0.1}" stroke="#8d7a5c" stroke-width="1"/>`);
    }
    let ticks = '';
    for (let t = 0; t < 6.28; t += 0.09) ticks += `M${f(cx + cos(t) * rx)},${f(cy + sin(t) * ry)}L${f(cx + cos(t) * (rx + 12))},${f(cy + sin(t) * (ry + 10))}`;
    out.push(`<path d="${ticks}" stroke="#8d7a5c" stroke-width="1.2" fill="none"/>`);
  };
  const midline: Point[] = [];
  const phase = rng.range(0, 6);
  for (let x = -400; x <= W + 400; x += 25) midline.push([x, 318 + 18 * sin(x / 120 + phase) + 7 * sin(x / 41)]);
  const fords = [rng.range(250, 330), rng.range(560, 650)];
  const third = rng.chance(0.5) ? 95 : W - 95;
  switch (a.ground) {
    case 'river':
      out.push(`<path d="${path(midline, false)}" stroke="#1f5c7d" stroke-width="37" fill="none"/><path d="${path(midline, false)}" stroke="#a5d0e2" stroke-width="34" fill="none"/>`);
      for (const x of fords) out.push(`<path d="M${f(x - 12)},296V342M${f(x)},294V344M${f(x + 12)},296V342" stroke="#6b98ad" stroke-width="3" stroke-dasharray="4 5"/>`);
      break;
    case 'hill': hill(450, 165, 330, 105); break;
    case 'forest': trees(130, 300, 150, 210, 46); trees(780, 330, 140, 210, 46); break;
    case 'marsh': {
      let reeds = '';
      for (let i = 0; i < 130; i++) {
        const [x, y] = [rng.range(0, W), rng.range(210, 430)];
        if (Math.abs(x - 450) < 60) continue;
        reeds += `M${f(x - 9)},${f(y)}h18M${f(x - 3)},${f(y)}v-7M${f(x + 3)},${f(y)}v-7`;
      }
      out.push(`<rect x="-400" y="205" width="800" height="230" fill="#bcd6cf"/><rect x="505" y="205" width="800" height="230" fill="#bcd6cf"/><path d="${reeds}" stroke="#2f6670" stroke-width="1.4" fill="none"/>`);
      break;
    }
    case 'shore': out.push(`<path d="M${W * 0.72},-300C${W * 0.66},150 ${W * 0.8},380 ${W * 0.7},${H + 300}H${W + 400}V-300Z" fill="#a5d0e2" stroke="#1f5c7d" stroke-width="2"/>`); break;
    default: break;
  }
  if (a.ground !== 'forest' && !dry) for (let k = 0; k < 3; k++) trees(rng.chance(0.5) || a.ground === 'shore' ? rng.range(20, 120) : rng.range(780, 880), rng.chance(0.5) ? rng.range(60, 240) : rng.range(400, 580), 34, 26, 6);
  if (a.ground === 'open' || a.ground === 'river') hill(rng.pick([120, 770]), rng.pick([90, 545]), 80, 38);

  const [ink, foe] = [INKS[w.realms[a.attacker.realm].color], INKS[w.realms[a.defender.realm].color]];
  const unit = (x: number, y: number, color: string, state: 'stands' | 'broken' | 'hidden' = 'stands', turn = 0) =>
    `<g transform="translate(${f(x)} ${f(y)}) rotate(${turn})"><rect x="-26" y="-12" width="52" height="24" fill="${state === 'broken' ? 'none' : color}" stroke="${INK}" stroke-width="${state === 'broken' ? 1.4 : 2}" ${state === 'stands' ? '' : 'stroke-dasharray="5 4"'}/>${state === 'broken' ? '' : `<path d="M-26,-12L26,12" stroke="${INK}" stroke-width="1.2"/>`}</g>`;
  const arrow = (d: string, tip: Point, angle: number, color: string, width = 9) =>
    `<path d="${d}" fill="none" stroke="${INK}" stroke-width="${width + 3.5}" stroke-linecap="round"/><g transform="translate(${tip[0]} ${tip[1]}) rotate(${angle})"><path d="M-8,-${width + 7}L20,0L-8,${width + 7}Z" fill="${color}" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/></g><path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round"/>`;

  // --- Walls and siege lines, or two lines of battle.
  const siege = a.ground === 'walls';
  const units = (s: Side) => Math.max(3, Math.min(9, Math.round(2 + 7 * (s.men / Math.max(a.attacker.men, a.defender.men)))));
  const [na, nd] = [units(a.attacker), units(a.defender)];
  const winner = b.attackerWon ? ink : foe;
  const text = (x: number, y: number, s: string, cls: string) => `<text x="${x}" y="${y}" class="${cls}">${escape(s)}</text>`;

  if (siege) {
    out.push(`<circle cx="450" cy="235" r="142" fill="#f7f3e6" stroke="${INK}" stroke-width="7"/>`);
    for (let k = 0; k < 16; k++) out.push(`<circle cx="${f(450 + 142 * cos(k * 0.3927))}" cy="${f(235 + 142 * sin(k * 0.3927))}" r="8" fill="${INK}"/>`);
    for (let i = 0; i < 90; i++) {
      const t = rng.range(0, 6.283);
      const r = 118 * Math.sqrt(rng.range(0.05, 1));
      out.push(`<rect x="${f(450 + r * cos(t) - 7)}" y="${f(235 + r * sin(t) - 5)}" width="14" height="10" fill="#e2a088" stroke="#8d4433" stroke-width=".8" transform="rotate(${f(rng.range(0, 90))} ${f(450 + r * cos(t))} ${f(235 + r * sin(t))})"/>`);
    }
    out.push(`<path d="M${450 - 215},235A215,215 0 1,0 ${450 + 215},235" fill="none" stroke="#8d7a5c" stroke-width="7" stroke-dasharray="18 7"/>`);
    for (let i = 0; i < na; i++) {
      const t = 0.35 + (2.44 * i) / (na - 1);
      out.push(unit(450 + 262 * cos(t), 235 + 262 * sin(t), ink, b.attackerWon ? 'stands' : a.turn === 'hunger' ? 'broken' : 'stands', (t * 180) / Math.PI - 90));
    }
    for (let i = 0; i < nd; i++) {
      const t = 0.5 + (2.14 * i) / Math.max(1, nd - 1);
      out.push(unit(450 + 105 * cos(t), 235 + 105 * sin(t), foe, b.attackerWon ? 'broken' : 'stands', (t * 180) / Math.PI - 90));
    }
    if (a.turn === 'breach') out.push(`<path d="M424,368L476,368L468,384H432Z" fill="#f7f3e6"/>${arrow('M450,455V392', [450, 384], -90, ink, 12)}${b.attackerWon ? '' : `<path d="M400,345Q450,318 500,345" fill="none" stroke="${INK}" stroke-width="6"/>`}`);
    else out.push(`<path d="M450,470V600" stroke="${INK}" stroke-width="2.500" stroke-dasharray="3 7"/>${text(520, 575, b.attackerWon ? 'supplies' : 'supplies cut', 'note')}`);
  } else {
    const [ya, yd] = [a.ground === 'river' ? 420 : 430, a.ground === 'hill' ? 190 : a.ground === 'river' ? 215 : 205];
    const middle = a.ground === 'shore' ? 335 : 450;
    const spread = (n: number, i: number, wide: number) => middle + (i - (n - 1) / 2) * Math.min(76, wide / n);
    const loserIsAttacker = !b.attackerWon;
    for (let i = 0; i < na; i++) {
      const edge = i < na * 0.34 || i > na * 0.66 - 0.01;
      const gone = loserIsAttacker && (a.turn === 'centre' ? !edge : a.turn === 'flank' ? i < na / 2 : rng.chance(0.6));
      out.push(unit(spread(na, i, 620), ya + (i % 2 ? 6 : 0), ink, gone ? 'broken' : 'stands'));
    }
    for (let i = 0; i < nd; i++) {
      const edge = i < nd * 0.34 || i > nd * 0.66 - 0.01;
      const gone = !loserIsAttacker && (a.turn === 'centre' ? !edge : a.turn === 'flank' ? i < nd / 2 : rng.chance(0.6));
      out.push(unit(spread(nd, i, 620), yd - (i % 2 ? 6 : 0), foe, gone ? 'broken' : 'stands'));
    }
    const up = b.attackerWon;
    const [from, to] = up ? [ya, yd] : [yd, ya];
    const s = up ? -1 : 1;
    switch (a.turn) {
      case 'flank':
        out.push(unit(120, from - s * 55, winner), arrow(`M135,${from - s * 20}C60,${(from + to) / 2} 70,${to + s * 95} 235,${to + s * 62}`, [240, to + s * 60], -s * 12, winner));
        break;
      case 'centre':
      case 'charge': {
        const wide = a.turn === 'charge' ? 17 : 11;
        out.push(arrow(`M450,${from + s * 30}V${to + s * 42}`, [450, to + s * 48], s * 90, winner, wide));
        break;
      }
      case 'ambush':
        for (const [x, y, d] of [[95, 300, 1], [805, 325, -1]] as const) out.push(unit(x, y, winner, 'hidden', 90), arrow(`M${x + d * 30},${y}Q${x + d * 95},${y} ${x + d * 150},${to - s * 14}`, [x + d * 152, to - s * 10], d > 0 ? s * 38 : 180 - s * 38, winner));
        break;
      case 'crossing':
        out.push(b.attackerWon ? arrow(`M${third},${from}C${third},300 ${third},${to + 30} ${third < 450 ? third + 70 : third - 70},${to}`, [third < 450 ? third + 76 : third - 76, to], third < 450 ? 0 : 180, winner) : [0, 1].map((k) => arrow(`M${fords[k]},${ya - 28}V338`, [fords[k], 330], -90, ink, 7)).join(''));
        break;
      case 'stand':
        for (let k = 0; k < 5; k++) out.push(arrow(`M${270 + k * 90},${to - s * 34}V${f((from + to) / 2 + s * (18 - (k % 2) * 12))}`, [270 + k * 90, f((from + to) / 2 + s * (10 - (k % 2) * 12))], -s * 90, b.attackerWon ? foe : ink, 5));
        break;
      default: break;
    }
  }

  // --- Captions
  const cap = (s: Side, y: number, color: string) => {
    const name = c.realmName(w.realms[s.realm]);
    const line = `${c.person(s.commander).text}, about ${count(s.men)}`;
    const wide = Math.max(name.length * 13, line.length * 8.4) + 46;
    out.push(`<rect x="${450 - wide / 2}" y="${y}" width="${wide}" height="50" fill="#f7fafa" stroke="${INK}" stroke-width="1.500"/><rect x="${450 - wide / 2}" y="${y}" width="13" height="50" fill="${color}" stroke="${INK}" stroke-width="1.500"/>`, text(456, y + 22, name, 'side-name'), text(456, y + 41, line, 'side-line'));
  };
  cap(a.defender, siege ? 6 : 62, foe);
  cap(a.attacker, siege ? 565 : 535, ink);
  const sky = { clear: 'Clear', rain: 'Rain', snow: 'Snow', fog: 'Fog until noon', dust: 'Dust and wind', heat: 'Great heat' }[a.weather];
  out.push(`<g transform="translate(828 60)"><path d="M0,34V-20M-9,-8L0,-24L9,-8" stroke="${INK}" stroke-width="2.200" fill="none"/></g>`, text(828, 24, 'N', 'note'), text(828, 114, sky, 'note'));
  return { svg: out.join(''), box: [0, 0, W, H] };
}
