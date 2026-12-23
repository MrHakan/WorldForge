import { Chronicle } from '../src/chronicle/chronicle.ts';
import type { Change } from '../src/sim/types.ts';
import { createWorld, step } from '../src/sim/step.ts';
import type { World } from '../src/sim/world.ts';
import { generateGeography } from '../src/world/generate.ts';
import type { Geography, WorldOptions } from '../src/world/types.ts';

export const SMALL: WorldOptions = { seed: 'test-road-1', shape: 'continent', size: 'small', climate: 'temperate' };

const made = new Map<string, Geography>();
export function geography(o: Partial<WorldOptions> = {}): Geography {
  const options = { ...SMALL, ...o };
  const key = JSON.stringify(options);
  let g = made.get(key);
  if (!g) made.set(key, (g = generateGeography(options)));
  return g;
}

export function history(years: number, changes: Change[] = [], o: Partial<WorldOptions> = {}, each?: (w: World) => void): World {
  const w = createWorld(geography(o), changes);
  while (w.year < years) {
    step(w);
    each?.(w);
  }
  return w;
}

export const chronicle = (w: World): Chronicle => new Chronicle(w, new Map());

/** A number that changes if anything recorded in a history changes. */
export function fingerprint(w: World): string {
  let h = 0x811c9dc5;
  const add = (v: number | string) => {
    for (const ch of String(v)) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193);
  };
  for (const e of w.events) {
    add(e.year);
    add(e.kind);
    add(e.province ?? -1);
    add(e.realm ?? -1);
    add(e.person ?? -1);
    add(e.amount ?? -1);
  }
  for (let p = 0; p < w.n; p++) {
    add(w.owner[p]);
    add(w.pop[p]);
    add(w.cityName(p));
  }
  return (h >>> 0).toString(16);
}
