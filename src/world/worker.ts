import { generateGeography } from './generate.ts';
import type { WorldOptions } from './types.ts';

self.onmessage = (e: MessageEvent<{ job: number; options: WorldOptions }>) => {
  const { job, options } = e.data;
  try {
    const geography = generateGeography(options, (stage) => self.postMessage({ job, stage }));
    self.postMessage({ job, geography });
  } catch (error) {
    self.postMessage({ job, error: error instanceof Error ? error.message : String(error) });
  }
};
