import { Chronicle } from '../chronicle/chronicle.ts';
import type { Lens } from '../map/lenses.ts';
import type { Change, Ref } from '../sim/types.ts';
import { battleOf } from '../chronicle/battles.ts';
import { depthOf } from '../chronicle/sites.ts';
import { drawTree, rootOf } from '../plans/tree.ts';
import { createWorld, step } from '../sim/step.ts';
import type { World } from '../sim/world.ts';
import type { Stage } from '../world/generate.ts';
import type { Geography, WorldOptions } from '../world/types.ts';

export interface Timeline {
  name: string;
  changes: Change[];
  world: World;
  chronicle: Chronicle;
}

/** Everything needed to rebuild a world exactly: its seed, and what the player did to it. */
export interface SaveFile {
  format: 'worldforge';
  version: 6;
  name: string;
  options: WorldOptions;
  years: number;
  at: number;
  active: number;
  timelines: { name: string; changes: Change[] }[];
  names: Record<string, string>;
  notes: Record<string, string>;
}

export type Tab = 'now' | 'chronicle' | 'threads' | 'index';
export type Page = { kind: 'home'; tab: Tab } | { kind: 'ref'; ref: Ref } | { kind: 'compare' } | { kind: 'quest'; key: string; year: number };
/** A plan laid over the map. */
export type PlateOf = { kind: 'town'; province: number } | { kind: 'site'; site: number; level: number; depth: number } | { kind: 'battle'; event: number } | { kind: 'tree'; root: number; focus: number };
export type Part = 'plate' | 'world' | 'year' | 'page' | 'lens' | 'names' | 'run';

export const DEFAULTS: WorldOptions = { seed: 'EMBER', shape: 'continent', size: 'medium', climate: 'temperate' };

/** The state of the page and everything that can be done to it. */
export class App {
  options: WorldOptions = DEFAULTS;
  geo: Geography | null = null;
  timelines: Timeline[] = [];
  active = 0;
  year = 0;
  lens: Lens = 'realms';
  page: Page = { kind: 'home', tab: 'now' };
  trail: Page[] = [];
  plate: PlateOf | null = null;
  /** Remarks on the town plan being shown. */
  planNotes: string[] = [];
  readonly names = new Map<string, string>();
  readonly notes = new Map<string, string>();
  /** Set while land is being shaped or years are being simulated. */
  busy: 'land' | 'history' | null = null;
  target = 0;
  playing = false;
  onStage: (stage: Stage) => void = () => {};
  onError: (message: string) => void = () => {};
  /** A room is being pointed at in the reader; -1 for none. */
  onRoom: (room: number) => void = () => {};
  private listeners: ((parts: Set<Part>) => void)[] = [];
  private pending = new Set<Part>();
  private worker: Worker | null = null;
  private job = 0;
  private hurry = false;
  /** Rough cost of redrawing the map, ms. Set by the map. */
  drawTime = 16;

  get timeline(): Timeline | undefined {
    return this.timelines[this.active];
  }
  get world(): World | undefined {
    return this.timeline?.world;
  }
  get chronicle(): Chronicle | undefined {
    return this.timeline?.chronicle;
  }
  get selected(): Ref | null {
    return this.page.kind === 'ref' ? this.page.ref : null;
  }

  listen(f: (parts: Set<Part>) => void): void {
    this.listeners.push(f);
  }
  /** Ask for parts of the page to be redrawn on the next frame. */
  touch(...parts: Part[]): void {
    if (!this.pending.size) {
      requestAnimationFrame(() => {
        const now = this.pending;
        this.pending = new Set();
        for (const f of this.listeners) f(now);
      });
    }
    for (const p of parts) this.pending.add(p);
  }

  // --- Making worlds ------------------------------------------------------------------------

  async forge(options: WorldOptions, years: number, restore?: SaveFile): Promise<void> {
    const job = ++this.job;
    this.playing = false;
    this.busy = 'land';
    this.options = options;
    this.geo = null;
    this.timelines = [];
    this.active = 0;
    this.year = 0;
    this.target = years;
    this.page = { kind: 'home', tab: 'now' };
    this.trail = [];
    this.plate = null;
    this.names.clear();
    this.notes.clear();
    if (restore) {
      for (const [k, v] of Object.entries(restore.names)) this.names.set(k, v);
      for (const [k, v] of Object.entries(restore.notes)) this.notes.set(k, v);
    }
    this.touch('world', 'year', 'page', 'run');
    let geo: Geography;
    try {
      geo = await this.shapeLand(job, options);
    } catch (error) {
      if (job !== this.job) return;
      this.busy = null;
      this.touch('run');
      this.onError(`The land could not be made. ${error instanceof Error ? error.message : ''} Reload the page to try again.`);
      return;
    }
    if (job !== this.job) return;
    this.geo = geo;
    const plans = restore?.timelines.length ? restore.timelines : [{ name: 'As it was', changes: [] as Change[] }];
    this.timelines = plans.map((t) => this.open(t.name, t.changes));
    this.active = Math.min(restore?.active ?? 0, plans.length - 1);
    this.touch('world', 'year', 'page');
    // A link someone was sent deserves the show; a world picked up again does not.
    await this.run(years, restore && (restore.name || restore.at < years || plans.length > 1) ? 'fast' : 'watch');
    if (restore && job === this.job) this.setYear(restore.at);
  }

  private open(name: string, changes: Change[]): Timeline {
    const world = createWorld(this.geo!, changes);
    return { name, changes, world, chronicle: new Chronicle(world, this.names) };
  }

  private shapeLand(job: number, options: WorldOptions): Promise<Geography> {
    this.worker?.terminate();
    const worker = (this.worker = new Worker(new URL('../world/worker.ts', import.meta.url), { type: 'module' }));
    return new Promise((resolve, reject) => {
      worker.onmessage = (e: MessageEvent<{ job: number; stage?: Stage; geography?: Geography; error?: string }>) => {
        if (e.data.job !== this.job) return;
        if (e.data.stage) this.onStage(e.data.stage);
        else {
          worker.terminate();
          this.worker = null;
          if (e.data.geography) resolve(e.data.geography);
          else reject(new Error(e.data.error));
        }
      };
      worker.onerror = (e) => reject(new Error(e.message));
      worker.postMessage({ job, options });
    });
  }

  /**
   * Simulate the current timeline up to `years`.
   * 'watch' paces it so that history can be seen unfolding; 'fast' only shows progress.
   */
  async run(years: number, mode: 'watch' | 'fast', showFrom = 0): Promise<void> {
    const line = this.timeline;
    if (!line) return;
    const job = this.job;
    const { world } = line;
    this.target = Math.max(years, world.year);
    this.busy = 'history';
    this.hurry = mode === 'fast' || matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.touch('run');
    const first = Math.max(world.year, showFrom);
    const span = years - first;
    const length = Math.min(8000, Math.max(1500, span * 13));
    let shown = 0;
    let began = -1;
    let last = performance.now();
    while (world.year < years) {
      await new Promise(requestAnimationFrame);
      if (job !== this.job || this.timeline !== line) return;
      const start = performance.now();
      const frame = start - last;
      last = start;
      const rush = this.hurry || world.year < showFrom;
      if (!rush && began < 0) began = start;
      // Keep to the clock, however slowly the page is being drawn.
      const goal = rush ? years : Math.min(years, first + Math.ceil(((start - began) / length) * span));
      const allowance = Math.min(120, Math.max(rush ? 24 : 12, frame * 0.6));
      while (world.year < goal && performance.now() - start < allowance) step(world);
      // Redrawing the map costs more than a year of history, so do it less often.
      if (start - shown > Math.max(rush ? 260 : 90, this.drawTime * 3) || world.year >= years) {
        shown = start;
        if (world.year >= showFrom || !showFrom) this.year = world.year;
        this.touch('year');
      }
      this.touch('run');
    }
    this.busy = null;
    this.year = world.year;
    this.touch('year', 'page', 'run');
  }

  /** Bring the original and the current history up to a year, without showing it. False if the world was replaced meanwhile. */
  private async catchUp(years: number): Promise<boolean> {
    const job = this.job;
    this.busy = 'history';
    this.target = years;
    this.touch('run');
    for (const { world } of new Set([this.timelines[0], this.timeline!])) {
      while (world.year < years) {
        const start = performance.now();
        while (world.year < years && performance.now() - start < 20) step(world);
        await new Promise((next) => setTimeout(next));
        if (job !== this.job) return false;
      }
    }
    this.busy = null;
    return true;
  }

  /** Stop watching and jump to the end of the run. */
  skip(): void {
    this.hurry = true;
  }

  // --- Moving through time --------------------------------------------------------------------

  setYear(year: number): void {
    const end = this.world?.year ?? 0;
    this.year = Math.max(0, Math.min(end, Math.round(year)));
    if (this.page.kind === 'ref' && this.page.ref.kind === 'site') this.settle();
    this.touch('year');
  }

  /** Let the years pass. At the edge of known history, new history is made. */
  play(on = !this.playing): void {
    if (this.busy || !this.world) return;
    this.playing = on;
    this.touch('run');
    if (!on) return;
    if (this.year >= this.world.year && this.world.year >= 40 && this.trail.length === 0 && this.page.kind === 'home') this.touch('page');
    let last = performance.now();
    let owed = 0;
    const tick = (now: number) => {
      const w = this.world;
      if (!this.playing || !w || this.busy) return;
      owed += Math.min(0.25, (now - last) / 1000) * 14;
      last = now;
      let moved = false;
      while (owed >= 1) {
        owed--;
        if (this.year >= w.year) {
          step(w);
          this.target = Math.max(this.target, w.year);
        }
        this.year++;
        moved = true;
      }
      if (moved) this.touch('year');
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  // --- Turning pages ----------------------------------------------------------------------------


  go(page: Page): void {
    const same = JSON.stringify(page) === JSON.stringify(this.page);
    if (same) return;
    this.trail.push(this.page);
    if (this.trail.length > 60) this.trail.shift();
    this.page = page;
    this.settle();
    this.touch('page');
  }
  /** A ruin's page shows its plan, and so does a battle's. Any other plan stays only while its own page is open. */
  private settle(): void {
    const { page, plate } = this;
    const ref = page.kind === 'ref' ? page.ref : null;
    const c = this.chronicle!;
    if (ref?.kind === 'site') {
      if (c.sites[ref.id].year > this.year) this.setPlate(null);
      else this.setPlate(plate?.kind === 'site' && plate.site === ref.id ? { ...plate } : { kind: 'site', site: ref.id, level: 0, depth: 1 });
    } else if (plate?.kind === 'tree' && ref?.kind === 'person') {
      // Walking through a family keeps the same tree up for as long as it shows them.
      const shown = drawTree(c, plate.root, plate.focus, this.year).people.has(ref.id);
      this.setPlate({ kind: 'tree', root: shown ? plate.root : rootOf(c, ref.id), focus: ref.id });
    } else if (plate?.kind === 'battle' && ref?.kind === 'event' && battleOf(c, c.w.events[ref.id])) this.setPlate({ kind: 'battle', event: ref.id });
    else if (plate && !(plate.kind === 'town' && ref?.kind === 'province' && ref.id === plate.province)) this.setPlate(null);
  }
  setPlate(plate: PlateOf | null): void {
    if (plate?.kind === 'site') plate.depth = depthOf(this.chronicle!, this.chronicle!.sites[plate.site], this.year);
    if (plate?.kind === 'site') plate.level = Math.min(plate.level, plate.depth - 1);
    this.plate = plate;
    this.touch('plate');
  }
  look(ref: Ref): void {
    if (ref.kind === 'event') this.setYear(this.world!.events[ref.id].year);
    this.go({ kind: 'ref', ref });
  }
  back(): void {
    const last = this.trail.pop();
    if (!last) return;
    this.page = last;
    this.settle();
    this.touch('page');
  }
  home(tab: Tab = 'now'): void {
    this.go({ kind: 'home', tab });
  }

  setLens(lens: Lens): void {
    this.lens = lens;
    this.touch('lens');
  }

  rename(ref: Ref, name: string): void {
    const key = this.chronicle!.keyOf(ref);
    if (name.trim()) this.names.set(key, name.trim().slice(0, 60));
    else this.names.delete(key);
    this.touch('names', 'page');
  }
  note(ref: Ref, text: string): void {
    const key = this.chronicle!.keyOf(ref);
    if (text.trim()) this.notes.set(key, text);
    else this.notes.delete(key);
    this.touch('names');
  }

  // --- Other histories --------------------------------------------------------------------------

  /** Begin a new timeline in which one thing went differently. */
  async whatIf(name: string, change: Change): Promise<void> {
    if (this.busy || !this.timeline) return;
    this.playing = false;
    this.setPlate(null);
    // A change made in the present needs years ahead of it, in both histories, to show what it did.
    const end = Math.max(this.timeline.world.year, change.year + 60);
    if (!(await this.catchUp(end))) return;
    const changes = [...this.timeline.changes.filter((c) => c.year <= change.year), change];
    this.timelines.push(this.open(name, changes));
    this.active = this.timelines.length - 1;
    this.trail = [];
    this.page = { kind: 'home', tab: 'chronicle' };
    this.year = change.year;
    this.touch('world', 'page', 'year');
    await this.run(end, 'watch', Math.max(0, change.year - 1));
    if (this.timeline?.changes.includes(change)) {
      this.page = { kind: 'compare' };
      this.touch('page');
    }
  }

  async switchTo(i: number): Promise<void> {
    if (this.busy || i === this.active || !this.timelines[i]) return;
    this.playing = false;
    this.setPlate(null);
    const end = this.world!.year;
    const { year } = this;
    this.active = i;
    this.trail = [];
    if (this.page.kind === 'ref' || this.page.kind === 'quest') this.page = { kind: 'home', tab: 'now' };
    this.touch('world', 'page', 'year');
    if (this.world!.year < end) await this.run(end, 'fast');
    this.setYear(year);
  }

  forget(i: number): void {
    if (this.busy || i === 0 || !this.timelines[i]) return;
    this.setPlate(null);
    this.timelines.splice(i, 1);
    if (this.active >= i) this.active = Math.max(0, this.active - 1);
    this.trail = [];
    this.page = { kind: 'home', tab: 'now' };
    this.setYear(this.year);
    this.touch('world', 'page');
  }

  /** Year at which the current timeline leaves the one it came from, or -1. */
  get branch(): number {
    const c = this.timeline?.changes;
    return c?.length ? c[c.length - 1].year : -1;
  }

  // --- Saving ------------------------------------------------------------------------------------

  save(): SaveFile {
    return {
      format: 'worldforge', version: 6, name: this.timelines[0]?.world.name ?? '', options: this.options, years: Math.max(this.world?.year ?? 0, this.busy ? this.target : 0), at: this.year, active: this.active,
      timelines: this.timelines.map(({ name, changes }) => ({ name, changes })), names: Object.fromEntries(this.names), notes: Object.fromEntries(this.notes),
    };
  }
}
