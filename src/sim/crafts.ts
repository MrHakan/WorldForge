import type { Trait } from './types.ts';

export interface Craft {
  name: string;
  /** Completes "learned …". */
  gerund: string;
  needs: number[];
  /** Earliest plausible year, so that ages follow one another. */
  from: number;
  field: 'land' | 'war' | 'sea' | 'state' | 'mind';
  power: number;
  likes?: Trait;
}

/** What peoples can learn. Order matters only for `needs`; at most 31 fit in the bit set. */
export const CRAFTS: Craft[] = [
  { name: 'irrigation', gerund: 'to lead rivers into their fields', needs: [], from: 0, field: 'land', power: 0.13 },
  { name: 'bronze casting', gerund: 'to cast bronze', needs: [], from: 0, field: 'war', power: 0.1 },
  { name: 'writing', gerund: 'to set speech down in signs', needs: [], from: 25, field: 'state', power: 1, likes: 'scholarly' },
  { name: 'the keel', gerund: 'to lay down keeled ships', needs: [], from: 20, field: 'sea', power: 1, likes: 'seafaring' },
  { name: 'iron smelting', gerund: 'to win iron from stone', needs: [1], from: 70, field: 'war', power: 0.16, likes: 'martial' },
  { name: 'coinage', gerund: 'to strike coins', needs: [2], from: 80, field: 'state', power: 1, likes: 'mercantile' },
  { name: 'the heavy plough', gerund: 'to turn heavy soils', needs: [4], from: 130, field: 'land', power: 0.16 },
  { name: 'written law', gerund: 'to bind rulers with written law', needs: [2], from: 120, field: 'state', power: 1 },
  { name: 'the stirrup', gerund: 'to fight from the stirrup', needs: [4], from: 170, field: 'war', power: 0.14, likes: 'pastoral' },
  { name: 'masonry vaults', gerund: 'to raise vaults of stone', needs: [4], from: 180, field: 'mind', power: 1 },
  { name: 'the water mill', gerund: 'to set rivers grinding', needs: [0, 4], from: 210, field: 'land', power: 0.12 },
  { name: 'star navigation', gerund: 'to steer by the stars', needs: [3], from: 220, field: 'sea', power: 1, likes: 'seafaring' },
  { name: 'crop rotation', gerund: 'to rest their fields in turn', needs: [6], from: 280, field: 'land', power: 0.15 },
  { name: 'paper', gerund: 'to make paper', needs: [2], from: 290, field: 'mind', power: 1, likes: 'scholarly' },
  { name: 'steel', gerund: 'to forge true steel', needs: [4, 10], from: 330, field: 'war', power: 0.15, likes: 'martial' },
  { name: 'bills of credit', gerund: 'to trust paper as gold', needs: [5, 13], from: 380, field: 'state', power: 1, likes: 'mercantile' },
  { name: 'the windmill', gerund: 'to harness the wind', needs: [10], from: 380, field: 'land', power: 0.1 },
  { name: 'the compass', gerund: 'to follow the needle', needs: [11, 14], from: 430, field: 'sea', power: 1, likes: 'seafaring' },
  { name: 'gunpowder', gerund: 'to burn black powder', needs: [14], from: 480, field: 'war', power: 0.2 },
  { name: 'printing', gerund: 'to print from movable type', needs: [13, 14], from: 520, field: 'mind', power: 1, likes: 'scholarly' },
  { name: 'standing regiments', gerund: 'to keep soldiers in peacetime', needs: [15, 18], from: 590, field: 'war', power: 0.2, likes: 'martial' },
  { name: 'the ocean ship', gerund: 'to cross open ocean', needs: [17], from: 560, field: 'sea', power: 1, likes: 'seafaring' },
  { name: 'the census', gerund: 'to count their own people', needs: [7, 19], from: 620, field: 'state', power: 1 },
  { name: 'new world crops', gerund: 'to grow strange new crops', needs: [21], from: 680, field: 'land', power: 0.22 },
  { name: 'inoculation', gerund: 'to guard the body against plague', needs: [19], from: 760, field: 'mind', power: 1, likes: 'scholarly' },
  { name: 'the steam engine', gerund: 'to put fire to work', needs: [19, 14, 22], from: 860, field: 'land', power: 0.35 },
];

export const has = (crafts: number, i: number): boolean => (crafts & (1 << i)) !== 0;
export const INOCULATION = CRAFTS.findIndex((c) => c.name === 'inoculation');
export const VAULTS = CRAFTS.findIndex((c) => c.name === 'masonry vaults');
export const LAW = CRAFTS.findIndex((c) => c.name === 'written law');
export const COINAGE = CRAFTS.findIndex((c) => c.name === 'coinage');
export const PAPER = CRAFTS.findIndex((c) => c.name === 'paper');
export const STARS = CRAFTS.findIndex((c) => c.name === 'star navigation');
export const WRITING = CRAFTS.findIndex((c) => c.name === 'writing');

/** Total power of the known crafts in one field. */
export function level(crafts: number, field: Craft['field']): number {
  let sum = 0;
  for (let i = 0; i < CRAFTS.length; i++) if (has(crafts, i) && CRAFTS[i].field === field) sum += CRAFTS[i].power;
  return sum;
}
