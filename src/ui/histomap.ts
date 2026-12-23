import { agesOf, type Age } from '../chronicle/ages.ts';
import type { Chronicle } from '../chronicle/chronicle.ts';
import { INKS } from '../util/inks.ts';
import { SAMPLE } from '../sim/world.ts';
import { h } from './dom.ts';

const SANS = "'Archivo Variable', system-ui, sans-serif";
const SERIF = "'Brygada 1918 Variable', Georgia, serif";
const INK = '#14293a';
const WILD = '#dce7ea';
const HEAD = 21;
const FOOT = 17;

interface Band {
  id: number;
  first: number;
  top: Float32Array;
  size: Float32Array;
}

export interface HistomapEvents {
  scrub(year: number): void;
  pick(realm: number, year: number): void;
}

/**
 * A timeline in the manner of John B. Sparks’s 1931 “Histomap”: the full height is all the
 * people in the world, and each realm is a band as wide as its share of them.
 */
export class Histomap {
  readonly host: HTMLElement;
  private paper = document.createElement('canvas');
  private pen = document.createElement('canvas');
  private tip: HTMLElement;
  private events: HistomapEvents;
  private chronicle: Chronicle | null = null;
  private bands: Band[] = [];
  private order: number[] = [];
  private ordered = 0;
  private ages: Age[] = [];
  private samples = 0;
  private version = '';
  private from = 0;
  private to = 1;
  /** The span asked for by zooming; null shows everything. */
  private window: [number, number] | null = null;
  private year = 0;
  private selected = -1;
  private hovered = -1;
  private planned = 0;
  private branch = -1;

  constructor(host: HTMLElement, events: HistomapEvents) {
    this.host = host;
    this.events = events;
    this.tip = h('div', { class: 'strip-tip', hidden: true });
    this.pen.tabIndex = 0;
    this.pen.setAttribute('role', 'slider');
    this.pen.setAttribute('aria-label', 'Year. Left and right arrows move one year, with Shift ten; Page Up and Page Down move fifty.');
    host.append(this.paper, this.pen, this.tip);
    new ResizeObserver(() => this.redraw()).observe(host);
    this.hands();
  }

  /** `planned` is the last year being simulated towards, so the strip fills in as it goes. */
  update(c: Chronicle, year: number, selected: number, planned: number, branch: number): void {
    const fresh = this.chronicle !== c;
    if (fresh) {
      this.order = [];
      this.ordered = 0;
      this.version = '';
      this.window = null;
    }
    this.chronicle = c;
    this.year = year;
    this.selected = selected;
    this.planned = Math.max(planned, c.w.year);
    this.branch = branch;
    this.redraw();
    this.pen.setAttribute('aria-valuemin', '0');
    this.pen.setAttribute('aria-valuemax', String(c.w.year));
    this.pen.setAttribute('aria-valuenow', String(year));
    this.pen.setAttribute('aria-valuetext', `Year ${year}`);
  }

  relabel(): void {
    this.version = '';
    this.redraw();
  }

  ageAt(year: number): Age | undefined {
    return this.ages.find((a) => year >= a.from && year < a.to) ?? this.ages[this.ages.length - 1];
  }

  // --- Layout -----------------------------------------------------------------------------

  /** New realms are slotted in beside the realm they came from, or by where they lie west to east. */
  private place(c: Chronicle): void {
    const { realms, land } = c.w;
    for (; this.ordered < realms.length; this.ordered++) {
      const r = realms[this.ordered];
      if (r.claimantOf >= 0) continue;
      const beside = this.order.indexOf(r.parent);
      if (beside >= 0) {
        this.order.splice(beside + 1, 0, r.id);
        continue;
      }
      const x = land[r.capital].x;
      let i = this.order.findIndex((o) => land[realms[o].capital].x > x);
      if (i < 0) i = this.order.length;
      this.order.splice(i, 0, r.id);
    }
  }

  private build(c: Chronicle): void {
    const { w } = c;
    this.place(c);
    const n = w.popSamples.length;
    this.samples = n;
    const total = w.popSamples.map((s) => s.reduce((a, b) => a + b, 0));
    // A rebel court counts as part of the realm it is fighting over.
    const extra = new Map<number, Map<number, number>>();
    for (const r of w.realms) {
      if (r.claimantOf < 0) continue;
      const m = extra.get(r.claimantOf) ?? new Map<number, number>();
      r.popSamples.forEach((v, i) => m.set(r.since + i, (m.get(r.since + i) ?? 0) + v));
      extra.set(r.claimantOf, m);
    }
    const bands = this.order.map((id) => {
      const r = w.realms[id];
      const first = Math.max(0, r.since - 1);
      const last = Math.min(n - 1, r.since + r.popSamples.length);
      const m = extra.get(id);
      const size = new Float32Array(Math.max(0, last - first + 1));
      for (let k = 0; k < size.length; k++) {
        const s = first + k;
        const v = r.popSamples[s - r.since];
        size[k] = v === undefined ? 0 : (v + (m?.get(s) ?? 0)) / total[s];
      }
      return { id, first, size, top: new Float32Array(size.length) };
    });
    const owned = new Float32Array(n);
    for (const b of bands) b.size.forEach((v, k) => (owned[b.first + k] += v));
    const at = owned.map((v) => 1 - v);
    for (const b of bands) {
      for (let k = 0; k < b.size.length; k++) {
        b.top[k] = at[b.first + k];
        at[b.first + k] += b.size[k];
      }
    }
    this.bands = bands.filter((b) => b.size.some((v) => v > 0));
    this.ages = agesOf(c);
  }

  private get width(): number {
    return this.host.clientWidth;
  }
  private get height(): number {
    return this.host.clientHeight;
  }
  private x(year: number): number {
    return ((year - this.from) / (this.to - this.from)) * this.width;
  }
  private yearAt(x: number): number {
    return Math.max(0, Math.min(this.chronicle?.w.year ?? 0, Math.round(this.from + (x / this.width) * (this.to - this.from))));
  }

  // --- Drawing ----------------------------------------------------------------------------

  redraw(): void {
    const c = this.chronicle;
    if (!c || !this.width) return;
    [this.from, this.to] = this.window ?? [0, Math.max(50, this.planned)];
    const version = `${c.w.popSamples.length}|${this.width}|${this.height}|${this.from}|${this.to}|${this.selected}|${this.branch}|${c.aliases.size}`;
    if (c.w.popSamples.length !== this.samples || this.version === '') this.build(c);
    if (version !== this.version) {
      this.version = version;
      this.printPaper(c);
    }
    this.drawPen();
  }

  private sized(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
    const ratio = Math.min(2, devicePixelRatio || 1);
    const W = Math.round(this.width * ratio);
    const H = Math.round(this.height * ratio);
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W;
      canvas.height = H;
    }
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);
    return ctx;
  }

  private printPaper(c: Chronicle): void {
    const ctx = this.sized(this.paper);
    const { w } = c;
    const top = HEAD;
    const tall = this.height - HEAD - FOOT;
    const y = (v: number) => top + v * tall;
    const X = (s: number) => this.x(Math.min(s * SAMPLE, w.year));
    const end = this.x(w.year);

    ctx.fillStyle = WILD;
    ctx.fillRect(this.x(0), top, end - this.x(0), tall);

    const trace = (b: Band): Path2D => {
      const p = new Path2D();
      const n = b.size.length;
      const edge = (k: number, lower: boolean) => y(b.top[k] + (lower ? b.size[k] : 0));
      p.moveTo(X(b.first), edge(0, false));
      for (let k = 1; k < n; k++) {
        const mid = (X(b.first + k - 1) + X(b.first + k)) / 2;
        p.bezierCurveTo(mid, edge(k - 1, false), mid, edge(k, false), X(b.first + k), edge(k, false));
      }
      for (let k = n - 1; k >= 0; k--) {
        if (k === n - 1) p.lineTo(X(b.first + k), edge(k, true));
        else {
          const mid = (X(b.first + k) + X(b.first + k + 1)) / 2;
          p.bezierCurveTo(mid, edge(k + 1, true), mid, edge(k, true), X(b.first + k), edge(k, true));
        }
      }
      p.closePath();
      return p;
    };
    const dim = this.selected >= 0 && this.bands.some((b) => b.id === this.selected);
    ctx.lineJoin = 'round';
    for (const b of this.bands) {
      const shape = trace(b);
      ctx.globalAlpha = dim && b.id !== this.selected ? 0.42 : 1;
      ctx.fillStyle = INKS[w.realms[b.id].color];
      ctx.fill(shape);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = '#f7fafa';
      ctx.lineWidth = 1;
      ctx.stroke(shape);
    }

    // Lettering sits where a band is broadest, and only if it fits inside.
    ctx.fillStyle = INK;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const step = X(1) - X(0);
    for (const b of this.bands) {
      const text = c.realmName(w.realms[b.id]);
      let best = 0;
      let at = -1;
      for (let k = 1; k < b.size.length - 1; k++) {
        const room = b.size[k] * tall;
        if (room < 9 || room <= best) continue;
        const size = Math.min(26, room * 0.6);
        const half = Math.ceil((text.length * size * 0.33) / Math.max(1, step));
        if (k - half < 0 || k + half >= b.size.length || X(b.first + k - half) < 0 || X(b.first + k + half) > this.width) continue;
        let low = 0;
        let high = 1;
        for (let j = k - half; j <= k + half; j++) {
          low = Math.max(low, b.top[j]);
          high = Math.min(high, b.top[j] + b.size[j]);
        }
        const clear = (high - low) * tall;
        if (clear > best && clear > size * 0.95) {
          best = clear;
          at = k;
        }
      }
      if (at < 0) continue;
      const size = Math.max(8.5, Math.min(26, best * 0.6, b.size[at] * tall * 0.6));
      const half = Math.ceil((text.length * size * 0.33) / Math.max(1, step));
      let low = 0;
      let high = 1;
      for (let j = Math.max(0, at - half); j <= Math.min(b.size.length - 1, at + half); j++) {
        low = Math.max(low, b.top[j]);
        high = Math.min(high, b.top[j] + b.size[j]);
      }
      ctx.globalAlpha = dim && b.id !== this.selected ? 0.5 : 1;
      ctx.font = `620 ${size > 13 ? 'expanded' : 'normal'} ${size.toFixed(1)}px ${SANS}`;
      ctx.fillText(text, X(b.first + at), y((low + high) / 2) + size * 0.05);
      ctx.globalAlpha = 1;
    }
    if (this.x(0) >= 0) {
      const wild = 1 - this.bands.reduce((s, b) => s + (b.first <= 4 && b.first + b.size.length > 4 ? b.size[4 - b.first] : 0), 0);
      if (wild > 0.4 && step * 12 > 70) {
        ctx.fillStyle = '#5b7a89';
        ctx.textAlign = 'left';
        ctx.font = `italic 500 14px ${SERIF}`;
        ctx.fillText('Free peoples', this.x(0) + 10, y(Math.min(0.3, wild / 2)));
      }
    }

    // Ages above, years below.
    ctx.textBaseline = 'alphabetic';
    for (const a of this.ages) {
      const x0 = Math.max(0, this.x(a.from));
      const x1 = Math.min(this.width, this.x(a.to));
      if (x1 <= 0 || x0 >= this.width) continue;
      ctx.fillStyle = INK;
      if (a.from > 0) ctx.fillRect(Math.round(this.x(a.from)), 4, 1, HEAD - 4);
      ctx.font = `italic 500 13.5px ${SERIF}`;
      ctx.textAlign = 'left';
      let text = a.name;
      while (text.length > 3 && ctx.measureText(text).width > x1 - x0 - 12) text = `${text.replace(/…$/, '').slice(0, -1).trimEnd()}…`;
      if (text.length > 6 || text === a.name) ctx.fillText(text, x0 + 6, 15);
    }
    const span = this.to - this.from;
    const tick = [10, 20, 50, 100, 200, 500, 1000].find((t) => (t / span) * this.width > 52) ?? 1000;
    ctx.fillStyle = '#4b6574';
    ctx.font = `500 11px ${SANS}`;
    ctx.textAlign = 'center';
    for (let t = Math.ceil(this.from / tick) * tick; t <= this.to; t += tick) {
      const px = this.x(t);
      ctx.fillRect(Math.round(px), this.height - FOOT, 1, 4);
      if (px > 12 && px < this.width - 14) ctx.fillText(String(t), px, this.height - 3);
    }

    // The moments that turned everything.
    for (const e of w.events) {
      if (e.weight < 5) continue;
      const px = this.x(e.year);
      if (px < 0 || px > this.width) continue;
      ctx.fillStyle = e.kind === 'plague' ? '#5b3a78' : '#cf2f27';
      ctx.beginPath();
      ctx.moveTo(px - 3.5, top - 1);
      ctx.lineTo(px + 3.5, top - 1);
      ctx.lineTo(px, top + 5);
      ctx.fill();
    }
    if (this.branch >= 0) {
      const px = Math.round(this.x(this.branch));
      ctx.fillStyle = '#cf2f27';
      for (let k = top; k < top + tall; k += 7) ctx.fillRect(px, k, 1.5, 4);
    }
  }

  private drawPen(): void {
    const ctx = this.sized(this.pen);
    const px = this.x(this.year);
    if (this.hovered >= 0 && this.hovered !== this.year) {
      ctx.fillStyle = 'rgba(20,41,58,.35)';
      ctx.fillRect(Math.round(this.x(this.hovered)), HEAD, 1, this.height - HEAD - FOOT);
    }
    ctx.fillStyle = INK;
    ctx.fillRect(Math.round(px) - 1, HEAD - 5, 2, this.height - HEAD - FOOT + 9);
    ctx.font = `700 12px ${SANS}`;
    const text = String(this.year);
    const tw = ctx.measureText(text).width + 12;
    const left = Math.max(0, Math.min(this.width - tw, px - tw / 2));
    ctx.fillRect(left, this.height - FOOT - 1, tw, FOOT + 1);
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(text, left + tw / 2, this.height - 4);
  }

  // --- Reading ----------------------------------------------------------------------------

  private realmAt(year: number, py: number): number {
    const s = year / SAMPLE;
    const v = (py - HEAD) / (this.height - HEAD - FOOT);
    if (v < 0 || v > 1) return -1;
    for (const b of this.bands) {
      const k = s - b.first;
      if (k < 0 || k > b.size.length - 1) continue;
      const i = Math.min(b.size.length - 1, Math.round(k));
      if (v >= b.top[i] && v < b.top[i] + b.size[i]) return b.id;
    }
    return -1;
  }

  private hands(): void {
    const { pen, tip } = this;
    let down: [number, number] | null = null;
    let moved = false;
    const local = (e: MouseEvent): [number, number] => {
      const r = pen.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top];
    };
    pen.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      pen.setPointerCapture(e.pointerId);
      down = local(e);
      moved = false;
      if (Math.abs(down[0] - this.x(this.year)) < 10) this.events.scrub(this.yearAt(down[0]));
    });
    pen.addEventListener('pointermove', (e) => {
      const [x, y] = local(e);
      const c = this.chronicle;
      if (!c) return;
      const year = this.yearAt(x);
      if (down) {
        if (Math.abs(x - down[0]) > 3) moved = true;
        if (moved) this.events.scrub(year);
        tip.hidden = true;
        return;
      }
      this.hovered = year;
      const id = this.realmAt(year, y);
      const total = () => c.w.popSamples[Math.min(this.samples - 1, Math.round(year / SAMPLE))].reduce((a, b) => a + b, 0);
      let text = `Year ${year}`;
      if (id >= 0) {
        const r = c.w.realms[id];
        const share = c.realmStat(r, r.popSamples, year) / total();
        text = `${c.realmName(r)}, year ${year}. ${share < 0.01 ? 'Under 1' : Math.round(share * 100)}% of all people`;
      } else if (y > HEAD && y < this.height - FOOT) text = `Free peoples, year ${year}`;
      tip.textContent = text;
      tip.hidden = false;
      const w = tip.offsetWidth;
      tip.style.transform = `translate(${Math.max(4, Math.min(this.width - w - 4, x - w / 2))}px, ${Math.max(-34, y - 40)}px)`;
      this.drawPen();
    });
    const up = (e: PointerEvent) => {
      if (!down) return;
      const [x, y] = local(e);
      const year = this.yearAt(x);
      down = null;
      if (moved || e.type === 'pointercancel') return;
      this.events.pick(this.realmAt(year, y), year);
    };
    pen.addEventListener('pointerup', up);
    pen.addEventListener('pointercancel', up);
    pen.addEventListener('pointerleave', () => {
      this.hovered = -1;
      tip.hidden = true;
      this.drawPen();
    });
    pen.addEventListener('wheel', (e) => {
      e.preventDefault();
      const [x] = local(e);
      const end = Math.max(50, this.planned);
      const span = this.to - this.from;
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        const shift = (e.deltaX / this.width) * span;
        const from = Math.max(0, Math.min(end - span, this.from + shift));
        this.window = [from, from + span];
      } else {
        const pivot = this.from + (x / this.width) * span;
        const next = Math.max(40, Math.min(end, span * Math.exp(Math.max(-120, Math.min(120, e.deltaY)) * 0.0022)));
        const from = Math.max(0, Math.min(end - next, pivot - (x / this.width) * next));
        this.window = next >= end * 0.995 ? null : [from, from + next];
      }
      this.redraw();
    }, { passive: false });
    pen.addEventListener('dblclick', () => {
      this.window = null;
      this.redraw();
    });
    pen.addEventListener('keydown', (e) => {
      const steps: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowDown: -1, ArrowUp: 1, PageUp: 50, PageDown: -50 };
      const end = this.chronicle?.w.year ?? 0;
      let year = this.year;
      if (steps[e.key]) year += steps[e.key] * (e.shiftKey ? 10 : 1);
      else if (e.key === 'Home') year = 0;
      else if (e.key === 'End') year = end;
      else return;
      e.preventDefault();
      // Keys can come faster than frames, so count from here rather than from what was last drawn.
      this.year = Math.max(0, Math.min(end, year));
      this.events.scrub(this.year);
    });
  }
}
