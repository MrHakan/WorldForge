/** Peaks are drawn this many cells north of where they stand, so ranges rise off the sheet. */
export const RELIEF = 15;

/** Where the reader is looking: a centre in grid cells and a scale in CSS pixels per cell. */
export class Camera {
  x = 384;
  y = 236;
  scale = 2;
  width = 1;
  height = 1;
  relief = RELIEF;
  /** Screen edges covered by other parts of the page. */
  inset = { left: 0, right: 0, top: 0, bottom: 0 };
  private goal: { x: number; y: number; scale: number; from: { x: number; y: number; scale: number }; start: number; time: number } | null = null;
  private grid = { w: 768, h: 480 };

  /** Scale at which the whole sheet fits. */
  get fit(): number {
    return Math.min((this.width - this.inset.left - this.inset.right) / (this.grid.w * 0.93), (this.height - this.inset.top - this.inset.bottom) / (this.grid.h * 0.95));
  }
  get least(): number {
    return this.fit * 0.92;
  }
  readonly most = 34;

  toScreen(x: number, y: number, h = 0): [number, number] {
    return [(x - this.x) * this.scale + this.width / 2, (y - Math.max(0, h) * this.relief - this.y) * this.scale + this.height / 2];
  }
  toSheet(sx: number, sy: number): [number, number] {
    return [(sx - this.width / 2) / this.scale + this.x, (sy - this.height / 2) / this.scale + this.y];
  }

  clamp(): void {
    this.scale = Math.max(this.least, Math.min(this.most, this.scale));
    this.x = Math.max(0, Math.min(this.grid.w, this.x));
    this.y = Math.max(0, Math.min(this.grid.h, this.y));
  }

  home(animate = true): void {
    const { inset } = this;
    const scale = this.fit;
    this.go(this.grid.w / 2 + (inset.right - inset.left) / 2 / scale, this.grid.h / 2 - 3 + (inset.bottom - inset.top) / 2 / scale, scale, animate ? 700 : 0);
  }

  zoomAt(sx: number, sy: number, factor: number): void {
    this.goal = null;
    const [x, y] = this.toSheet(sx, sy);
    this.scale *= factor;
    this.scale = Math.max(this.least, Math.min(this.most, this.scale));
    const [nx, ny] = this.toSheet(sx, sy);
    this.x += x - nx;
    this.y += y - ny;
    this.clamp();
  }

  pan(dx: number, dy: number): void {
    this.goal = null;
    this.x -= dx / this.scale;
    this.y -= dy / this.scale;
    this.clamp();
  }

  go(x: number, y: number, scale = this.scale, time = 800): void {
    if (time <= 0 || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.goal = null;
      this.x = x;
      this.y = y;
      this.scale = scale;
      this.clamp();
      return;
    }
    this.goal = { x, y, scale, from: { x: this.x, y: this.y, scale: this.scale }, start: performance.now(), time };
  }

  /** Bring a point to the middle of the uncovered part of the screen. */
  focus(x: number, y: number, scale = this.scale): void {
    const { inset } = this;
    this.go(x + (inset.right - inset.left) / 2 / scale, y + (inset.bottom - inset.top) / 2 / scale, scale);
  }

  /** Advance any flight in progress. True while moving. */
  tick(now: number): boolean {
    if (!this.goal) return false;
    const { from, x, y, scale, start, time } = this.goal;
    const t = Math.min(1, Math.max(0, (now - start) / time));
    const e = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
    this.scale = from.scale * (scale / from.scale) ** e;
    this.x = from.x + (x - from.x) * e;
    this.y = from.y + (y - from.y) * e;
    if (t >= 1) {
      this.goal = null;
      this.clamp();
    }
    return true;
  }
}
