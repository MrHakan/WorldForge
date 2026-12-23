/**
 * Deterministic maths.
 *
 * A world is saved as its seed, so the same seed must give the same world in every
 * browser. IEEE 754 fixes the result of + - * / and sqrt, but ECMAScript lets each
 * engine approximate exp, log, pow, sin and friends however it likes. One differing
 * last bit is enough to send a thousand-year simulation somewhere else, so everything
 * under src/world, src/lang and src/sim uses these instead (tests/determinism enforces it).
 */

const LN2 = 0.6931471805599453;
const PI = 3.141592653589793;
const TAU = PI * 2;

const f64 = new Float64Array(1);
const u32 = new Uint32Array(f64.buffer);

/** 2^k for integer k in the normal range. */
function pow2(k: number): number {
  if (k > 1023) return Infinity;
  if (k < -1022) return 0;
  u32[0] = 0;
  u32[1] = (k + 1023) << 20;
  return f64[0];
}

export function exp(x: number): number {
  if (x > 709) return Infinity;
  if (x < -708) return 0;
  const k = Math.floor(x / LN2 + 0.5);
  const r = x - k * LN2;
  let s = 1;
  for (let i = 12; i > 0; i--) s = 1 + (r * s) / i;
  return s * pow2(k);
}

export function log(x: number): number {
  if (x <= 0) return -Infinity;
  f64[0] = x;
  let e = ((u32[1] >>> 20) & 0x7ff) - 1023;
  u32[1] = (u32[1] & 0x000fffff) | (1023 << 20);
  let m = f64[0];
  if (m > 1.4142135623730951) {
    m /= 2;
    e++;
  }
  const t = (m - 1) / (m + 1);
  const t2 = t * t;
  let s = 0;
  for (let i = 21; i > 0; i -= 2) s = s * t2 + 1 / i;
  return 2 * t * s + e * LN2;
}

export function pow(a: number, b: number): number {
  if (a <= 0) return b === 0 ? 1 : 0;
  return exp(b * log(a));
}

export function sin(x: number): number {
  x -= TAU * Math.floor(x / TAU + 0.5);
  if (x > PI / 2) x = PI - x;
  else if (x < -PI / 2) x = -PI - x;
  const x2 = x * x;
  let s = 1;
  for (let i = 17; i > 1; i -= 2) s = 1 - (x2 * s) / (i * (i - 1));
  return x * s;
}

export const cos = (x: number): number => sin(x + PI / 2);

export const hypot = (x: number, y: number): number => Math.sqrt(x * x + y * y);

/** Bell curve, exp(-x^2). */
export const bell = (x: number): number => exp(-x * x);

export const clamp = (x: number, lo = 0, hi = 1): number => (x < lo ? lo : x > hi ? hi : x);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export function smoothstep(a: number, b: number, x: number): number {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}
