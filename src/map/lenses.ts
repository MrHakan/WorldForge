import type { Chronicle } from '../chronicle/chronicle.ts';
import { INKS } from '../util/inks.ts';
import type { Ref } from '../sim/types.ts';
import type { Tint } from './terrain.ts';

export type Lens = 'land' | 'realms' | 'peoples' | 'faiths' | 'population' | 'trade';

export const LENSES: { id: Lens; name: string; hint: string }[] = [
  { id: 'realms', name: 'Realms', hint: 'Who rules where' },
  { id: 'land', name: 'Land', hint: 'Relief, climate and rivers' },
  { id: 'peoples', name: 'Peoples', hint: 'Language and custom' },
  { id: 'faiths', name: 'Faiths', hint: 'What people believe' },
  { id: 'population', name: 'Population', hint: 'People per square kilometre' },
  { id: 'trade', name: 'Trade', hint: 'Roads, sea lanes and what they carry' },
];

/** People per km², one hue from pale to dark. */
export const DENSITY: { upTo: number; color: string; label: string }[] = [
  { upTo: 2, color: '#f6ecd9', label: 'under 2' },
  { upTo: 5, color: '#f0d3b0', label: '2–5' },
  { upTo: 10, color: '#e4b086', label: '5–10' },
  { upTo: 18, color: '#cf855f', label: '10–18' },
  { upTo: 30, color: '#ad5a42', label: '18–30' },
  { upTo: Infinity, color: '#7c332c', label: 'over 30' },
];

/** One grid cell covers sixteen square kilometres. */
export const CELL_KM2 = 16;

const rgb = (hex: string): [number, number, number] => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
const INK_RGB = INKS.map(rgb);
const DENSITY_RGB = DENSITY.map((d) => rgb(d.color));

export interface LegendEntry {
  color: string;
  label: string;
  ref?: Ref;
}

export function densityClass(density: number): number {
  return DENSITY.findIndex((d) => density < d.upTo);
}

/** Colours for every province through one lens in one year. */
export function tintFor(c: Chronicle, lens: Lens, year: number, selected: Ref | null, owners: Int32Array): Tint {
  const { w } = c;
  const n = w.n;
  const data = new Uint8Array(n * 4 * 3);
  const chosen = new Set<number>();
  if (selected) {
    if (selected.kind === 'realm') owners.forEach((o, p) => o === selected.id && chosen.add(p));
    else if (selected.kind === 'province') chosen.add(selected.id);
    else if (selected.kind === 'faith' || selected.kind === 'culture') for (const p of c.spread(selected.kind, selected.id, year)) chosen.add(p);
    else if (selected.kind === 'plague') for (const [p, y] of w.plagues[selected.id].struck) if (y <= year) chosen.add(p);
  }
  for (let p = 0; p < n; p++) {
    let color: [number, number, number] = [200, 200, 195];
    let strength = 0;
    let group = 0;
    const owner = owners[p];
    if (lens === 'realms' || lens === 'land' || lens === 'trade') {
      group = owner + 1;
      if (owner >= 0) {
        color = INK_RGB[w.realms[owner].color];
        strength = lens === 'trade' ? 0.12 : 0.86;
      }
    } else if (lens === 'peoples') {
      const k = w.cultureLog.at(p, year);
      color = INK_RGB[w.cultures[k].color];
      group = k + 1;
      strength = 0.84;
    } else if (lens === 'faiths') {
      const k = w.faithLog.at(p, year);
      color = INK_RGB[w.faiths[k].color];
      group = k + 1;
      strength = w.faiths[k].kind === 'folk' ? 0.3 : 0.86;
    } else {
      const k = densityClass(c.popAt(p, year) / (w.land[p].area * CELL_KM2));
      color = DENSITY_RGB[k];
      group = k + 1;
      strength = 0.94;
    }
    const lit = chosen.has(p);
    if (lit && selected!.kind === 'province') group = 60000;
    const i = p * 4;
    data.set([...color, Math.round(strength * 255)], i);
    const occupier = lens === 'realms' || lens === 'land' ? w.occupierLog.at(p, year) : -1;
    data.set([group >> 8, group & 255, occupier >= 0 ? 255 : 0, lit ? 255 : 0], n * 4 + i);
    if (occupier >= 0) data.set([...INK_RGB[w.realms[occupier].color], 255], n * 8 + i);
  }
  return { data, count: n };
}

export function legendFor(c: Chronicle, lens: Lens, year: number): LegendEntry[] {
  const { w } = c;
  if (lens === 'population') return DENSITY.map((d) => ({ color: d.color, label: d.label }));
  if (lens === 'peoples' || lens === 'faiths') {
    const log = lens === 'peoples' ? w.cultureLog : w.faithLog;
    const count = new Map<number, number>();
    for (let p = 0; p < w.n; p++) count.set(log.at(p, year), (count.get(log.at(p, year)) ?? 0) + c.popAt(p, year));
    const kind = lens === 'peoples' ? 'culture' : 'faith';
    return [...count]
      .sort((a, b) => b[1] - a[1])
      .filter(([id]) => kind === 'culture' || w.faiths[id].kind !== 'folk')
      .slice(0, 9)
      .map(([id]) => ({ color: INKS[(kind === 'culture' ? w.cultures : w.faiths)[id].color], label: kind === 'culture' ? c.culture(id).text.replace(/^the /, '') : c.faith(id).text.replace(/^the /, ''), ref: { kind, id } as Ref }));
  }
  return [];
}
