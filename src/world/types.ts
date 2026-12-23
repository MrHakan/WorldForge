export type Shape = 'continent' | 'twins' | 'inland' | 'archipelago';
export type Size = 'small' | 'medium' | 'large';
export type Climate = 'cold' | 'temperate' | 'warm';

export interface WorldOptions {
  seed: string;
  shape: Shape;
  size: Size;
  climate: Climate;
}

export const BIOMES = [
  'ice',
  'tundra',
  'taiga',
  'temperate forest',
  'grassland',
  'steppe',
  'scrubland',
  'desert',
  'savanna',
  'rainforest',
  'highland',
  'wetland',
] as const;
export type Biome = (typeof BIOMES)[number];

export const RESOURCES = [
  'grain',
  'cattle',
  'fish',
  'timber',
  'furs',
  'salt',
  'iron',
  'copper',
  'silver',
  'gold',
  'marble',
  'gems',
  'horses',
  'wine',
  'olives',
  'amber',
  'spice',
  'silk',
  'incense',
  'ivory',
] as const;
export type Resource = (typeof RESOURCES)[number];

/** A stretch of land with one principal settlement: the unit of ownership and population. */
export interface Province {
  id: number;
  /** Seat of the province, in grid coordinates. */
  x: number;
  y: number;
  area: number;
  biome: Biome;
  /** Mean annual temperature, °C. */
  temp: number;
  /** Annual rainfall, mm. */
  rain: number;
  /** Mean elevation, 0..1 of the highest peak. */
  elevation: number;
  rugged: number;
  /** 0..1 farming potential. */
  fertility: number;
  coastal: boolean;
  /** 0..1 how good a natural harbour the seat has. */
  harbour: number;
  /** Feature index of the river at the seat, or -1. */
  river: number;
  resource: Resource;
  /** 0..1 closeness to an active plate boundary. */
  fault: number;
  /** Index of the connected landmass. */
  island: number;
  links: Link[];
}

export interface Link {
  to: number;
  sea: boolean;
  /** Travel cost, in grid cells of easy going. */
  cost: number;
  /** Shared border runs along a ridge or a major river. */
  barrier: number;
  /** Index into Geography.paths, or -1. */
  path: number;
}

export type FeatureKind = 'sea' | 'bay' | 'lake' | 'river' | 'range' | 'forest' | 'desert' | 'island' | 'marsh' | 'plain';

/** A natural feature worth a name on the map. */
export interface Feature {
  id: number;
  kind: FeatureKind;
  x: number;
  y: number;
  size: number;
  /** Direction of the feature's long axis, as a unit vector. */
  ax: number;
  ay: number;
  /** Half-length along the axis, in cells. */
  span: number;
  /** Provinces touching the feature; the first names it. */
  provinces: number[];
}

export interface River {
  /** Flat x,y pairs from source to mouth. */
  points: Float32Array;
  /** Relative discharge at each point. */
  flow: Float32Array;
  feature: number;
}

export interface Geography {
  options: WorldOptions;
  w: number;
  h: number;
  /** Land 0..1; sea negative depth. */
  height: Float32Array;
  /** Signed waterness: positive in sea and lakes, negative on land, smooth at the shore. */
  water: Float32Array;
  /** Distance to the nearest sea coast in cells: positive at sea, negative inland. */
  coast: Float32Array;
  temp: Float32Array;
  rain: Float32Array;
  /** Province at each cell, extended a little way out to sea. 65535 = open sea. */
  province: Uint16Array;
  provinces: Province[];
  rivers: River[];
  /** Road and sea-lane polylines, flat x,y pairs. */
  paths: Float32Array[];
  features: Feature[];
}

export const NO_PROVINCE = 65535;
