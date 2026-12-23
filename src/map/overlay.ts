import type { Chronicle } from '../chronicle/chronicle.ts';
import { Countryside, marchesAt, type Spot } from '../chronicle/places.ts';
import type { Ref } from '../sim/types.ts';
import { INKS } from '../util/inks.ts';
import { Rng } from '../util/rng.ts';
import type { Feature, Geography } from '../world/types.ts';
import type { Camera } from './camera.ts';
import type { Lens } from './lenses.ts';
import { spotPicture, townPicture } from './pictures.ts';

const INK = '#14293a';
const HALO = 'rgba(250,251,248,.86)';
const WATER = '#1f5c7d';
const SIGNAL = '#cf2f27';
const SANS = "'Archivo Variable', 'Archivo', system-ui, sans-serif";
const SERIF = "'Brygada 1918 Variable', Georgia, serif";

interface RealmLabel {
  id: number;
  text: string;
  x: number;
  y: number;
  ax: number;
  ay: number;
  bend: number;
  span: number;
  area: number;
}

export interface Scene {
  chronicle: Chronicle;
  year: number;
  lens: Lens;
  selected: Ref | null;
  owners: Int32Array;
  /** Roads and lanes to pick out, as a journey. */
  route?: number[];
}

export type Box = [number, number, number, number];

/** Rivers, roads, towns and lettering, drawn over the terrain. */
export class Overlay {
  readonly canvas: HTMLCanvasElement;
  /** Town symbols on screen after the last draw, for picking. */
  marks: { p: number; x: number; y: number; r: number }[] = [];
  /** Smaller things on screen after the last draw: castles, villages, passes and the like. */
  spots: { spot: Spot; x: number; y: number; r: number }[] = [];
  /** Screen areas lettering should keep clear of, because something else is printed there. */
  avoid: Box[] = [];
  private ctx: CanvasRenderingContext2D;
  private geo: Geography | null = null;
  private rivers: Path2D[] = [];
  private pathShapes: Path2D[] = [];
  private pathIsSea: boolean[] = [];
  private labels: { owners: Int32Array; list: RealmLabel[] } | null = null;
  private widths = new Map<string, number>();
  private country: { of: Chronicle; is: Countryside } | null = null;
  private listed: { key: string; of: Chronicle | null; list: Spot[] } = { key: '', of: null, list: [] };
  private parcels = new Map<string, Path2D[]>();

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
  }

  heightAt(x: number, y: number): number {
    const { geo } = this;
    if (!geo) return 0;
    const i = Math.max(0, Math.min(geo.h - 1, Math.floor(y))) * geo.w + Math.max(0, Math.min(geo.w - 1, Math.floor(x)));
    return Math.max(0, geo.height[i]);
  }

  setGeography(geo: Geography | null, relief: number): void {
    this.geo = geo;
    this.labels = null;
    this.country = null;
    this.parcels.clear();
    this.rivers = [];
    this.pathShapes = [];
    if (!geo) return;
    const at = (x: number, y: number): [number, number] => [x, y - this.heightAt(x, y) * relief];
    this.rivers = [0, 1, 2, 3].map(() => new Path2D());
    for (const r of geo.rivers) {
      const n = r.flow.length;
      let bucket = -1;
      for (let k = 0; k < n; k++) {
        const [x, y] = at(r.points[k * 2], r.points[k * 2 + 1]);
        const b = r.flow[k] > 2.6 ? 3 : r.flow[k] > 1.7 ? 2 : r.flow[k] > 1 ? 1 : 0;
        if (b !== bucket) {
          if (k > 0) this.rivers[bucket].lineTo(x, y);
          this.rivers[b].moveTo(x, y);
          bucket = b;
        } else this.rivers[b].lineTo(x, y);
      }
    }
    this.pathIsSea = geo.paths.map(() => false);
    for (const p of geo.provinces) for (const l of p.links) if (l.sea) this.pathIsSea[l.path] = true;
    this.pathShapes = geo.paths.map((flat, i) => {
      const s = new Path2D();
      for (let k = 0; k < flat.length; k += 2) {
        const [x, y] = this.pathIsSea[i] ? [flat[k], flat[k + 1]] : at(flat[k], flat[k + 1]);
        if (k === 0) s.moveTo(x, y);
        else s.lineTo(x, y);
      }
      return s;
    });
  }

  invalidate(): void {
    this.labels = null;
  }

  private measure(font: string, text: string): number {
    const k = font + text;
    let w = this.widths.get(k);
    if (w === undefined) {
      if (this.widths.size > 6000) this.widths.clear();
      this.ctx.font = font;
      this.widths.set(k, (w = this.ctx.measureText(text).width));
    }
    return w;
  }

  draw(camera: Camera, ratio: number, scene: Scene | null): void {
    const { ctx, canvas, geo } = this;
    const W = Math.round(camera.width * ratio);
    const H = Math.round(camera.height * ratio);
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W;
      canvas.height = H;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    this.marks = [];
    this.spots = [];
    if (!geo) return;
    const { scale } = camera;
    const sheet = () => ctx.setTransform(scale * ratio, 0, 0, scale * ratio, (camera.width / 2 - camera.x * scale) * ratio, (camera.height / 2 - camera.y * scale) * ratio);
    const screen = () => ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const zoom = scale / camera.fit;

    sheet();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = scene && scene.lens !== 'land' ? '#5f9dba' : '#3f87a8';
    const grow = Math.sqrt(zoom);
    [0.45, 0.75, 1.15, 1.75].forEach((width, i) => {
      if (i === 0 && zoom < 1.5) return;
      ctx.lineWidth = (width * grow) / scale;
      ctx.stroke(this.rivers[i]);
    });
    if (!scene) return;
    if (zoom > 6.5 && (scene.lens === 'land' || scene.lens === 'realms')) this.drawFields(camera, scene, zoom);
    this.drawRoutes(scene, scale, zoom);
    if (scene.route?.length) {
      for (const [color, width, dash] of [['#fff', 6.5, []], [SIGNAL, 3, [7, 5]]] as const) {
        ctx.strokeStyle = color;
        ctx.lineWidth = width / scale;
        ctx.setLineDash(dash.map((d) => d / scale));
        for (const i of scene.route) ctx.stroke(this.pathShapes[i]);
      }
      ctx.setLineDash([]);
    }
    screen();
    this.drawTroubles(camera, scene);
    if (scene.lens === 'realms' || scene.lens === 'land') this.drawMarches(camera, scene, zoom);

    const boxes: Box[] = [...this.avoid];
    this.drawFeatures(camera, scene, zoom, boxes);
    const letters = scene.lens === 'realms' ? this.drawRealms(camera, scene) : [];
    this.drawTowns(camera, scene, zoom, boxes, letters);
    if (zoom > 2.1) this.drawSpots(camera, scene, zoom, boxes);
  }

  private spotsOf(scene: Scene): Spot[] {
    const { chronicle: c, year } = scene;
    // Another timeline of the same world has the same hills but not the same castles.
    if (this.country?.of.w.key !== c.w.key || !this.country) this.country = { of: c, is: new Countryside(c) };
    const key = `${year}|${c.aliases.size}`;
    if (this.listed.key !== key || this.listed.of !== c) this.listed = { key, of: c, list: this.country.is.at(c, year).sort((a, b) => b.rank - a.rank) };
    return this.listed.list;
  }

  /** Ploughland around the villages, drawn on the sheet itself. */
  private drawFields(camera: Camera, scene: Scene, zoom: number): void {
    const { ctx } = this;
    const { land } = scene.chronicle.w;
    const colours = ['#ead98a', '#cfdc92', '#dcc07a', '#b6cf82'];
    const [x0, y0] = camera.toSheet(-60, -60);
    const [x1, y1] = camera.toSheet(camera.width + 60, camera.height + 160);
    ctx.globalAlpha = Math.min(1, (zoom - 6.5) / 2.5) * (scene.lens === 'land' ? 0.62 : 0.34);
    for (const v of this.spotsOf(scene)) {
      if (v.kind !== 'village' || v.x < x0 || v.x > x1 || v.y < y0 || v.y > y1 || land[v.province].fertility < 0.12) continue;
      const id = `${v.x},${v.y}`;
      let shapes = this.parcels.get(id);
      if (!shapes) {
        const rng = new Rng(Math.round(v.x * 97), Math.round(v.y * 89), 810);
        const turn = rng.range(0, 3.14);
        const [a, b] = [Math.cos(turn), Math.sin(turn)];
        shapes = colours.map(() => new Path2D());
        const h = this.heightAt(v.x, v.y) * camera.relief;
        for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
          if ((i === 0 && j === 0) || rng.chance(0.24)) continue;
          const [u, k] = [i * 0.52 + rng.range(-0.04, 0.04), j * 0.36 + rng.range(-0.03, 0.03)];
          if (this.wetAt(v.x + u * a - k * b, v.y + u * b + k * a)) continue;
          const shape = shapes[rng.int(0, colours.length - 1)];
          [[-0.24, -0.16], [0.24, -0.16], [0.24, 0.16], [-0.24, 0.16]].forEach(([p, q], n) => {
            const [px, py] = [v.x + (u + p) * a - (k + q) * b, v.y + (u + p) * b + (k + q) * a - h];
            if (n) shape.lineTo(px, py);
            else shape.moveTo(px, py);
          });
          shape.closePath();
        }
        this.parcels.set(id, shapes);
      }
      shapes.forEach((shape, i) => {
        ctx.fillStyle = colours[i];
        ctx.fill(shape);
      });
    }
    ctx.globalAlpha = 1;
  }

  private wetAt(x: number, y: number): boolean {
    const { geo } = this;
    if (!geo) return true;
    return geo.water[Math.max(0, Math.min(geo.h - 1, Math.floor(y))) * geo.w + Math.max(0, Math.min(geo.w - 1, Math.floor(x)))] > -0.3;
  }

  /** Where armies went, as arrows in their own colours: solid if they took the place, cut short if not. */
  private drawMarches(camera: Camera, scene: Scene, zoom: number): void {
    const { ctx } = this;
    const { w } = scene.chronicle;
    for (const m of marchesAt(scene.chronicle, scene.year)) {
      if (m.dead < 900 && zoom < 2) continue;
      const [a, b] = [w.land[m.from], w.land[m.to]];
      let [ax, ay] = camera.toScreen(a.x, a.y, this.heightAt(a.x, a.y));
      const [bx, by] = camera.toScreen(b.x, b.y, this.heightAt(b.x, b.y));
      let gap = Math.hypot(bx - ax, by - ay);
      if (gap < 1) continue;
      // Seen from afar provinces are small: let the arrow come from further back, so that it can be read.
      const least = Math.min(54, 30 + Math.sqrt(m.dead) * 0.3);
      if (gap < least) {
        [ax, ay] = [bx - ((bx - ax) / gap) * least, by - ((by - ay) / gap) * least];
        gap = least;
      }
      if ( Math.max(ax, bx) < 0 || Math.max(ay, by) < 0 || Math.min(ax, bx) > camera.width || Math.min(ay, by) > camera.height) continue;
      const [ux, uy] = [(bx - ax) / gap, (by - ay) / gap];
      const wide = Math.min(11, 4 + Math.sqrt(m.dead) / 26) * Math.min(1.7, 0.84 + zoom * 0.1);
      const [from, to] = [Math.min(gap * 0.2, 14), m.won ? gap - Math.min(gap * 0.16, 10) : gap * 0.68];
      const bend = gap * 0.13 * (m.from < m.to ? 1 : -1);
      const at = (t: number, side: number): [number, number] => {
        const s = (t - from) / (to - from);
        const off = bend * 4 * s * (1 - s) + side;
        return [ax + ux * t - uy * off, ay + uy * t + ux * off];
      };
      const neck = to - wide * 2.1;
      if (neck <= from) continue;
      ctx.beginPath();
      const steps = 9;
      for (let i = 0; i <= steps; i++) ctx[i ? 'lineTo' : 'moveTo'](...at(from + ((neck - from) * i) / steps, -wide * (0.28 + (0.4 * i) / steps)));
      ctx.lineTo(...at(neck, -wide * 1.45));
      ctx.lineTo(...at(to, 0));
      ctx.lineTo(...at(neck, wide * 1.45));
      for (let i = steps; i >= 0; i--) ctx.lineTo(...at(from + ((neck - from) * i) / steps, wide * (0.28 + (0.4 * i) / steps)));
      ctx.closePath();
      ctx.globalAlpha = m.age === 0 ? 1 : m.age === 1 ? 0.78 : 0.5;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.fillStyle = INKS[w.realms[m.realm].color];
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.3;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }

  private drawSpots(camera: Camera, scene: Scene, zoom: number, boxes: Box[]): void {
    const { ctx } = this;
    const from: Record<Spot['kind'], [number, number]> = {
      // Zoom at which each appears, and at which its name does.
      peak: [2.2, 3.2], ruin: [2.6, 4.4], mound: [2.6, 4.4], castle: [2.8, 4], pass: [3, 4.6], mine: [3.2, 99], monastery: [3.6, 5.2], field: [3.4, 4.4], crop: [4, 99], bridge: [5, 99], village: [4.2, 7.2], deserted: [6, 8.5],
    };
    const k = Math.min(1.9, 0.62 + zoom * 0.085);
    for (const spot of this.spotsOf(scene)) {
      const [shows, names] = from[spot.kind];
      if (zoom < shows) continue;
      const [x, y] = camera.toScreen(spot.x, spot.y, this.heightAt(spot.x, spot.y));
      if (x < -10 || y < -10 || x > camera.width + 10 || y > camera.height + 10) continue;
      const r = (spot.kind === 'village' || spot.kind === 'deserted' || spot.kind === 'crop' ? 4.2 : 5.4) * k;
      const box: Box = [x - r, y - r, x + r, y + r];
      if (hits(box, boxes)) continue;
      boxes.push(box);
      this.spots.push({ spot, x, y, r: r + 3 });
      spotPicture(ctx, spot.kind, x, y, k);
      if (zoom < names || !spot.name) continue;
      const grand = spot.kind === 'castle' || spot.kind === 'peak' || spot.kind === 'pass';
      const size = spot.kind === 'village' || spot.kind === 'deserted' || spot.kind === 'field' ? 10.5 : 11.5;
      const land = spot.kind === 'peak' || spot.kind === 'pass';
      const font = land ? `italic 560 ${size + 1}px ${SERIF}` : `${grand ? 560 : 430} semi-condensed ${size}px ${SANS}`;
      const text = spot.kind === 'peak' && zoom > 5 ? `${spot.name} ${spot.note.split(' ')[0]}` : spot.name;
      const tw = this.measure(font, text);
      const spots: [number, number][] = [[x + r + 3, y], [x - r - 3 - tw, y], [x - tw / 2, y + r + 7], [x - tw / 2, y - r - 7]];
      const place = spots.find(([px, py]) => !hits([px - 1, py - 6, px + tw + 1, py + 6], boxes));
      if (!place) continue;
      boxes.push([place[0] - 1, place[1] - 6, place[0] + tw + 1, place[1] + 6]);
      ctx.font = font;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.strokeStyle = 'rgba(250,251,248,.8)';
      ctx.lineWidth = 2.6;
      ctx.lineJoin = 'round';
      ctx.strokeText(text, ...place);
      ctx.fillStyle = land ? '#5c3f33' : spot.kind === 'deserted' ? '#6a7b83' : spot.kind === 'field' ? '#7c3b34' : INK;
      ctx.fillText(text, ...place);
    }
  }

  private drawRoutes(scene: Scene, scale: number, zoom: number): void {
    const { ctx } = this;
    const { w } = scene.chronicle;
    const trade = scene.lens === 'trade';
    if (!w.routeSamples.length || (!trade && zoom < 2.4)) return;
    const flow = w.routeSamples[Math.max(0, Math.min(w.routeSamples.length - 1, Math.floor((scene.year - 1) / 10)))];
    if (scene.year < 1) return;
    for (let i = 0; i < flow.length; i++) {
      const v = flow[i];
      if (v < (trade ? 0.6 : 3)) continue;
      const sea = this.pathIsSea[i];
      if (sea && !trade) continue;
      const width = trade ? Math.min(7, 0.5 + Math.sqrt(v) * 0.42) * Math.min(2, Math.sqrt(zoom)) : 0.9;
      ctx.lineWidth = width / scale;
      ctx.strokeStyle = trade ? (sea ? 'rgba(20,74,110,.72)' : 'rgba(160,62,40,.78)') : 'rgba(122,78,54,.6)';
      ctx.setLineDash(sea ? [Math.max(4, width * 1.6) / scale, Math.max(3.5, width * 1.3) / scale] : []);
      ctx.stroke(this.pathShapes[i]);
    }
    ctx.setLineDash([]);
  }

  /** Battles, sackings and sickness of the last few years. */
  private drawTroubles(camera: Camera, scene: Scene): void {
    const { ctx } = this;
    const { chronicle: c, year } = scene;
    const { w } = c;
    for (const plague of w.plagues) {
      if (plague.start > year || (plague.end >= 0 && plague.end < year - 3)) continue;
      for (const [p, y] of plague.struck) {
        const age = year - y;
        if (age < 0 || age > 4) continue;
        const q = w.land[p];
        const [x, sy] = camera.toScreen(q.x, q.y, this.heightAt(q.x, q.y));
        const r = Math.sqrt(q.area / 3.1) * camera.scale * 0.8;
        ctx.fillStyle = `rgba(52,30,66,${0.34 * (1 - age / 5)})`;
        ctx.beginPath();
        ctx.arc(x, sy, r, 0, 7);
        ctx.fill();
      }
    }
    const from = year - 3;
    for (let i = w.wars.length - 1; i >= 0; i--) {
      const war = w.wars[i];
      if (war.start > year || (war.end >= 0 && war.end < from)) continue;
      for (const b of war.battles) {
        if (b.year > year || b.year < from || (b.dead < 1500 && camera.scale < 3.5)) continue;
        const q = w.land[b.province];
        const [x, y] = camera.toScreen(q.x, q.y, this.heightAt(q.x, q.y));
        const s = Math.min(9, 3.6 + Math.sqrt(b.dead) / 40);
        ctx.globalAlpha = 1 - (year - b.year) / 5;
        for (const [color, width] of [[HALO, 4.6], [SIGNAL, 2.1]] as const) {
          ctx.strokeStyle = color;
          ctx.lineWidth = width;
          ctx.beginPath();
          ctx.moveTo(x - s, y - s - 9);
          ctx.lineTo(x + s, y + s - 9);
          ctx.moveTo(x + s, y - s - 9);
          ctx.lineTo(x - s, y + s - 9);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }
    }
  }

  private spaced(text: string, x: number, y: number, font: string, color: string, spacing: number, halo: string | null, angle = 0): void {
    const { ctx } = this;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.font = font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if ('letterSpacing' in ctx) ctx.letterSpacing = `${spacing}px`;
    if (halo) {
      ctx.strokeStyle = halo;
      ctx.lineWidth = 3;
      ctx.strokeText(text, spacing / 2, 0);
    }
    ctx.fillStyle = color;
    ctx.fillText(text, spacing / 2, 0);
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
    ctx.restore();
  }

  private drawFeatures(camera: Camera, scene: Scene, zoom: number, boxes: Box[]): void {
    const { geo } = this;
    const physical = scene.lens === 'land';
    const order = [...geo!.features].sort((a, b) => b.size - a.size);
    for (const f of order) {
      const wet = f.kind === 'sea' || f.kind === 'bay' || f.kind === 'lake';
      if (f.kind === 'river') {
        if (zoom > (physical ? 2 : 3.2)) this.riverName(camera, scene, f);
        continue;
      }
      if (!wet && !physical && zoom < 3) continue;
      const width = f.span * 2 * camera.scale;
      const text = scene.chronicle.featureName(f.id);
      const least = f.kind === 'lake' ? 34 : wet ? 60 : f.kind === 'island' ? 26 : f.kind === 'range' ? 74 : 128;
      if (width < least) continue;
      const size = Math.max(10.5, Math.min(wet ? 21 : 15, (width / text.length) * (wet ? 0.95 : 1.1)));
      const font = wet ? `italic 500 ${size}px ${SERIF}` : f.kind === 'range' ? `italic 600 ${size}px ${SERIF}` : `italic 500 ${size}px ${SERIF}`;
      const natural = this.measure(font, text);
      const spacing = wet || f.kind === 'range' ? Math.max(0, Math.min(size * 0.55, (width * 0.7 - natural) / text.length)) : 0.4;
      const total = natural + spacing * text.length;
      if (natural > width * 1.7 && f.kind !== 'lake') continue;
      const angle = f.kind === 'range' || f.kind === 'lake' ? Math.max(-0.85, Math.min(0.85, Math.atan2(f.ay, f.ax))) : 0;
      const [x, y] = camera.toScreen(f.x, f.y, wet ? 0 : this.heightAt(f.x, f.y));
      if (x < -200 || y < -60 || x > camera.width + 200 || y > camera.height + 60) continue;
      const hw = (total / 2) * Math.cos(angle) + 4;
      const hh = size * 0.6 + Math.abs((total / 2) * Math.sin(angle));
      const box: Box = [x - hw, y - hh, x + hw, y + hh];
      if (hits(box, boxes)) continue;
      boxes.push(box);
      const color = wet ? WATER : f.kind === 'range' ? '#5c3f33' : f.kind === 'forest' ? '#2f5a3b' : f.kind === 'desert' ? '#8a5a2a' : f.kind === 'marsh' ? '#2f6670' : '#4a5a3a';
      this.spaced(text, x, y, font, color, spacing, wet ? null : 'rgba(250,250,244,.5)', angle);
    }
  }

  private riverName(camera: Camera, scene: Scene, f: Feature): void {
    const r = this.geo!.rivers.find((x) => x.feature === f.id);
    if (!r) return;
    const text = scene.chronicle.featureName(f.id);
    const size = 11.5;
    const font = `italic 500 ${size}px ${SERIF}`;
    const need = this.measure(font, text) + text.length * 1.2;
    const pts: [number, number][] = [];
    for (let k = 0; k < r.points.length; k += 2) pts.push(camera.toScreen(r.points[k], r.points[k + 1], this.heightAt(r.points[k], r.points[k + 1])));
    if (pts[0][0] > pts[pts.length - 1][0]) pts.reverse();
    const run = [0];
    for (let k = 1; k < pts.length; k++) run.push(run[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
    const total = run[run.length - 1];
    if (total < need * 1.7) return;
    const at = (d: number): [number, number, number] => {
      let k = 1;
      while (k < run.length - 1 && run[k] < d) k++;
      const t = (d - run[k - 1]) / (run[k] - run[k - 1] || 1);
      const [a, b] = [pts[k - 1], pts[k]];
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, Math.atan2(b[1] - a[1], b[0] - a[0])];
    };
    const { ctx } = this;
    let d = (total - need) / 2;
    const [cx, cy] = at(total / 2);
    if (cx < 0 || cy < 0 || cx > camera.width || cy > camera.height) return;
    ctx.font = font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    for (const ch of text) {
      const cw = this.measure(font, ch) + 1.2;
      // Average the direction over a few letters so the name flows instead of rattling.
      const [x0, y0] = at(Math.max(0, d - 12));
      const [x1, y1] = at(Math.min(total, d + cw + 12));
      const [x, y] = at(d + cw / 2);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.atan2(y1 - y0, x1 - x0));
      ctx.strokeStyle = 'rgba(250,250,244,.7)';
      ctx.lineWidth = 2.6;
      ctx.strokeText(ch, 0, -4);
      ctx.fillStyle = WATER;
      ctx.fillText(ch, 0, -4);
      ctx.restore();
      d += cw;
    }
  }

  /** Lay each realm's name along the long axis of its land, bent to follow it. */
  private layoutRealms(scene: Scene): RealmLabel[] {
    const { land } = scene.chronicle.w;
    const groups = new Map<number, number[]>();
    scene.owners.forEach((o, p) => {
      if (o < 0) return;
      const g = groups.get(o);
      if (g) g.push(p);
      else groups.set(o, [p]);
    });
    const out: RealmLabel[] = [];
    for (const [id, all] of groups) {
      // Letter the largest connected block of land.
      const left = new Set(all);
      let block: number[] = [];
      let blockArea = 0;
      while (left.size) {
        const start = left.values().next().value as number;
        left.delete(start);
        const part = [start];
        let area = land[start].area;
        for (let i = 0; i < part.length; i++) {
          for (const l of land[part[i]].links) {
            if ((l.sea && l.cost > 26) || !left.has(l.to)) continue;
            left.delete(l.to);
            part.push(l.to);
            area += land[l.to].area;
          }
        }
        if (area > blockArea) {
          block = part;
          blockArea = area;
        }
      }
      let mx = 0;
      let my = 0;
      for (const p of block) {
        mx += (land[p].x * land[p].area) / blockArea;
        my += ((land[p].y - this.heightAt(land[p].x, land[p].y) * 15) * land[p].area) / blockArea;
      }
      let xx = 0;
      let xy = 0;
      let yy = 0;
      for (const p of block) {
        const dx = land[p].x - mx;
        const dy = land[p].y - this.heightAt(land[p].x, land[p].y) * 15 - my;
        const own = land[p].area / blockArea;
        xx += own * (dx * dx + land[p].area / 12);
        yy += own * (dy * dy + land[p].area / 12);
        xy += own * dx * dy;
      }
      let angle = 0.5 * Math.atan2(2 * xy, xx - yy);
      // Prefer near-level lettering; steep names are hard to read.
      angle = Math.max(-0.7, Math.min(0.7, angle));
      const ax = Math.cos(angle);
      const ay = Math.sin(angle);
      let tt = 0;
      let t4 = 0;
      let nt = 0;
      let along = 0;
      for (const p of block) {
        const dx = land[p].x - mx;
        const dy = land[p].y - this.heightAt(land[p].x, land[p].y) * 15 - my;
        const t = dx * ax + dy * ay;
        const u = -dx * ay + dy * ax;
        const own = land[p].area / blockArea;
        along += own * (t * t + land[p].area / 12);
        tt += own * t * t;
        t4 += own * t * t * t * t;
        nt += own * u * t * t;
      }
      const span = 1.75 * Math.sqrt(along);
      const curve = block.length > 4 && t4 - tt * tt > 1 ? nt / (t4 - tt * tt) : 0;
      const bend = Math.max(-0.3 / span, Math.min(0.3 / span, curve));
      out.push({ id, text: scene.chronicle.realmName(scene.chronicle.w.realms[id]).toUpperCase(), x: mx, y: my, ax, ay, bend, span, area: blockArea });
    }
    return out.sort((a, b) => b.area - a.area);
  }

  private drawRealms(camera: Camera, scene: Scene): Box[] {
    const { ctx } = this;
    if (!this.labels || this.labels.owners !== scene.owners) this.labels = { owners: scene.owners, list: this.layoutRealms(scene) };
    const taken: Box[] = [...this.avoid];
    for (const l of this.labels.list) {
      const room = l.span * 2 * camera.scale * 0.8;
      const height = (l.area / (l.span * 2)) * camera.scale;
      const best = Math.min(46, height * 0.42, (room / l.text.length) * 1.25);
      const [cx, cy] = [(l.x - camera.x) * camera.scale + camera.width / 2, (l.y - camera.y) * camera.scale + camera.height / 2];
      if (cx < -room || cy < -200 || cx > camera.width + room || cy > camera.height + 200) continue;

      // Try the full-size name along the land's axis, then humbler settings until one is clear.
      for (const [shrink, spread, tilt] of [[1, 1, 1], [0.78, 0.7, 1], [0.7, 0.35, 0.4], [0.55, 0, 0]] as const) {
        const size = Math.max(8.2, best * shrink);
        if (best * shrink < 6) break;
        const font = `650 ${size > 12 ? 'expanded' : 'normal'} ${size.toFixed(1)}px ${SANS}`;
        const widths = [...l.text].map((ch) => this.measure(font, ch));
        const natural = widths.reduce((a, b) => a + b, 0);
        const gap = Math.max(size * 0.05, Math.min(size * 0.85, ((room - natural) / Math.max(1, l.text.length - 1)) * spread));
        const total = natural + gap * (l.text.length - 1);
        if (natural > room * 1.5) continue;
        const angle = Math.atan2(l.ay, l.ax) * tilt;
        const [ax, ay] = [Math.cos(angle), Math.sin(angle)];
        const bend = (l.bend / camera.scale) * tilt;
        const middle = (bend * total * total) / 12;
        const glyphs: [string, number, number, number][] = [];
        const boxes: Box[] = [];
        let t = -total / 2;
        [...l.text].forEach((ch, i) => {
          const m = t + widths[i] / 2;
          const u = bend * m * m - middle;
          const x = cx + m * ax - u * ay;
          const y = cy + m * ay + u * ax;
          glyphs.push([ch, x, y, angle + Math.atan(2 * bend * m)]);
          const half = Math.max(widths[i], size * 0.6) / 2 + gap * 0.35 + 1;
          boxes.push([x - half, y - size * 0.6, x + half, y + size * 0.6]);
          t += widths[i] + gap;
        });
        if (boxes.some((b) => hits(b, taken))) continue;
        taken.push(...boxes);
        const selected = scene.selected?.kind === 'realm' && scene.selected.id === l.id;
        ctx.font = font;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.strokeStyle = selected ? '#fff' : 'rgba(252,252,248,.5)';
        ctx.lineWidth = selected ? 5 : Math.min(4, size * 0.2);
        ctx.fillStyle = INK;
        for (const pass of [0, 1]) {
          for (const [ch, x, y, a] of glyphs) {
            ctx.save();
            ctx.translate(x, y);
            ctx.rotate(a);
            if (pass === 0) ctx.strokeText(ch, 0, 0);
            else ctx.fillText(ch, 0, 0);
            ctx.restore();
          }
        }
        break;
      }
    }
    return taken;
  }

  private drawTowns(camera: Camera, scene: Scene, zoom: number, boxes: Box[], letters: Box[]): void {
    const { ctx } = this;
    const { chronicle: c, year, owners } = scene;
    const { w } = c;
    const capitals = new Set<number>();
    for (const r of w.realms) if (c.lives(r, year) && r.claimantOf < 0) capitals.add(c.capitalAt(r, year));
    const towns: { p: number; x: number; y: number; size: number; capital: boolean; rank: number }[] = [];
    for (let p = 0; p < w.n; p++) {
      const q = w.land[p];
      const [x, y] = camera.toScreen(q.x, q.y, this.heightAt(q.x, q.y));
      if (x < -20 || y < -20 || x > camera.width + 20 || y > camera.height + 20) continue;
      const size = c.cityAt(p, year);
      const capital = capitals.has(p) && owners[p] >= 0;
      const chosen = scene.selected?.kind === 'province' && scene.selected.id === p;
      towns.push({ p, x, y, size, capital, rank: size * (capital ? 3 : 1) + (chosen ? 1e9 : 0) });
    }
    towns.sort((a, b) => b.rank - a.rank || a.p - b.p);
    // Few symbols on the whole sheet, every place once you are close.
    const limit = Math.round(26 * zoom * zoom + 14);
    const shown = towns.slice(0, limit);
    const k = Math.min(1.5, 0.82 + 0.16 * zoom);
    const drawn = zoom >= 4;
    const reach = new Map<number, { half: number; up: number }>();
    if (drawn) {
      // Southern towns stand in front of northern ones.
      for (const t of [...shown].sort((a, b) => a.y - b.y)) {
        const flag = owners[t.p] >= 0 ? INKS[w.realms[owners[t.p]].color] : '#fff';
        const size = townPicture(ctx, t.x, t.y, Math.min(2, 0.7 + zoom * 0.075), t.size, t.p * 31 + w.key, t.capital, flag);
        reach.set(t.p, size);
        this.marks.push({ p: t.p, x: t.x, y: t.y - size.up * 0.3, r: size.half * 0.8 });
        boxes.push([t.x - size.half, t.y - size.up, t.x + size.half, t.y + 8]);
      }
    }
    for (const t of drawn ? [] : shown) {
      const r = (t.size > 60000 ? 4.6 : t.size > 25000 ? 3.8 : t.size > 9000 ? 3 : 2.1) * k;
      this.marks.push({ p: t.p, x: t.x, y: t.y, r });
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = INK;
      ctx.fillStyle = '#fff';
      if (t.capital) {
        const s = r + 0.9;
        ctx.fillRect(t.x - s - 1.4, t.y - s - 1.4, 2 * s + 2.8, 2 * s + 2.8);
        ctx.fillStyle = INK;
        ctx.fillRect(t.x - s, t.y - s, 2 * s, 2 * s);
        ctx.fillStyle = '#fff';
        ctx.fillRect(t.x - s * 0.36, t.y - s * 0.36, s * 0.72, s * 0.72);
      } else {
        ctx.beginPath();
        ctx.arc(t.x, t.y, r, 0, 7);
        ctx.fill();
        ctx.stroke();
        if (t.size > 9000) {
          ctx.fillStyle = INK;
          ctx.beginPath();
          ctx.arc(t.x, t.y, r * 0.42, 0, 7);
          ctx.fill();
        }
      }
      boxes.push([t.x - r - 1, t.y - r - 1, t.x + r + 1, t.y + r + 1]);
    }
    const names = Math.round(15 * zoom * zoom + 10);
    shown.slice(0, names).forEach((t) => {
      const big = t.size > 25000 || t.capital;
      const size = Math.min(15, (t.size > 60000 ? 13 : big ? 12 : 11) * Math.min(1.15, 0.95 + zoom * 0.03));
      const font = `${t.capital ? 640 : big ? 560 : 480} semi-condensed ${size}px ${SANS}`;
      const text = c.place(t.p, year).text;
      const tw = this.measure(font, text);
      const off = drawn ? reach.get(t.p)!.half + 3 : 8 * k;
      const under = drawn ? 14 : off + 5;
      const over = drawn ? reach.get(t.p)!.up + 7 : off + 4;
      const spots: [number, number][] = [[t.x + off, t.y], [t.x - off - tw, t.y], [t.x - tw / 2, t.y - over], [t.x - tw / 2, t.y + under]];
      if (drawn) spots.unshift(spots.pop()!);
      const boxAt = ([x, y]: [number, number]): Box => [x - 1, y - size * 0.56, x + tw + 1, y + size * 0.56];
      const free = spots.find((s) => !hits(boxAt(s), boxes) && !hits(boxAt(s), letters)) ?? (t.capital || t.size > 60000 ? spots.find((s) => !hits(boxAt(s), boxes)) : undefined);
      if (!free) return;
      boxes.push(boxAt(free));
      ctx.font = font;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.strokeStyle = HALO;
      ctx.lineWidth = 3;
      ctx.strokeText(text, free[0], free[1]);
      ctx.fillStyle = INK;
      ctx.fillText(text, free[0], free[1]);
    });
    if (scene.selected?.kind === 'province') {
      const t = shown.find((x) => x.p === scene.selected!.id);
      if (t) {
        ctx.strokeStyle = SIGNAL;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(t.x, t.y, drawn ? reach.get(t.p)!.half + 4 : 11, 0, 7);
        ctx.stroke();
      }
    }
  }
}

function hits(a: Box, list: Box[]): boolean {
  for (const b of list) if (a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]) return true;
  return false;
}
