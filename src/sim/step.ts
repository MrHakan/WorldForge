import { runCultures, runFaiths } from './belief.ts';
import { applyChanges } from './changes.ts';
import { growPopulation, runNature, runTrade } from './land.ts';
import { runLife } from './life.ts';
import { runCrafts, runWorks } from './making.ts';
import { runFamilies } from './people.ts';
import { expandRealms, formRealms, governRealms, tidyBorders } from './realms.ts';
import { runDiplomacy, runWars } from './war.ts';
import type { Geography } from '../world/types.ts';
import type { Change } from './types.ts';
import { SAMPLE, World } from './world.ts';

/** A world at year zero, before anyone rules anything. */
export function createWorld(geo: Geography, changes: Change[] = []): World {
  const w = new World(geo, changes);
  sample(w);
  return w;
}

/** Advance history by one year. */
export function step(w: World): void {
  w.year++;
  applyChanges(w);
  runNature(w);
  growPopulation(w);
  if (w.year % 10 === 1) runTrade(w);
  formRealms(w);
  expandRealms(w);
  tidyBorders(w);
  governRealms(w);
  runFamilies(w);
  runDiplomacy(w);
  runWars(w);
  runFaiths(w);
  runCultures(w);
  runCrafts(w);
  runWorks(w);
  runLife(w);
  if (w.year % SAMPLE === 0) sample(w);
}

export function sample(w: World): void {
  w.popSamples.push(Float32Array.from(w.pop));
  w.citySamples.push(Float32Array.from(w.city));
  w.tradeSamples.push(Float32Array.from(w.trade));
  for (const id of w.activeRealms) {
    const r = w.realms[id];
    r.popSamples.push(Math.round(w.realmPop(r)));
    r.sizeSamples.push(r.provinces.size);
    r.stabilitySamples.push(Math.round(r.stability));
    r.strengthSamples.push(Math.round(r.strength));
  }
}
