import type { Change, ChangeKind } from '../sim/types.ts';
import type { Climate, Shape, Size, WorldOptions } from '../world/types.ts';
import { DEFAULTS, type SaveFile } from './app.ts';

const SHAPES: Shape[] = ['continent', 'twins', 'inland', 'archipelago'];
const SIZES: Size[] = ['small', 'medium', 'large'];
const CLIMATES: Climate[] = ['cold', 'temperate', 'warm'];
const KINDS: ChangeKind[] = ['death', 'plague', 'earthquake', 'bounty', 'prophet', 'revolt', 'war', 'peace', 'conqueror', 'found'];
const SHELF = 'worldforge6:worlds';
const MOST_YEARS = 5000;

const one = <T extends string>(list: T[], v: unknown, otherwise: T): T => (list.includes(v as T) ? (v as T) : otherwise);
const whole = (v: unknown, lo: number, hi: number, otherwise: number): number => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : otherwise;
};

function cleanOptions(o: Partial<WorldOptions> | undefined): WorldOptions {
  return {
    seed: String(o?.seed ?? DEFAULTS.seed).slice(0, 40) || DEFAULTS.seed,
    shape: one(SHAPES, o?.shape, 'continent'),
    size: one(SIZES, o?.size, 'medium'),
    climate: one(CLIMATES, o?.climate, 'temperate'),
  };
}

function cleanChange(c: Partial<Change>): Change | null {
  if (!KINDS.includes(c.kind as ChangeKind)) return null;
  const change: Change = { kind: c.kind!, year: whole(c.year, 1, MOST_YEARS, 1), province: whole(c.province, 0, 5000, 0) };
  if (c.target !== undefined) change.target = whole(c.target, 0, 5000, 0);
  return change;
}

const cleanWords = (o: unknown, most: number): Record<string, string> =>
  Object.fromEntries(Object.entries((o ?? {}) as Record<string, unknown>).filter(([, v]) => typeof v === 'string').slice(0, 5000).map(([k, v]) => [k.slice(0, 60), (v as string).slice(0, most)]));

/** Check a file from outside before trusting it. Throws with something the player can act on. */
export function parseSave(text: string): SaveFile {
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('That file is not a WorldForge world: it could not be read as JSON.');
  }
  if (raw?.format !== 'worldforge' || raw.version !== 6) {
    const seed = (raw?.settings as { seed?: unknown } | undefined)?.seed ?? (raw?.meta as { seed?: unknown } | undefined)?.seed ?? raw?.seed;
    if (typeof seed === 'string') throw new Error(`That world was made by an older WorldForge and cannot be opened here. You can forge a new one from its seed, “${seed}”.`);
    throw new Error('That file is not a WorldForge 6 world.');
  }
  const timelines = (Array.isArray(raw.timelines) ? raw.timelines : []).slice(0, 12).map((t: { name?: unknown; changes?: unknown }, i: number) => ({
    name: String(t?.name ?? `History ${i + 1}`).slice(0, 120),
    changes: (Array.isArray(t?.changes) ? t.changes : []).slice(0, 60).map(cleanChange).filter((c): c is Change => c !== null),
  }));
  const years = whole(raw.years, 1, MOST_YEARS, 500);
  return {
    format: 'worldforge', version: 6, name: String(raw.name ?? '').slice(0, 60), options: cleanOptions(raw.options as WorldOptions), years, at: whole(raw.at, 0, years, years),
    active: whole(raw.active, 0, Math.max(0, timelines.length - 1), 0), timelines: timelines.length ? timelines : [{ name: 'As it was', changes: [] }],
    names: cleanWords(raw.names, 60), notes: cleanWords(raw.notes, 20000),
  };
}

// --- Links ----------------------------------------------------------------------------------

/** A link holds the seed, the year and the active timeline's changes: enough to rebuild it all. */
export function toHash(s: SaveFile): string {
  const q = new URLSearchParams({ seed: s.options.seed });
  if (s.options.shape !== 'continent') q.set('shape', s.options.shape);
  if (s.options.size !== 'medium') q.set('size', s.options.size);
  if (s.options.climate !== 'temperate') q.set('climate', s.options.climate);
  q.set('years', String(s.years));
  if (s.at !== s.years) q.set('at', String(s.at));
  const line = s.timelines[s.active];
  if (line?.changes.length) {
    q.set('change', line.changes.map((c) => [c.kind, c.year, c.province, ...(c.target === undefined ? [] : [c.target])].join('.')).join('~'));
    q.set('as', line.name);
  }
  return `#${q}`;
}

export function fromHash(hash: string): SaveFile | null {
  const q = new URLSearchParams(hash.replace(/^#/, ''));
  const seed = q.get('seed');
  if (!seed) return null;
  const changes = (q.get('change') ?? '')
    .split('~')
    .filter(Boolean)
    .map((part) => {
      const [kind, year, province, target] = part.split('.');
      return cleanChange({ kind: kind as ChangeKind, year: Number(year), province: Number(province), target: target === undefined ? undefined : Number(target) });
    })
    .filter((c): c is Change => c !== null);
  const years = whole(q.get('years'), 1, MOST_YEARS, 500);
  const timelines = [{ name: 'As it was', changes: [] as Change[] }];
  if (changes.length) timelines.push({ name: (q.get('as') ?? 'What if').slice(0, 120), changes });
  return {
    format: 'worldforge', version: 6, name: '', options: cleanOptions({ seed, shape: q.get('shape') as Shape, size: q.get('size') as Size, climate: q.get('climate') as Climate }),
    years, at: whole(q.get('at') ?? years, 0, years, years), active: timelines.length - 1, timelines, names: {}, notes: {},
  };
}

// --- Shelf ----------------------------------------------------------------------------------

const idOf = (s: SaveFile): string => Object.values(s.options).join('|');

/** Worlds kept in this browser, most recent first. */
export function shelf(): SaveFile[] {
  try {
    const list = JSON.parse(localStorage.getItem(SHELF) ?? '[]');
    return Array.isArray(list) ? list.flatMap((x) => {
      try {
        return [parseSave(JSON.stringify(x))];
      } catch {
        return [];
      }
    }) : [];
  } catch {
    return [];
  }
}

/** A link knows nothing of names, notes or other histories. If this browser does, put them back. */
export function recall(link: SaveFile): SaveFile {
  const known = shelf().find((x) => idOf(x) === idOf(link));
  if (!known) return link;
  const wanted = JSON.stringify(link.timelines[link.active].changes);
  const timelines = [...known.timelines];
  let active = timelines.findIndex((t) => JSON.stringify(t.changes) === wanted);
  if (active < 0) active = timelines.push(link.timelines[link.active]) - 1;
  return { ...known, years: link.years, at: link.at, timelines, active };
}

/** Keep a world. Returns false if the browser refused. */
export function keep(s: SaveFile): boolean {
  const others = shelf().filter((x) => idOf(x) !== idOf(s));
  // Worlds the player has worked on outlast ones merely glanced at.
  const worked = (x: SaveFile) => x.timelines.length > 1 || Object.keys(x.names).length > 0 || Object.keys(x.notes).length > 0;
  const list = [s, ...others];
  while (list.length > 24) {
    const i = list.findLastIndex((x, k) => k > 0 && !worked(x));
    list.splice(i > 0 ? i : list.length - 1, 1);
  }
  try {
    localStorage.setItem(SHELF, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

export function discard(s: SaveFile): void {
  try {
    localStorage.setItem(SHELF, JSON.stringify(shelf().filter((x) => idOf(x) !== idOf(s))));
  } catch {
    // Nothing was kept, so there is nothing to discard.
  }
}

export function download(name: string, data: Blob | string, type = 'text/plain'): void {
  const url = URL.createObjectURL(typeof data === 'string' ? new Blob([data], { type }) : data);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
