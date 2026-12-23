import { hashString } from '../util/rng.ts';
import { buildFeatures } from './features.ts';
import { buildWaters } from './hydrology.ts';
import { buildProvinces } from './provinces.ts';
import { buildClimate, buildRelief } from './terrain.ts';
import type { Geography, WorldOptions } from './types.ts';

export interface Stage {
  w: number;
  h: number;
  height: Float32Array;
  land: Uint8Array;
  progress: number;
}

export const worldKey = (o: WorldOptions): number => hashString(`${o.seed}|${o.shape}|${o.size}|${o.climate}`);

/** Everything about a world that does not change with time. */
export function generateGeography(options: WorldOptions, onStage?: (stage: Stage) => void): Geography {
  const key = worldKey(options);
  const relief = buildRelief(key, options.shape, onStage && ((height, land, w, h, progress) => onStage({ w, h, height, land, progress })));
  const { temp, rain } = buildClimate(key, options.climate, relief);
  const waters = buildWaters(relief, rain);
  const regions = buildProvinces(key, options.size, relief, waters, temp, rain);
  const features = buildFeatures(relief, waters, regions);
  return {
    options,
    w: relief.w,
    h: relief.h,
    height: relief.height,
    water: waters.water,
    coast: waters.coast,
    temp,
    rain,
    province: regions.raster,
    provinces: regions.provinces,
    rivers: waters.rivers,
    paths: regions.paths,
    features,
  };
}
