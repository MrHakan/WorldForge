import type { Chronicle } from '../chronicle/chronicle.ts';
import type { Person } from '../sim/types.ts';
import { INKS } from '../util/inks.ts';
import { clamp, lerp } from '../util/dmath.ts';
import { Rng } from '../util/rng.ts';

/** What runs in a family. Each trait comes from one parent or the other, and now and then from neither. */
const GENES = ['hair', 'red', 'width', 'jaw', 'noseLong', 'noseWide', 'eyes', 'iris', 'brow', 'mouth', 'curl', 'ears', 'chin'] as const;
type Gene = (typeof GENES)[number];
type Genes = Record<Gene, number> & { skin: number };

const memory = new WeakMap<Person, Genes>();

export function genesOf(c: Chronicle, p: Person): Genes {
  const known = memory.get(p);
  if (known) return known;
  const { w } = c;
  const rng = new Rng(p.key, 500);
  const father = p.father >= 0 ? genesOf(c, w.people[p.father]) : undefined;
  const mother = p.mother >= 0 ? genesOf(c, w.people[p.mother]) : undefined;
  const people = w.cultures[p.culture];
  const kin = new Rng(people.key, 501);
  // A people looks like where it came from: paler from cold hearths, darker from hot ones.
  const home = clamp((w.land[people.hearth].temp + 2) / 28);
  const out = { skin: father && mother ? clamp((father.skin + mother.skin) / 2 + rng.gauss() * 0.035) : clamp(home * 0.92 + rng.gauss() * 0.06) } as Genes;
  for (const g of GENES) {
    const usual = kin.next();
    const own = clamp(lerp(rng.next(), usual, g === 'hair' || g === 'curl' ? 0.6 : 0.3));
    const from = rng.next();
    out[g] = father && mother && from > 0.1 ? (from < 0.55 ? father[g] : mother[g]) : own;
  }
  out.hair = clamp(Math.max(out.hair, out.skin * 1.25));
  memory.set(p, out);
  return out;
}

const mixHex = (a: string, b: string, t: number): string => {
  const at = (h: string, i: number) => parseInt(h.slice(i, i + 2), 16);
  return `#${[1, 3, 5].map((i) => Math.round(lerp(at(a, i), at(b, i), clamp(t))).toString(16).padStart(2, '0')).join('')}`;
};
const ramp = (stops: string[], t: number): string => {
  const x = clamp(t) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(x));
  return mixHex(stops[i], stops[i + 1], x - i);
};
const SKINS = ['#f6dccb', '#eec3a2', '#d9a077', '#b57a50', '#8a5636', '#5f3a27'];
const HAIRS = ['#e3c27a', '#b98648', '#7c4e2c', '#4a2f22', '#241c1c'];
const EYES = ['#5b86a5', '#6f8f72', '#8a6a3e', '#4d3423'];
const INK = '#14293a';

/** A head and shoulders as they were in a given year, in flat inks like the arms beside them. */
export function portrait(c: Chronicle, id: number, year: number, size: number): string {
  const { w } = c;
  const p = w.people[id];
  const g = genesOf(c, p);
  const rng = new Rng(p.key, 502);
  const people = new Rng(w.cultures[p.culture].key, 503);
  const until = p.died >= 0 ? Math.min(p.died, year) : year;
  const age = Math.max(1, until - p.born);
  const child = clamp((17 - age) / 14);
  const old = clamp((age - 42) / 34);
  const role = p.roles.filter((x) => x.from <= until && (x.to < 0 || x.to >= until)).pop() ?? p.roles.filter((x) => x.from <= until).pop();
  const realm = role && role.realm >= 0 ? w.realms[role.realm] : undefined;
  const ink = realm ? INKS[realm.color] : INKS[w.cultures[p.culture].color];

  const skin = ramp(SKINS, g.skin);
  const shade = mixHex(skin, '#5a2f3c', 0.24);
  const line = mixHex(skin, '#2a1420', 0.72);
  const young = g.red > 0.86 && g.skin < 0.42 ? '#a8492a' : ramp(HAIRS, g.hair);
  const hair = mixHex(young, '#e6e6e2', Math.max(0, old * 1.25 - 0.12));
  const hairDark = mixHex(hair, INK, 0.3);

  // Head: a child's is rounder, sits lower and has larger eyes.
  const top = 28 + child * 11;
  const half = (21.5 + g.width * 5.5) * (1 - child * 0.08);
  const jaw = (12 + g.jaw * 7.5) * (p.female ? 0.86 : 1) * (1 + child * 0.12);
  const chin = 91 + g.chin * 6 - child * 3;
  const cheek = 66 + child * 3;
  const face = `M60,${top}C${60 + half * 0.8},${top} ${60 + half},${top + 14} ${60 + half},${cheek - 12}C${60 + half},${cheek + 8} ${60 + jaw + 3},${chin - 9} ${60 + jaw * 0.62},${chin - 3}C${60 + jaw * 0.3},${chin + 1.5} ${60 - jaw * 0.3},${chin + 1.5} ${60 - jaw * 0.62},${chin - 3}C${60 - jaw - 3},${chin - 9} ${60 - half},${cheek + 8} ${60 - half},${cheek - 12}C${60 - half},${top + 14} ${60 - half * 0.8},${top} 60,${top}Z`;
  const eyeY = 62 + child * 5;
  const eyeX = half * 0.44;
  const eye = 3.1 + g.eyes * 1.3 + child * 1.1;
  const noseY = eyeY + 11 + g.noseLong * 6 - child * 6;
  const mouthY = noseY + 8.5 - child * 1.5;
  const uid = `p${id}y${until}s${size}`;
  const parts: string[] = [];

  parts.push(`<rect width="120" height="140" fill="${mixHex(ink, '#ffffff', 0.34)}"/>`);

  // --- What falls behind the head.
  const long = p.female ? age > 3 : people.chance(0.5) || rng.chance(0.25);
  const veiled = p.female && people.chance(0.3) && age > 16;
  const curly = g.curl > 0.62;
  const bald = !p.female && old > 0.15 && g.ears > 0.5;
  if (long && !bald) {
    const fall = p.female ? 118 : 100;
    parts.push(curly
      ? `<path d="M60,${top - 9}C${28},${top - 8} ${24},${top + 34} ${26},${fall - 16}C22,${fall} 40,${fall + 5} 60,${fall - 4}C80,${fall + 5} 98,${fall} 94,${fall - 16}C96,${top + 34} 92,${top - 8} 60,${top - 9}Z" fill="${hairDark}"/>`
      : `<path d="M60,${top - 6}C${34},${top - 6} ${32},${top + 30} ${33},${fall}L${87},${fall}C88,${top + 30} 86,${top - 6} 60,${top - 6}Z" fill="${hairDark}"/>`);
  }
  if (veiled) parts.push(`<path d="M60,${top - 10}C24,${top - 8} 26,${top + 40} 18,132H102C94,${top + 40} 96,${top - 8} 60,${top - 10}Z" fill="${mixHex(ink, INK, 0.25)}"/>`);

  // --- Shoulders. Dress follows the people, richness the office.
  const cloth = mixHex(ink, INK, 0.42 + people.next() * 0.2);
  const trim = mixHex(ink, '#fff6dc', 0.55);
  const wide = 34 + (p.female ? 4 : 10) - child * 12;
  parts.push(`<path d="M${60 - 9},${chin - 12}V${chin + 14}H${60 + 9}V${chin - 12}Z" fill="${shade}"/>`);
  parts.push(`<path d="M${60 - wide - 8},142C${60 - wide - 6},${116 + child * 8} ${60 - wide + 4},${112 + child * 8} ${60 - 13},${chin + 9}C${60 - 6},${chin + 17} ${60 + 6},${chin + 17} ${60 + 13},${chin + 9}C${60 + wide - 4},${112 + child * 8} ${60 + wide + 6},${116 + child * 8} ${60 + wide + 8},142Z" fill="${cloth}"/>`);
  const collar = people.int(0, 3);
  if (collar === 0) parts.push(`<path d="M47,${chin + 8}C52,${chin + 20} 68,${chin + 20} 73,${chin + 8}L78,${chin + 13}C70,${chin + 29} 50,${chin + 29} 42,${chin + 13}Z" fill="${trim}"/>`);
  else if (collar === 1) parts.push(`<path d="M46,${chin + 9}L60,142L74,${chin + 9}L80,${chin + 13}L66,142H54L40,${chin + 13}Z" fill="${trim}"/>`);
  else if (collar === 2) parts.push(`<path d="M44,${chin + 10}H76V${chin + 17}H44Z" fill="${trim}"/>${[48, 54, 60, 66, 72].map((x) => `<circle cx="${x}" cy="${chin + 22}" r="1.700" fill="${trim}"/>`).join('')}`);
  else parts.push(`<path d="M42,${chin + 12}C52,${chin + 24} 68,${chin + 24} 78,${chin + 12}" stroke="${trim}" stroke-width="3" fill="none"/><circle cx="60" cy="${chin + 24}" r="4" fill="${trim}" stroke="${INK}"/>`);

  // --- Ears and face, lit from the left like the map.
  const ear = 3.2 + g.ears * 2.2;
  if (!veiled) for (const s of [-1, 1]) parts.push(`<ellipse cx="${60 + s * (half + 0.5)}" cy="${eyeY + 5}" rx="${ear * 0.62}" ry="${ear + 1.5}" fill="${s > 0 ? shade : skin}"/>`);
  parts.push(`<clipPath id="${uid}"><path d="${face}"/></clipPath><path d="${face}" fill="${skin}"/><g clip-path="url(#${uid})"><path d="M66,${top - 5}C${74},${eyeY} ${72},${chin - 12} ${62},${chin + 4}H100V${top - 5}Z" fill="${shade}" opacity=".62"/>`);

  // --- Beard, under the features.
  const beard = !p.female && age > 19 ? Math.floor(new Rng(p.key, 504).next() * 0.7 * 5 + people.next() * 0.3 * 5) : 0;
  if (beard >= 2) {
    const low = beard === 4 ? chin + 13 : chin + 4;
    parts.push(`<path d="M${60 - half - 2},${eyeY + 8}C${60 - half + 5},${mouthY - 3} ${60 - 11},${mouthY - 5} 60,${mouthY - 4}C${60 + 11},${mouthY - 5} ${60 + half - 5},${mouthY - 3} ${60 + half + 2},${eyeY + 8}V${chin + 8}H${60 - half - 2}Z" fill="${hair}"/>`);
    parts.push('</g>');
    if (beard === 4) parts.push(`<path d="M${60 - jaw * 0.85},${chin - 7}C${60 - jaw * 0.7},${low + 2} ${60 - 4},${low + 6} 60,${low + 6}C${60 + 4},${low + 6} ${60 + jaw * 0.7},${low + 2} ${60 + jaw * 0.85},${chin - 7}Z" fill="${hair}"/>`);
  } else parts.push('</g>');

  // --- Features.
  const lid = clamp(g.brow * 0.6 + old * 0.5);
  for (const s of [-1, 1]) {
    const x = 60 + s * eyeX;
    parts.push(`<path d="M${x - eye * 1.35},${eyeY}Q${x},${eyeY - eye * 1.35} ${x + eye * 1.35},${eyeY}Q${x},${eyeY + eye * 1.05} ${x - eye * 1.35},${eyeY}Z" fill="#fbfaf4"/><circle cx="${x}" cy="${eyeY - 0.2}" r="${eye * 0.62}" fill="${ramp(EYES, Math.max(g.iris, g.skin * 1.4))}"/><circle cx="${x}" cy="${eyeY - 0.2}" r="${eye * 0.28}" fill="#14161a"/>`);
    parts.push(`<path d="M${x - eye * 1.5},${eyeY + 0.3}Q${x},${eyeY - eye * 1.5 + lid * 1.2} ${x + eye * 1.5},${eyeY + 0.3}" stroke="${line}" stroke-width="${1.1 + lid * 0.9}" fill="none" stroke-linecap="round"/>`);
    const tilt = p.temper === 'warlike' || p.temper === 'cold' || p.temper === 'proud' ? 1.8 : p.temper === 'timid' || p.temper === 'grave' ? -1.6 : 0;
    parts.push(`<path d="M${x - s * eye * 1.3},${eyeY - eye * 1.75 + tilt}Q${x + s * 1},${eyeY - eye * 2.5} ${x + s * eye * 1.75},${eyeY - eye * 1.6}" stroke="${mixHex(hairDark, line, 0.3)}" stroke-width="${((p.female ? 1.2 : 1.7) + g.brow * 1.7) * (1 - child * 0.55)}" fill="none" stroke-linecap="round"/>`);
  }
  const wing = 2.6 + g.noseWide * 2.8 - child;
  parts.push(`<path d="M${61.5},${eyeY + 1}C${63.5 + g.noseLong * 2},${noseY - 6} ${64.5 + g.noseLong * 1.5},${noseY - 2} ${60 + wing},${noseY}Q60,${noseY + 2.8} ${60 - wing},${noseY}" stroke="${line}" stroke-width="1.300" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`);
  const mouth = 5.4 + g.mouth * 3.2 - child * 1.4;
  const mood = p.temper === 'beloved' || p.temper === 'curious' ? 1.6 : p.temper === 'cold' || p.temper === 'grave' ? -1.3 : 0.2;
  const lip = mixHex(skin, p.female ? '#a8404a' : '#8d4a48', p.female ? 0.55 : 0.38);
  parts.push(`<path d="M${60 - mouth},${mouthY - mood}Q${57},${mouthY - 2} 60,${mouthY - 0.7}Q${63},${mouthY - 2} ${60 + mouth},${mouthY - mood}Q60,${mouthY + 4.6 + mood * 0.5} ${60 - mouth},${mouthY - mood}Z" fill="${lip}"/><path d="M${60 - mouth},${mouthY - mood}Q60,${mouthY + 1.2 + mood} ${60 + mouth},${mouthY - mood}" stroke="${line}" stroke-width="1" fill="none"/>`);
  if (beard === 1 || beard >= 3) parts.push(`<path d="M${60 - mouth - 3},${mouthY + 1}Q${60 - 4},${mouthY - 6} 60,${mouthY - 3.4}Q${60 + 4},${mouthY - 6} ${60 + mouth + 3},${mouthY + 1}Q${60 + 5},${mouthY - 1.4} 60,${mouthY - 1.2}Q${60 - 5},${mouthY - 1.4} ${60 - mouth - 3},${mouthY + 1}Z" fill="${hairDark}"/>`);
  if (old > 0.2) {
    const deep = `stroke="${line}" stroke-width=".9" fill="none" opacity="${0.25 + old * 0.5}" stroke-linecap="round"`;
    parts.push(`<path d="M${60 - wing - 3},${noseY}Q${60 - wing - 6},${mouthY - 3} ${60 - mouth - 3},${mouthY + 2}M${60 + wing + 3},${noseY}Q${60 + wing + 6},${mouthY - 3} ${60 + mouth + 3},${mouthY + 2}" ${deep}/><path d="M${60 - 11},${eyeY - 15}Q60,${eyeY - 17} ${60 + 11},${eyeY - 15}M${60 - 9},${eyeY - 19}Q60,${eyeY - 21} ${60 + 9},${eyeY - 19}" ${deep}/>`);
    for (const s of [-1, 1]) parts.push(`<path d="M${60 + s * (eyeX - eye)},${eyeY + eye + 1.6}Q${60 + s * eyeX},${eyeY + eye + 3.4} ${60 + s * (eyeX + eye)},${eyeY + eye + 1.4}" ${deep}/>`);
  }

  // --- Hair in front.
  if (bald) {
    for (const s of [-1, 1]) parts.push(`<path d="M${60 + s * (half - 2)},${eyeY - 12}Q${60 + s * (half + 5)},${eyeY - 4} ${60 + s * (half + 1)},${eyeY + 8}Q${60 + s * (half - 1)},${eyeY - 2} ${60 + s * (half - 2)},${eyeY - 12}Z" fill="${hair}"/>`);
  } else {
    const line1 = eyeY - 17 - old * 2 + child * 2;
    const part = rng.pick([-9, 0, 8]);
    parts.push(curly
      ? `<path d="M${60 - half - 3},${eyeY - 2}C${60 - half - 9},${top - 4} ${60 - 14},${top - 14} 60,${top - 12}C${60 + 14},${top - 14} ${60 + half + 9},${top - 4} ${60 + half + 3},${eyeY - 2}C${60 + half - 1},${line1 + 5} ${60 + 13},${line1 - 3} ${60 + 7},${line1 + 2}C${60 + 2},${line1 - 3} ${60 - 5},${line1 - 3} ${60 - 9},${line1 + 2}C${60 - 15},${line1 - 2} ${60 - half + 2},${line1 + 5} ${60 - half - 3},${eyeY - 2}Z" fill="${hair}"/>`
      : `<path d="M${60 - half - 2},${eyeY + (long ? 6 : -2)}C${60 - half - 5},${top - 1} ${60 - 16},${top - 9} 60,${top - 8}C${60 + 16},${top - 9} ${60 + half + 5},${top - 1} ${60 + half + 2},${eyeY + (long ? 6 : -2)}C${60 + half - 1},${line1 + 6} ${60 + part + 12},${line1} ${60 + part},${line1 - 5}C${60 + part - 11},${line1 + 1} ${60 - half + 2},${line1 + 5} ${60 - half - 2},${eyeY + (long ? 6 : -2)}Z" fill="${hair}"/>`);
  }
  if (veiled) parts.push(`<path d="M${60 - half - 6},${eyeY + 20}C${60 - half - 9},${top - 6} ${60 - 14},${top - 12} 60,${top - 11}C${60 + 14},${top - 12} ${60 + half + 9},${top - 6} ${60 + half + 6},${eyeY + 20}C${60 + half + 2},${top + 14} ${60 + 14},${top + 1} 60,${top + 1}C${60 - 14},${top + 1} ${60 - half - 2},${top + 14} ${60 - half - 6},${eyeY + 20}Z" fill="${mixHex(ink, INK, 0.12)}"/>`);

  // --- What they wear on their head says what they do.
  const brow = top + 4;
  const gold = '#e8c447';
  const rim = `stroke="${INK}" stroke-width="1.200" stroke-linejoin="round"`;
  if (role?.kind === 'ruler' && realm) {
    const kind = c.governmentAt(realm, until);
    if (kind === 'empire') parts.push(`<path d="M${60 - half - 2},${brow}L${60 - half - 5},${brow - 17}L${60 - 14},${brow - 9}L${60 - 10},${brow - 22}L60,${brow - 11}L${60 + 10},${brow - 22}L${60 + 14},${brow - 9}L${60 + half + 5},${brow - 17}L${60 + half + 2},${brow}Q60,${brow - 6} ${60 - half - 2},${brow}Z" fill="${gold}" ${rim}/><circle cx="60" cy="${brow - 7}" r="2.600" fill="#b3322b"/>`);
    else if (kind === 'kingdom') parts.push(`<path d="M${60 - half - 1},${brow + 1}L${60 - half - 3},${brow - 11}L${60 - 11},${brow - 5}L60,${brow - 15}L${60 + 11},${brow - 5}L${60 + half + 3},${brow - 11}L${60 + half + 1},${brow + 1}Q60,${brow - 5} ${60 - half - 1},${brow + 1}Z" fill="${gold}" ${rim}/>`);
    else if (kind === 'theocracy') parts.push(`<path d="M${60 - 17},${brow - 1}C${60 - 19},${brow - 18} ${60 - 6},${brow - 25} 60,${brow - 30}C${60 + 6},${brow - 25} ${60 + 19},${brow - 18} ${60 + 17},${brow - 1}Q60,${brow - 7} ${60 - 17},${brow - 1}Z" fill="#f4f1e6" ${rim}/><path d="M60,${brow - 26}V${brow - 5}" stroke="${ink}" stroke-width="4"/>`);
    else if (kind === 'khanate') parts.push(`<path d="M${60 - half - 4},${brow + 5}C${60 - half - 4},${brow - 8} ${60 - 12},${brow - 13} 60,${brow - 26}C${60 + 12},${brow - 13} ${60 + half + 4},${brow - 8} ${60 + half + 4},${brow + 5}Q60,${brow - 5} ${60 - half - 4},${brow + 5}Z" fill="${mixHex(ink, INK, 0.3)}" ${rim}/><path d="M${60 - half - 5},${brow + 6}Q60,${brow - 5} ${60 + half + 5},${brow + 6}V${brow - 1}Q60,${brow - 11} ${60 - half - 5},${brow - 1}Z" fill="#8a6a4a" ${rim}/>`);
    else if (kind === 'republic') parts.push(`<path d="M${60 - half - 1},${brow + 2}C${60 - half - 4},${brow - 17} ${60 + half + 4},${brow - 17} ${60 + half + 1},${brow + 2}Q60,${brow - 5} ${60 - half - 1},${brow + 2}Z" fill="${mixHex(ink, INK, 0.45)}" ${rim}/>`);
    else parts.push(`<path d="M${60 - half - 1},${brow + 3}Q60,${brow - 5} ${60 + half + 1},${brow + 3}" stroke="${gold}" stroke-width="3.500" fill="none"/>`);
  } else if (role?.kind === 'commander') {
    parts.push(`<path d="M${60 - half - 3},${eyeY - 5}C${60 - half - 6},${top - 12} ${60 - 10},${top - 17} 60,${top - 17}C${60 + 10},${top - 17} ${60 + half + 6},${top - 12} ${60 + half + 3},${eyeY - 5}L${60 + half - 1},${eyeY - 10}Q60,${eyeY - 20} ${60 - half + 1},${eyeY - 10}Z" fill="#a9b6bd" ${rim}/><path d="M60,${top - 17}V${eyeY - 14}" stroke="${INK}" stroke-width="1.200"/>`);
  } else if (role?.kind === 'prophet') {
    parts.push(`<circle cx="60" cy="${eyeY - 6}" r="43" fill="none" stroke="${gold}" stroke-width="2.200" opacity=".85"/>`);
  } else if (role?.kind === 'scholar') {
    parts.push(`<path d="M${60 - half - 2},${brow + 3}C${60 - half - 6},${brow - 12} ${60 + half + 12},${brow - 17} ${60 + half + 5},${brow + 3}Q60,${brow - 4} ${60 - half - 2},${brow + 3}Z" fill="${INK}"/>`);
  } else if (role?.kind === 'explorer') {
    parts.push(`<path d="M${60 - half - 13},${brow + 4}Q60,${brow - 11} ${60 + half + 13},${brow + 4}Q${60 + 17},${brow - 3} ${60 + 15},${brow - 7}C${60 + 12},${brow - 20} ${60 - 12},${brow - 20} ${60 - 15},${brow - 7}Q${60 - 17},${brow - 3} ${60 - half - 13},${brow + 4}Z" fill="#6d5138" ${rim}/>`);
  } else if (role?.kind === 'consort') {
    parts.push(`<path d="M${60 - half},${brow + 3}Q60,${brow - 4} ${60 + half},${brow + 3}" stroke="${gold}" stroke-width="2.200" fill="none"/><circle cx="60" cy="${brow - 1}" r="2.200" fill="${gold}" stroke="${INK}" stroke-width=".8"/>`);
  }
  const name = c.person(id).text.replace(/[&<>"']/g, '');
  return `<svg class="portrait" width="${size}" height="${Math.round((size * 7) / 6)}" viewBox="0 0 120 140" role="img" aria-label="Portrait of ${name}">${parts.join('')}<rect x="1" y="1" width="118" height="138" fill="none" stroke="${INK}" stroke-width="2"/></svg>`;
}
