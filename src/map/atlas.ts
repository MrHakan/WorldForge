import type { Chronicle } from '../chronicle/chronicle.ts';
import type { Spot } from '../chronicle/places.ts';
import type { Ref } from '../sim/types.ts';
import type { Stage } from '../world/generate.ts';
import { NO_PROVINCE, type Geography } from '../world/types.ts';
import { Camera, RELIEF } from './camera.ts';
import { tintFor, type Lens } from './lenses.ts';
import { Overlay, type Box, type Scene } from './overlay.ts';
import { TerrainLayer } from './terrain.ts';

export interface AtlasEvents {
  pick(province: number, onTown: boolean): void;
  hover(province: number, x: number, y: number, spot?: Spot): void;
  /** Something small and particular was chosen: a castle, a ruin, a battlefield. */
  pickSpot(spot: Spot): void;
  leave(): void;
  /** The view has moved: is it closer than the whole sheet? */
  view(close: boolean, scale: number): void;
}

/** The map: two stacked canvases, one camera, and the hands that move it. */
export class Atlas {
  readonly camera = new Camera();
  readonly host: HTMLElement;
  private terrain: TerrainLayer;
  private overlay: Overlay;
  private geo: Geography | null = null;
  private chronicle: Chronicle | null = null;
  private scene: Scene | null = null;
  private dirty = true;
  /** Sharpness while things are moving, 0.4..1. At rest the map is always drawn in full. */
  private quality = 1;
  private lastFrame = 0;
  private restTimer = 0;
  /** Average time between frames while drawing continuously, ms. */
  frameTime = 16;
  private events: AtlasEvents;

  constructor(host: HTMLElement, events: AtlasEvents) {
    this.host = host;
    this.events = events;
    const base = document.createElement('canvas');
    const top = document.createElement('canvas');
    base.className = 'sheet';
    top.className = 'lettering';
    top.tabIndex = 0;
    top.setAttribute('role', 'application');
    top.setAttribute('aria-label', 'World map. Arrow keys move, plus and minus zoom, Home shows the whole world.');
    host.append(base, top);
    this.terrain = new TerrainLayer(base, () => this.touch());
    this.overlay = new Overlay(top);
    this.hands(top);
    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();
    const frame = (now: number) => {
      if (this.camera.tick(now)) this.dirty = true;
      if (this.dirty) {
        this.dirty = false;
        const gap = now - this.lastFrame;
        if (gap < 1500 && this.lastFrame) {
          this.frameTime = this.frameTime * 0.7 + gap * 0.3;
          if (this.frameTime > 48) this.quality = Math.max(0.4, this.quality * 0.8);
          else if (this.frameTime < 22) this.quality = Math.min(1, this.quality * 1.05);
        }
        this.lastFrame = now;
        this.events.view(this.camera.scale > this.camera.fit * 1.12, this.camera.scale);
        this.draw(this.quality);
        clearTimeout(this.restTimer);
        if (this.quality < 1) this.restTimer = window.setTimeout(() => {
          this.lastFrame = 0;
          this.draw(1);
        }, 260);
      } else if (now - this.lastFrame > 400) this.lastFrame = 0;
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  touch(): void {
    this.dirty = true;
  }

  private draw(quality: number): void {
    const ratio = Math.min(2, devicePixelRatio || 1);
    this.terrain.draw(this.camera, ratio * quality);
    this.overlay.draw(this.camera, ratio, this.scene);
  }

  resize(): void {
    const atHome = this.camera.scale <= this.camera.fit * 1.02;
    this.camera.width = Math.max(1, this.host.clientWidth);
    this.camera.height = Math.max(1, this.host.clientHeight);
    if (atHome || !this.geo) this.camera.home(false);
    this.camera.clamp();
    this.touch();
  }

  setStage(stage: Stage): void {
    this.geo = null;
    this.scene = null;
    this.overlay.setGeography(null, RELIEF);
    this.terrain.tinted = 0;
    this.terrain.borders = 0;
    this.terrain.setStage(stage);
    this.touch();
  }

  setWorld(geo: Geography, chronicle: Chronicle, key: number): void {
    if (this.geo !== geo) {
      this.geo = geo;
      this.terrain.setGeography(geo, key);
      this.overlay.setGeography(geo, RELIEF);
    }
    this.chronicle = chronicle;
    this.overlay.invalidate();
    this.touch();
  }

  keepClear(boxes: Box[]): void {
    this.overlay.avoid = boxes;
    this.touch();
  }

  /** Names changed: letter the map again. */
  reletter(): void {
    this.overlay.invalidate();
    this.touch();
  }

  show(year: number, lens: Lens, selected: Ref | null, route?: number[]): void {
    const c = this.chronicle;
    if (!c) return;
    const owners = c.owners(year);
    const before = this.scene?.owners;
    // Keep the old array when nothing changed hands, so lettering need not be laid out again.
    const same = before !== undefined && before.length === owners.length && owners.every((o, p) => o === before[p]);
    this.scene = { chronicle: c, year, lens, selected, owners: same ? before : owners, route };
    this.terrain.tinted = lens === 'land' ? 0 : 1;
    this.terrain.borders = lens === 'population' ? 0 : 1;
    this.terrain.setTint(tintFor(c, lens, year, selected, owners));
    this.touch();
  }

  focusProvince(p: number, scale?: number): void {
    if (!this.geo || p < 0) return;
    const q = this.geo.provinces[p];
    this.camera.focus(q.x, q.y - this.overlay.heightAt(q.x, q.y) * RELIEF, scale ?? Math.max(this.camera.scale, this.camera.fit * 2.2));
    this.touch();
  }

  /** Frame a set of provinces. */
  focusProvinces(list: number[]): void {
    if (!this.geo || !list.length) return;
    let x0 = 1e9;
    let y0 = 1e9;
    let x1 = -1e9;
    let y1 = -1e9;
    for (const p of list) {
      const q = this.geo.provinces[p];
      x0 = Math.min(x0, q.x);
      x1 = Math.max(x1, q.x);
      y0 = Math.min(y0, q.y);
      y1 = Math.max(y1, q.y);
    }
    const { camera } = this;
    const { inset } = camera;
    const scale = Math.min((camera.width - inset.left - inset.right) / (x1 - x0 + 60), (camera.height - inset.top - inset.bottom) / (y1 - y0 + 60), camera.fit * 4);
    camera.focus((x0 + x1) / 2, (y0 + y1) / 2 - 3, Math.max(scale, camera.fit));
    this.touch();
  }

  /** Province under a point on the screen, allowing for raised terrain. */
  provinceAt(sx: number, sy: number): number {
    const { geo, camera } = this;
    if (!geo) return -1;
    const [x, y] = camera.toSheet(sx, sy);
    for (let d = RELIEF; d >= 0; d -= 0.5) {
      const yy = y + d;
      const xi = Math.floor(x);
      const yi = Math.floor(yy);
      if (xi < 0 || yi < 0 || xi >= geo.w || yi >= geo.h) continue;
      const i = yi * geo.w + xi;
      if (geo.height[i] * RELIEF < d - 0.25 || geo.water[i] > 0.02) continue;
      return geo.province[i] === NO_PROVINCE ? -1 : geo.province[i];
    }
    return -1;
  }

  private townAt(sx: number, sy: number, slack: number): number {
    let best = -1;
    let near = 1e9;
    for (const m of this.overlay.marks) {
      const d = Math.hypot(m.x - sx, m.y - sy);
      if (d < m.r + slack && d < near) {
        near = d;
        best = m.p;
      }
    }
    return best;
  }

  private spotAt(sx: number, sy: number, slack: number): Spot | undefined {
    let best: Spot | undefined;
    let near = 1e9;
    for (const m of this.overlay.spots) {
      const d = Math.hypot(m.x - sx, m.y - sy);
      if (d < m.r + slack && d < near) {
        near = d;
        best = m.spot;
      }
    }
    return best;
  }

  private hands(el: HTMLCanvasElement): void {
    const { camera } = this;
    const pointers = new Map<number, [number, number]>();
    let moved = 0;
    let pinch = 0;
    const local = (e: PointerEvent | WheelEvent | MouseEvent): [number, number] => {
      const r = el.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top];
    };
    el.addEventListener('pointerdown', (e) => {
      if (e.button > 0) return;
      el.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, local(e));
      if (pointers.size === 1) moved = 0;
      pinch = 0;
      el.classList.add('held');
    });
    el.addEventListener('pointermove', (e) => {
      const at = local(e);
      const was = pointers.get(e.pointerId);
      if (!was) {
        if (e.pointerType === 'mouse') {
          const town = this.townAt(at[0], at[1], 6);
          const p = town >= 0 ? town : this.provinceAt(at[0], at[1]);
          el.classList.toggle('over', p >= 0);
          this.events.hover(p, at[0], at[1], this.spotAt(at[0], at[1], 1));
        }
        return;
      }
      pointers.set(e.pointerId, at);
      if (pointers.size === 1) {
        moved += Math.abs(at[0] - was[0]) + Math.abs(at[1] - was[1]);
        if (moved > 4) {
          camera.pan(at[0] - was[0], at[1] - was[1]);
          this.events.leave();
          this.touch();
        }
      } else if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const gap = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (pinch) camera.zoomAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, gap / pinch);
        pinch = gap;
        moved = 99;
        this.touch();
      }
    });
    const up = (e: PointerEvent) => {
      if (!pointers.delete(e.pointerId)) return;
      pinch = 0;
      if (pointers.size) return;
      el.classList.remove('held');
      if (moved > 4 || e.type === 'pointercancel') return;
      const [x, y] = local(e);
      const spot = this.spotAt(x, y, e.pointerType === 'touch' ? 8 : 1);
      if (spot?.ref) {
        this.events.pickSpot(spot);
        return;
      }
      const town = this.townAt(x, y, e.pointerType === 'touch' ? 14 : 6);
      this.events.pick(town >= 0 ? town : this.provinceAt(x, y), town >= 0);
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('pointerleave', () => this.events.leave());
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      const [x, y] = local(e);
      const unit = e.deltaMode === 1 ? 18 : 1;
      camera.zoomAt(x, y, Math.exp(-Math.max(-120, Math.min(120, e.deltaY * unit)) * (e.ctrlKey ? 0.01 : 0.0022)));
      this.touch();
    }, { passive: false });
    el.addEventListener('dblclick', (e) => {
      const [x, y] = local(e);
      const [gx, gy] = camera.toSheet(x, y);
      camera.go(gx + (camera.x - gx) / 2, gy + (camera.y - gy) / 2, Math.min(camera.most, camera.scale * 2), 350);
      this.touch();
    });
    el.addEventListener('keydown', (e) => {
      const step = 60;
      const moves: Record<string, [number, number]> = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
      if (moves[e.key]) camera.pan(...moves[e.key]);
      else if (e.key === '+' || e.key === '=') this.zoom(1.4);
      else if (e.key === '-') this.zoom(1 / 1.4);
      else if (e.key === 'Home' || e.key === '0') camera.home();
      else if (e.key === 'Enter') this.events.pick(this.provinceAt(camera.width / 2, camera.height / 2), false);
      else return;
      e.preventDefault();
      this.touch();
    });
  }

  zoom(factor: number): void {
    const { inset, width, height } = this.camera;
    this.camera.zoomAt((inset.left + width - inset.right) / 2, (inset.top + height - inset.bottom) / 2, factor);
    this.touch();
  }

  home(): void {
    this.camera.home();
    this.touch();
  }

  /** Render the whole sheet, as currently mapped, to an image. */
  async toImage(width = 3840): Promise<Blob> {
    const cam = new Camera();
    cam.width = width / 2;
    cam.height = Math.round((width / 2) * (480 / 768));
    cam.home(false);
    const base = document.createElement('canvas');
    const layer = new TerrainLayer(base, () => {});
    layer.tinted = this.terrain.tinted;
    layer.borders = this.terrain.borders;
    if (!this.geo || !this.scene) throw new Error('There is no map to draw yet.');
    layer.setGeography(this.geo, this.chronicle!.w.key);
    layer.setTint(tintFor(this.scene.chronicle, this.scene.lens, this.scene.year, null, this.scene.owners));
    layer.draw(cam, 2);
    const top = document.createElement('canvas');
    const letters = new Overlay(top);
    letters.setGeography(this.geo, RELIEF);
    letters.draw(cam, 2, { ...this.scene, selected: null, route: undefined });
    const out = document.createElement('canvas');
    out.width = base.width;
    out.height = base.height;
    const ctx = out.getContext('2d')!;
    ctx.drawImage(base, 0, 0);
    ctx.drawImage(top, 0, 0);
    return new Promise((resolve, reject) => out.toBlob((b) => (b ? resolve(b) : reject(new Error('The browser could not make the image.'))), 'image/png'));
  }
}
