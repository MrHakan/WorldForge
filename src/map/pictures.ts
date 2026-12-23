import type { SpotKind } from '../chronicle/places.ts';
import { Rng } from '../util/rng.ts';

/** Little drawings for the map, in the manner of old atlases: a town looks like a town. */

const INK = '#14293a';
const WALL = '#fbf8ee';
const ROOF = '#cd7a60';
const DARK = '#a9563f';

type Ctx = CanvasRenderingContext2D;

const fill = (c: Ctx, points: number[], color: string, line = true): void => {
  c.beginPath();
  for (let i = 0; i < points.length; i += 2) c[i ? 'lineTo' : 'moveTo'](points[i], points[i + 1]);
  c.closePath();
  c.fillStyle = color;
  c.fill();
  if (line) c.stroke();
};

function house(c: Ctx, x: number, y: number, w: number, h: number, roof = ROOF): void {
  fill(c, [x - w, y, x - w, y - h, x + w, y - h, x + w, y], WALL);
  fill(c, [x - w * 1.2, y - h, x - w * 0.45, y - h * 1.95, x + w * 0.55, y - h * 1.95, x + w * 1.2, y - h], roof);
}
function tower(c: Ctx, x: number, y: number, w: number, h: number, spire: string | null): void {
  fill(c, [x - w, y, x - w, y - h, x + w, y - h, x + w, y], WALL);
  if (spire) fill(c, [x - w * 1.25, y - h, x, y - h - w * 3.4, x + w * 1.25, y - h], spire);
  else fill(c, [x - w * 1.3, y - h, x - w * 1.3, y - h - w * 1.3, x - w * 0.5, y - h - w * 1.3, x - w * 0.5, y - h - w * 0.6, x + w * 0.5, y - h - w * 0.6, x + w * 0.5, y - h - w * 1.3, x + w * 1.3, y - h - w * 1.3, x + w * 1.3, y - h], WALL);
}

/** Draw a settlement. Returns how far it reaches to each side and upwards. */
export function townPicture(c: Ctx, x: number, y: number, scale: number, size: number, key: number, capital: boolean, flag: string): { half: number; up: number } {
  const rng = new Rng(key, 800);
  c.save();
  c.translate(x, y + 3 * scale);
  c.scale(scale, scale);
  c.strokeStyle = INK;
  c.lineWidth = 0.8;
  c.lineJoin = 'round';
  const tier = size > 60000 ? 4 : size > 20000 ? 3 : size > 6000 ? 2 : 1;
  const half = [0, 6.5, 10.5, 15, 19][tier];
  // A pale ground keeps the drawing clear of whatever it stands on.
  c.fillStyle = 'rgba(250,250,244,.55)';
  c.beginPath();
  c.ellipse(0, 0.5, half + 3, 4.2 + tier * 0.7, 0, 0, 7);
  c.fill();
  const row = (n: number, base: number, wide: number, big: number) => {
    for (let i = 0; i < n; i++) house(c, (i - (n - 1) / 2) * wide + rng.range(-0.5, 0.5), base + rng.range(-0.5, 0.5), big * rng.range(0.85, 1.1), big * rng.range(0.9, 1.25), rng.chance(0.3) ? DARK : ROOF);
  };
  if (tier === 1) {
    row(2, -1.6, 5, 1.9);
    row(1, 1.4, 1, 2.1);
    if (capital) tower(c, 5.2, 0.4, 1.4, 6.5, null);
  } else {
    if (tier >= 3) row(tier + 1, -4.6, 5.2, 2);
    row(tier + 1, -1.8, 5, 2.2);
    tower(c, rng.pick([-4, 0, 4]), -1.2, 1.5, 6 + tier * 1.4, '#7f97a3');
    if (tier === 4) tower(c, rng.pick([-10, 9]), -2, 1.4, 9, '#7f97a3');
    if (capital) {
      fill(c, [-4, -3.4, -4, -9, 4, -9, 4, -3.4], WALL);
      tower(c, -4.6, -3, 1.6, 9.5, null);
      tower(c, 4.6, -3, 1.6, 9.5, null);
    }
    row(tier, 1, 5.4, 2.2);
    if (tier >= 3) {
      const w = half - 0.5;
      fill(c, [-w, 4.4, -w, 1.4, w, 1.4, w, 4.4], WALL);
      for (let i = -w + 2; i < w; i += 2.6) fill(c, [i, 1.4, i, 0.3, i + 1.2, 0.3, i + 1.2, 1.4], WALL);
      fill(c, [-1.4, 4.4, -1.4, 2.6, 0, 1.9, 1.4, 2.6, 1.4, 4.4], INK, false);
      tower(c, -w, 4.6, 1.5, 5.2, null);
      tower(c, w, 4.6, 1.5, 5.2, null);
    }
  }
  const top = tier === 1 ? 10 : 15 + tier * 2.4;
  if (capital) {
    const fx = tier === 1 ? 5.2 : 0;
    const base = tier === 1 ? -7.6 : -9;
    c.beginPath();
    c.moveTo(fx, base);
    c.lineTo(fx, base - 8);
    c.stroke();
    fill(c, [fx, base - 8, fx + 7, base - 6.2, fx, base - 4.2], flag);
  }
  c.restore();
  return { half: (half + 3) * scale, up: (capital ? top + 2 : top - 3) * scale };
}

export function spotPicture(c: Ctx, kind: SpotKind, x: number, y: number, s: number): void {
  c.save();
  c.translate(x, y);
  c.scale(s, s);
  c.strokeStyle = INK;
  c.lineWidth = 1;
  c.lineJoin = 'round';
  c.lineCap = 'round';
  const stroke = (d: string, color = INK, width = 1) => {
    c.strokeStyle = color;
    c.lineWidth = width;
    c.stroke(new Path2D(d));
  };
  switch (kind) {
    case 'village':
      c.lineWidth = 0.8;
      house(c, -2.1, 1.2, 1.7, 1.8);
      house(c, 2.3, 2, 1.6, 1.7, DARK);
      break;
    case 'deserted':
      stroke('M-4,2V-1.5M-4,-1.5L-2,-3M1,2.5V0L3,-1.5L5,0V2.5', '#6a7b83', 0.9);
      break;
    case 'peak': fill(c, [-4.2, 3, 0, -4, 4.2, 3], INK); fill(c, [-1.4, -1.7, 0, -4, 1.4, -1.7, 0.2, -0.9], '#fff', false); break;
    case 'pass': stroke('M-4.5,-4Q-1,0 -4.5,4M4.5,-4Q1,0 4.5,4', 'rgba(250,250,244,.9)', 3.4); stroke('M-4.5,-4Q-1,0 -4.5,4M4.5,-4Q1,0 4.5,4', '#5c3f33', 1.6); break;
    case 'mine': stroke('M-3.5,3.5L3,-3M3.5,3.5L-3,-3', 'rgba(250,250,244,.9)', 4); stroke('M-3.5,3.5L3,-3M3.5,3.5L-3,-3M1,-4.5L4.5,-1M-1,-4.5L-4.5,-1', INK, 1.5); break;
    case 'crop':
      for (const [dx, dy] of [[-3.4, 1.5], [0, -1], [3.4, 1.5]]) {
        c.beginPath();
        c.arc(dx, dy, 1.9, 0, 7);
        c.fillStyle = '#7da05c';
        c.fill();
        c.lineWidth = 0.7;
        c.stroke();
      }
      break;
    case 'castle': tower(c, 0, 4, 3, 6, null); tower(c, 4.2, 4, 1.4, 4.4, null); fill(c, [-0.9, 4, -0.9, 1.8, 0.9, 1.8, 0.9, 4], INK, false); break;
    case 'monastery': house(c, 1.8, 3.4, 3, 2.6, '#7f97a3'); tower(c, -2.6, 3.4, 1.3, 5.6, '#7f97a3'); break;
    case 'bridge': stroke('M-6,1.5Q0,-4.5 6,1.5', WALL, 4.2); stroke('M-6,3Q0,-3 6,3M-6,-.5Q0,-6.5 6,-.5', INK, 1.1); break;
    case 'field': stroke('M-3.6,3.6L3.6,-3.6M3.6,3.6L-3.6,-3.6M-4,1.4L-1.4,4M4,1.4L1.4,4', 'rgba(250,250,244,.85)', 3); stroke('M-3.6,3.6L3.6,-3.6M3.6,3.6L-3.6,-3.6M-4,1.4L-1.4,4M4,1.4L1.4,4', '#7c3b34', 1.1); break;
    case 'ruin': fill(c, [-4.5, 4, -4.5, -3, -2.6, -1.8, -2.6, 4], WALL); fill(c, [2, 4, 2, -0.4, 3.2, -2.4, 4.4, -1, 4.4, 4], WALL); stroke('M-1.4,4L.5,2.6', INK, 1); break;
    case 'mound': fill(c, [-6, 3.6, -3.6, -0.6, 0, -2.4, 3.6, -0.6, 6, 3.6], '#b9cf96'); fill(c, [-1.3, 3.6, -1.3, 0.8, 1.3, 0.8, 1.3, 3.6], INK, false); break;
  }
  c.restore();
}
