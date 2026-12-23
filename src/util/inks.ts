import { clamp, pow } from './dmath.ts';

/**
 * Printing inks for realms, peoples and faiths, after the tints of mid-century school
 * atlases: pale enough to sit under black type, far enough apart to tell neighbours by.
 */
export const INKS = [
  '#e58a72', // salmon
  '#ecd05f', // lemon
  '#8fb56e', // sage
  '#a78fcb', // lilac
  '#f0ab58', // apricot
  '#5fb0a5', // verdigris
  '#d9789f', // rose
  '#c5c766', // lime wash
  '#7f93cf', // periwinkle
  '#c46a4c', // brick
  '#a5d0a0', // mint
  '#95698c', // plum
  '#caa27c', // buff
  '#f2b8a8', // shell
  '#7d9a5a', // moss
  '#d9a0d0', // orchid
] as const;

export type Lab = [number, number, number];

export function toLab(hex: string): Lab {
  const lin = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4);
  });
  const cube = (a: number, b: number, c: number) => pow(a * lin[0] + b * lin[1] + c * lin[2], 1 / 3);
  const l = cube(0.4122214708, 0.5363325363, 0.0514459929);
  const m = cube(0.2119034982, 0.6806995451, 0.1073969566);
  const s = cube(0.0883024619, 0.2817188376, 0.6299787005);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

const LABS = INKS.map(toLab);

const DISTANCE = LABS.map((a) =>
  LABS.map((b) => Math.sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]) + (a[2] - b[2]) * (a[2] - b[2]))),
);

/** The ink that stands out best from its neighbours, preferring ones little used elsewhere. */
export function chooseInk(near: number[], used: number[], tiebreak: (i: number) => number): number {
  let best = 0;
  let bestScore = -Infinity;
  for (let i = 0; i < INKS.length; i++) {
    let gap = 0.24;
    for (const n of near) gap = Math.min(gap, DISTANCE[i][n]);
    const crowd = used.reduce((c, u) => c + (u === i ? 1 : 0), 0);
    const score = gap - 0.035 * clamp(crowd, 0, 4) + 0.02 * tiebreak(i);
    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  }
  return best;
}
