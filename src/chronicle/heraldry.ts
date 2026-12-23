import { cos, sin } from '../util/dmath.ts';
import { mix, Rng } from '../util/rng.ts';
import type { FaithKind, House, Realm, Trait } from '../sim/types.ts';
import type { World } from '../sim/world.ts';

/** Arms that obey the one rule that matters: never metal on metal, nor colour on colour. */

const METALS = { Or: '#e8c447', Argent: '#f2f1ec' } as const;
const COLOURS = { Gules: '#b3322b', Azure: '#28568f', Vert: '#33714a', Sable: '#25282d', Purpure: '#6f4177' } as const;
type Tincture = keyof typeof METALS | keyof typeof COLOURS;
const paint = (t: Tincture): string => (METALS as Record<string, string>)[t] ?? (COLOURS as Record<string, string>)[t];
const isMetal = (t: Tincture): boolean => t in METALS;

const star = (points: number, inner: number): string => {
  // Coordinates only reach the screen, so ordinary trigonometry is fine here.
  const out: string[] = [];
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 ? inner : 46;
    const a = (Math.PI * i) / points - Math.PI / 2;
    out.push(`${(50 + r * cos(a)).toFixed(1)},${(50 + r * sin(a)).toFixed(1)}`);
  }
  return `M${out.join('L')}Z`;
};
const disc = (x: number, y: number, r: number): string => `M${x - r},${y}a${r},${r} 0 1,0 ${2 * r},0a${r},${r} 0 1,0 ${-2 * r},0Z`;

/** Charges drawn in a 100 × 100 box. */
const CHARGES: Record<string, { one: string; many: string; path: string }> = {
  mullet: { one: 'a mullet', many: 'mullets', path: star(5, 18) },
  estoile: { one: 'an estoile', many: 'estoiles', path: star(8, 20) },
  crescent: { one: 'a crescent', many: 'crescents', path: 'M12,28A42,42 0 1,0 88,28A36,36 0 0,1 12,28Z' },
  sun: { one: 'a sun in splendour', many: 'suns', path: `${star(16, 30)}` },
  tower: { one: 'a tower', many: 'towers', path: 'M22,8h12v10h10v-10h12v10h10v-10h12v26l-7,6v42h9v14h-60v-14h9v-42l-7,-6ZM43,96v-20a7,7 0 0,1 14,0v20Z' },
  tree: { one: 'an oak', many: 'oaks', path: `${disc(50, 28, 22)}${disc(28, 44, 18)}${disc(72, 44, 18)}M44,46h12v36l12,12h-36l12,-12Z` },
  key: { one: 'a key', many: 'keys', path: 'M50,4a18,18 0 0,1 7,34.500v57.500h-14v-6h-16v-12h16v-6h-11v-11h11v-22.500a18,18 0 0,1 7,-34.500ZM50,14a8,8 0 1,0 0.1,0Z' },
  sword: { one: 'a sword', many: 'swords', path: 'M50,2l7,10v52h19v9h-19v14l5,9h-24l5,-9v-14h-19v-9h19v-52Z' },
  crown: { one: 'a crown', many: 'crowns', path: `M10,78L6,30L28,52L50,18L72,52L94,30L90,78ZM12,82h76v10h-76Z${disc(50, 13, 6)}${disc(6, 25, 5)}${disc(94, 25, 5)}` },
  ship: { one: 'a ship', many: 'ships', path: 'M8,64h84c-3,18 -14,28 -28,28h-28c-14,0 -25,-10 -28,-28ZM46,6h7v54h-7ZM57,12c20,8 28,26 28,44h-28ZM42,16v40h-26c2,-16 10,-32 26,-40Z' },
  wheel: { one: 'a wheel', many: 'wheels', path: `${disc(50, 50, 45)}M50,50m-34,0a34,34 0 1,1 68,0a34,34 0 1,1 -68,0ZM46,17h8v66h-8ZM17,46h66v8h-66ZM24,29.600L29.600,24L76,70.400L70.400,76ZM70.400,24L76,29.600L29.600,76L24,70.400Z` },
  fish: { one: 'a fish naiant', many: 'fishes', path: 'M4,50C22,22 56,22 74,46L96,26C90,42 90,58 96,74L74,54C56,78 22,78 4,50ZM22,42a4,4 0 1,0 0.1,0Z' },
  mountain: { one: 'a mountain', many: 'mountains', path: 'M2,90L36,22L48,44L62,16L98,90ZM36,22L28,40L35,37L40,46L48,44Z' },
  flame: { one: 'a flame', many: 'flames', path: 'M50,4C58,24 84,38 80,66C78,86 64,96 50,96C36,96 22,86 20,66C19,52 28,46 30,32C38,38 40,46 40,52C48,42 52,26 50,4ZM50,58C42,66 38,72 40,80C42,88 58,88 60,80C62,72 56,68 50,58Z' },
  anchor: { one: 'an anchor', many: 'anchors', path: 'M50,4a11,11 0 0,1 5,20.800v9.200h17v9h-17v38c12,-2 20,-9 22,-20l-9,3l14,-20l12,21l-9,-3c-3,20 -17,31 -35,34c-18,-3 -32,-14 -35,-34l-9,3l12,-21l14,20l-9,-3c2,11 10,18 22,20v-38h-17v-9h17v-9.200a11,11 0 0,1 5,-20.800ZM50,10a5,5 0 1,0 0.1,0Z' },
  hammer: { one: 'a hammer', many: 'hammers', path: 'M16,12h58l12,12l-12,12h-20v60h-12v-60h-26Z' },
  arrow: { one: 'an arrow', many: 'arrows', path: 'M50,2l16,24h-11v48l13,12v12l-18,-13l-18,13v-12l13,-12v-48h-11Z' },
  leaf: { one: 'a leaf', many: 'leaves', path: 'M50,4C84,26 86,62 53,80v16h-6v-16C14,62 16,26 50,4ZM48,26v48h4v-48Z' },
  eagle: { one: 'an eagle displayed', many: 'eagles', path: 'M50,6c6,0 10,4 10,9l7,2l-7,4v9c10,-2 18,-8 24,-20c8,10 12,22 10,36l-8,-4l0,14l-9,-6l-2,13l-9,-8l-4,9l10,18l-12,-4l-10,16l-10,-16l-12,4l10,-18l-4,-9l-9,8l-2,-13l-9,6l0,-14l-8,4c-2,-14 2,-26 10,-36c6,12 14,18 24,20v-12c0,-6 4,-12 10,-12Z' },
  serpent: { one: 'a serpent', many: 'serpents', path: 'M30,10c24,-10 48,2 44,20c-4,18 -38,14 -40,26c-2,10 34,6 40,20c6,16 -26,24 -52,14l4,-9c16,6 36,2 34,-4c-3,-8 -40,-2 -40,-20c0,-20 38,-18 40,-28c2,-8 -14,-12 -26,-8c2,4 -2,8 -6,8c-8,0 -8,-14 2,-19Z' },
};

const LIKES: Record<Trait, string[]> = {
  martial: ['sword', 'tower', 'eagle', 'arrow'], mercantile: ['key', 'wheel', 'ship', 'crown'], seafaring: ['ship', 'anchor', 'fish', 'estoile'], devout: ['sun', 'flame', 'crescent', 'key'],
  scholarly: ['estoile', 'leaf', 'key', 'mullet'], pastoral: ['wheel', 'arrow', 'sun', 'eagle'], stoic: ['mountain', 'hammer', 'tree', 'tower'], proud: ['crown', 'eagle', 'mullet', 'serpent'],
};

const SHIELD = 'M3,3H97V54C97,84 74,104 50,115C26,104 3,84 3,54Z';

const FIELDS: { name: string; path: string }[] = [
  { name: '', path: '' }, { name: '', path: '' }, { name: '', path: '' },
  { name: 'per pale', path: 'M50,0H100V118H50Z' },
  { name: 'per fess', path: 'M0,56H100V118H0Z' },
  { name: 'per bend', path: 'M0,0L100,104V118H0Z' },
  { name: 'per chevron', path: 'M0,100L50,46L100,100V118H0Z' },
  { name: 'quarterly', path: 'M50,0H100V56H50ZM0,56H50V118H0Z' },
  { name: 'barry of six', path: 'M0,19H100V38H0ZM0,57H100V76H0ZM0,95H100V118H0Z' },
  { name: 'paly of six', path: 'M16.700,0H33.300V118H16.700ZM50,0H66.700V118H50ZM83.300,0H100V118H83.300Z' },
];

const ORDINARIES: { name: string; path: string; slots: [number, number, number][] }[] = [
  { name: '', path: '', slots: [[50, 52, 0.62]] },
  { name: '', path: '', slots: [[28, 32, 0.3], [72, 32, 0.3], [50, 78, 0.3]] },
  { name: 'a chief', path: 'M0,0H100V32H0Z', slots: [[50, 70, 0.52]] },
  { name: 'a fess', path: 'M0,42H100V68H0Z', slots: [[28, 23, 0.27], [72, 23, 0.27], [50, 88, 0.27]] },
  { name: 'a pale', path: 'M37,0H63V118H37Z', slots: [[19, 40, 0.27], [81, 40, 0.27]] },
  { name: 'a bend', path: 'M0,0H18L100,82V104L0,14Z', slots: [[72, 27, 0.3], [29, 78, 0.3]] },
  { name: 'a chevron', path: 'M50,38L100,86V108L50,62L0,108V86Z', slots: [[24, 28, 0.27], [76, 28, 0.27], [50, 88, 0.26]] },
  { name: 'a cross', path: 'M40,0H60V44H100V64H60V118H40V64H0V44H40Z', slots: [] },
  { name: 'a saltire', path: 'M0,0H14L50,42L86,0H100V14L62,54L100,96V112H88L50,68L12,112H0V96L38,54L0,14Z', slots: [] },
];

export interface Arms {
  svg: string;
  blazon: string;
}

function design(key: number, traits: Trait[], base?: Tincture): Arms {
  const rng = new Rng(key, 77);
  const colours = Object.keys(COLOURS) as Tincture[];
  const metals = Object.keys(METALS) as Tincture[];
  const main = base ?? (rng.chance(0.72) ? rng.pick(colours) : rng.pick(metals));
  const contrast = isMetal(main) ? rng.pick(colours) : rng.pick(metals);
  let field = rng.pick(FIELDS);
  let ordinary = rng.pick(ORDINARIES);
  // A divided field carries nothing on top: busy shields are hard to read at map size.
  if (field.name) ordinary = ORDINARIES[7 + rng.int(0, 1)];
  if (field.name && rng.chance(0.75)) ordinary = { name: '', path: '', slots: [] };
  if (!field.name && !ordinary.slots.length && rng.chance(0.4)) field = FIELDS[0];
  const pool = traits.flatMap((t) => LIKES[t]);
  const id = rng.chance(0.85) ? rng.pick(pool) : rng.pick(Object.keys(CHARGES));
  const charge = CHARGES[id];
  const parts = [`<rect width="100" height="118" fill="${paint(main)}"/>`];
  if (field.path) parts.push(`<path d="${field.path}" fill="${paint(contrast)}"/>`);
  if (ordinary.path) parts.push(`<path d="${ordinary.path}" fill="${field.path ? paint(isMetal(main) ? 'Sable' : 'Gules') : paint(contrast)}"/>`);
  for (const [x, y, s] of ordinary.slots) parts.push(`<path transform="translate(${x} ${y}) scale(${s}) translate(-50 -50)" d="${charge.path}" fill="${paint(contrast)}" fill-rule="evenodd"/>`);

  const n = ordinary.slots.length;
  const charges = n === 0 ? '' : n === 1 ? charge.one : `${n === 2 ? 'two' : 'three'} ${charge.many}`;
  const placed = ordinary.name && n ? `${ordinary.name} ${n === 1 ? 'and in base' : 'between'} ${charges} ${contrast}` : ordinary.name ? `${ordinary.name} ${field.name ? (isMetal(main) ? 'Sable' : 'Gules') : contrast}` : charges ? `${charges} ${contrast}` : '';
  const ground = field.name ? `${field.name.charAt(0).toUpperCase()}${field.name.slice(1)} ${main} and ${contrast}` : main;
  return { svg: parts.join(''), blazon: placed ? `${ground}, ${placed}` : ground };
}

const cache = new Map<string, Arms>();

export function realmArms(w: World, r: Realm): Arms {
  const id = `r${r.key}`;
  let a = cache.get(id);
  if (!a) cache.set(id, (a = design(r.key, w.cultures[r.culture].traits)));
  return a;
}

export function houseArms(w: World, h: House): Arms {
  const id = `h${h.key}`;
  let a = cache.get(id);
  if (!a) cache.set(id, (a = design(mix(h.key, 5), w.cultures[h.culture].traits)));
  return a;
}

let clip = 0;
/** Complete shield as an SVG string. */
export function shield(arms: Arms, size: number): string {
  const id = `sh${clip++}`;
  return `<svg class="shield" width="${size}" height="${Math.round(size * 1.18)}" viewBox="0 0 100 118" role="img" aria-label="Arms: ${arms.blazon}"><clipPath id="${id}"><path d="${SHIELD}"/></clipPath><g clip-path="url(#${id})">${arms.svg}</g><path d="${SHIELD}" fill="none" stroke="#14293a" stroke-width="4"/></svg>`;
}

const SIGNS: Record<FaithKind, string> = {
  folk: 'tree', sun: 'sun', 'one god': 'flame', 'two powers': 'crescent', ancestors: 'key', path: 'leaf', mysteries: 'serpent', covenant: 'estoile',
};
export function faithSign(kind: FaithKind, color: string, size: number): string {
  return `<svg class="sign" width="${size}" height="${size}" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="48" fill="${color}"/><path transform="translate(50 50) scale(.62) translate(-50 -50)" d="${CHARGES[SIGNS[kind]].path}" fill="#14293a" fill-rule="evenodd"/></svg>`;
}
