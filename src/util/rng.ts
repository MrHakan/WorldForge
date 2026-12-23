/** 32-bit string hash (FNV-1a with a final avalanche). */
export function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return avalanche(h);
}

function avalanche(h: number): number {
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/** Mix any number of integers into one well-spread 32-bit key. */
export function mix(...parts: number[]): number {
  let h = 0x9e3779b9;
  for (const p of parts) h = Math.imul((h ^ (p | 0)) + 0x6d2b79f5, 0x5bd1e995) ^ (h >>> 15);
  return avalanche(h);
}

/**
 * Small seeded generator (mulberry32).
 *
 * The simulation never shares one long stream. Each decision draws from a generator keyed
 * by *what* is deciding and *when*, so changing one event leaves every unrelated draw
 * alone. That is what makes "what if" timelines meaningful: two histories differ only
 * where the change has actually had an effect.
 */
export class Rng {
  private s: number;
  constructor(...key: number[]) {
    this.s = mix(...key);
  }
  /** [0, 1) */
  next(): number {
    let t = (this.s = (this.s + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(lo: number, hi: number): number {
    return lo + (hi - lo) * this.next();
  }
  /** Integer in [lo, hi]. */
  int(lo: number, hi: number): number {
    return lo + Math.floor(this.next() * (hi - lo + 1));
  }
  chance(p: number): boolean {
    return this.next() < p;
  }
  /** Roughly normal, mean 0, sd 1, bounded to about ±3. */
  gauss(): number {
    let t = 0;
    for (let i = 0; i < 6; i++) t += this.next();
    return (t - 3) * 1.4142135623730951;
  }
  pick<T>(list: readonly T[]): T {
    return list[Math.floor(this.next() * list.length)];
  }
  weighted<T>(list: readonly T[], weight: (item: T, index: number) => number): T | undefined {
    let total = 0;
    const w = list.map((item, i) => {
      const x = Math.max(0, weight(item, i));
      total += x;
      return x;
    });
    if (total <= 0) return undefined;
    let r = this.next() * total;
    for (let i = 0; i < list.length; i++) {
      r -= w[i];
      if (r < 0) return list[i];
    }
    return list[list.length - 1];
  }
  shuffle<T>(list: T[]): T[] {
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  }
}
