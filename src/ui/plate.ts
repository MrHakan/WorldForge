import type { App } from './app.ts';
import { accountOf } from '../chronicle/battles.ts';
import { drawBattle } from '../plans/battle.ts';
import { drawDungeon } from '../plans/dungeon.ts';
import { drawTree } from '../plans/tree.ts';
import { drawTown } from '../plans/town.ts';
import { cityWords } from './words.ts';
import { h, icon } from './dom.ts';
import { download } from './storage.ts';

const NS = 'http://www.w3.org/2000/svg';

/** Styles travel inside the drawing, so that a saved plan looks the same on its own. */
const STYLE = `
text{font-family:'Archivo Variable',Archivo,system-ui,sans-serif;text-anchor:middle;fill:#14293a}
.open{fill:#f7f3e6}.green{fill:#b9cf96}.house{fill:#e2a088;stroke:#8d4433;stroke-width:.35}
.burnt{fill:none;stroke:#8d4433;stroke-width:.4;stroke-dasharray:1 1}
.furrow{stroke:#a9ba80;stroke-width:.35;fill:none}
.road-edge{stroke:#8d7a5c;stroke-width:6.4;fill:none;stroke-linejoin:round}
.road{stroke:#f7f3e6;stroke-width:5;fill:none;stroke-linejoin:round}
.bridge-edge{stroke:#14293a;stroke-width:8;fill:none}.bridge{stroke:#f7f3e6;stroke-width:5.4;fill:none}
.wall{fill:none;stroke:#14293a;stroke-width:2.2;stroke-linejoin:round;stroke-linecap:round}
.old-wall{fill:none;stroke:#14293a;stroke-width:.9;stroke-dasharray:6 3;opacity:.55}
.gate{fill:#f7f3e6;stroke:#14293a;stroke-width:1.6}.ruined{opacity:.35}
.civic-name,.gate-name,.water-name{paint-order:stroke;stroke:#fffffb;stroke-width:.28em;stroke-linejoin:round;font-weight:620}
.gate-name{font-weight:480}.quarter-name{font-weight:560;letter-spacing:.12em;font-size:.82em;fill:#8d4433;paint-order:stroke;stroke:#fffffb;stroke-width:.3em;stroke-linejoin:round}
.lane-name{font-weight:520;fill:#5c3f33;paint-order:stroke;stroke:#f7f3e6;stroke-width:.35em}.landmark{fill:#14293a;stroke:#14293a;stroke-width:.8}
.side-name{font-size:19px;font-weight:680}.side-line,.note{font-size:14px}
.kin-name{font-size:12.5px;font-weight:640}.kin-by,.kin-years{font-size:11px;fill:#4d6472}.kin-by{font-family:'Brygada 1918 Variable',Georgia,serif;font-style:italic;font-size:12.5px;fill:#14293a}.water-name{font-family:'Brygada 1918 Variable',Georgia,serif;font-style:italic;fill:#1f5c7d}
.mark text{font-size:11px;font-weight:700}.secret{font-size:13px;font-weight:700}`;

/** A plan laid over the map: a town as it stood in the viewed year, or a place underground. */
export class Plate {
  readonly el: HTMLElement;
  private app: App;
  private svg = document.createElementNS(NS, 'svg');
  private title = h('h2', null);
  private caption = h('p', { class: 'caption' });
  private levels = h('div', { class: 'choice levels' });
  private shown = '';
  private frame: [number, number, number, number] = [0, 0, 1, 1];
  private view: [number, number, number, number] = [0, 0, 1, 1];
  private whole = 1;

  constructor(app: App, onRoom: (room: number) => void, onPerson: (id: number) => void) {
    this.app = app;
    this.svg.setAttribute('role', 'img');
    this.el = h('div', { class: 'plan', hidden: true }, this.svg as unknown as Node,
      h('div', { class: 'plan-head' }, this.title, this.caption, this.levels,
        h('div', { class: 'tools' }, h('button', { onclick: () => app.setPlate(null) }, icon('back'), 'Back to the map'), h('button', { onclick: () => this.save() }, 'Save this plan'))));
    this.hands(onRoom, onPerson);
    new ResizeObserver(() => this.shown && this.home()).observe(this.el);
  }

  draw(): void {
    const { app } = this;
    const { plate, year } = app;
    const c = app.chronicle;
    this.el.hidden = !plate || !c;
    if (!plate || !c) {
      this.shown = '';
      return;
    }
    const key = `${app.active}:${plate.kind}:${plate.kind === 'town' ? plate.province : plate.kind === 'site' ? `${plate.site}.${plate.level}` : plate.kind === 'battle' ? plate.event : plate.focus}`;
    let box: [number, number, number, number];
    let body: string;
    if (plate.kind === 'town') {
      const plan = drawTown(c, plate.province, year);
      const r = plan.reach + 14;
      box = [-r, -r, 2 * r, 2 * r];
      body = plan.svg;
      app.planNotes = plan.notes;
      this.title.textContent = c.place(plate.province, year).text;
      this.caption.textContent = `${cityWords(c.cityAt(plate.province, year))}, year ${year}`;
      this.levels.hidden = true;
    } else if (plate.kind === 'battle') {
      const e = c.w.events[plate.event];
      const plan = drawBattle(c, accountOf(c, e)!);
      box = plan.box;
      body = plan.svg;
      this.title.textContent = `The ${e.kind} of ${c.place(e.province!, e.year).text}`;
      this.caption.textContent = `${c.war(e.war!).text.replace(/^the /, 'The ')}, ${e.year}`;
      this.levels.hidden = true;
    } else if (plate.kind === 'tree') {
      const plan = drawTree(c, plate.root, plate.focus, year);
      box = plan.box;
      body = plan.svg;
      this.title.textContent = `The family of ${c.person(plate.focus).text}`;
      this.caption.textContent = `Red is the one whose page is open. Crowned heads are underlined in their realm’s colour.`;
      this.levels.hidden = true;
    } else {
      const site = c.sites[plate.site];
      const plan = drawDungeon(c, site, year, plate.level);
      box = plan.box;
      body = plan.svg;
      const name = c.site(site.id).text;
      this.title.textContent = name.charAt(0).toUpperCase() + name.slice(1);
      const depth = plate.depth;
      this.caption.textContent = depth > 1 ? `Level ${plate.level + 1} of ${number(depth)}` : 'One square is about two paces';
      this.levels.hidden = depth < 2;
      this.levels.replaceChildren(...Array.from({ length: depth }, (_, i) => h('button', { 'aria-pressed': String(i === plate.level), onclick: () => app.setPlate({ ...plate, level: i }) }, `Level ${i + 1}`)));
    }
    this.svg.setAttribute('aria-label', `Plan of ${this.title.textContent}`);
    this.svg.innerHTML = `<style>${STYLE}</style>${body}`;
    this.frame = box;
    if (this.shown !== key) {
      this.shown = key;
      this.home();
    } else this.apply();
  }

  /** Point out a room. */
  light(room: number): void {
    this.svg.querySelectorAll('[data-room]').forEach((e) => e.classList.toggle('lit', Number(e.getAttribute('data-room')) === room));
  }

  /** Fit the drawing to the panel, leaning right on wide screens to stay clear of the title. */
  home(): void {
    const [x, y, w, k] = this.frame;
    if (this.app.plate?.kind === 'tree') {
      // The oldest forebear stands at the top, so keep the tree beside the title or below it, whichever leaves it larger.
      const [W, H] = [this.el.clientWidth, this.el.clientHeight];
      const head = this.title.parentElement!;
      const [right, below] = [head.offsetLeft + head.offsetWidth + 10, head.offsetTop + head.offsetHeight + 10];
      const beside = Math.min((W - right) / w, H / k);
      const under = Math.min(W / w, (H - below) / k);
      const s = Math.max(beside, under);
      const [left, top] = beside > under ? [right, 0] : [0, below];
      this.view = [x - (left + (W - left - w * s) / 2) / s, y - (top + (H - top - k * s) / 2) / s, W / s, H / s];
      this.whole = W / s;
      this.apply();
      return;
    }
    const shape = Math.max(0.2, this.el.clientWidth / Math.max(1, this.el.clientHeight));
    const wide = Math.max(w, k * shape);
    const tall = wide / shape;
    this.whole = wide;
    this.view = [x - (wide - w) * (this.app.plate?.kind === 'site' ? 0.86 : 0.6), y - (tall - k) * 0.7, wide, tall];
    this.apply();
  }

  zoom(factor: number, at: [number, number] = [0.5, 0.5]): void {
    const [x, y, w, k] = this.view;
    const size = Math.max(this.frame[2] * 0.12, Math.min(this.frame[2] * 4, w / factor));
    const tall = (size / w) * k;
    this.view = [x + (w - size) * at[0], y + (k - tall) * at[1], size, tall];
    this.apply();
  }

  private apply(): void {
    this.svg.setAttribute('viewBox', this.view.join(' '));
    // Lane names are the size of lanes: worth drawing only from close by.
    this.svg.classList.toggle('far', this.view[2] / Math.max(1, this.svg.clientWidth) > 0.34);
    this.svg.classList.toggle('town', this.app.plate?.kind === 'town');
    // Lettering and numbers keep about the same size on screen while the streets grow around them.
    this.svg.style.setProperty('--k', String(Math.max(0.3, Math.min(1, (this.view[2] / this.whole) ** 0.8))));
    this.svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  }

  private save(): void {
    const copy = this.svg.cloneNode(true) as SVGSVGElement;
    copy.setAttribute('xmlns', NS);
    copy.setAttribute('viewBox', this.frame.join(' '));
    copy.setAttribute('width', '1600');
    copy.setAttribute('height', String(Math.round((1600 * this.frame[3]) / this.frame[2])));
    if (this.app.plate?.kind === 'site' || this.app.plate?.kind === 'tree') copy.setAttribute('style', 'background:#fff');
    download(`${this.title.textContent!.normalize('NFD').replace(/[^\w]+/g, '-').toLowerCase()}-${this.app.year}.svg`, new XMLSerializer().serializeToString(copy), 'image/svg+xml');
  }

  private hands(onRoom: (room: number) => void, onPerson: (id: number) => void): void {
    const { svg } = this;
    const pointers = new Map<number, [number, number]>();
    let moved = 0;
    let pinch = 0;
    /** Plan units per screen pixel. */
    const scale = () => this.view[2] / svg.clientWidth;
    const share = (e: { clientX: number; clientY: number }): [number, number] => {
      const r = svg.getBoundingClientRect();
      return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
    };
    svg.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoom(Math.exp(-Math.max(-120, Math.min(120, e.deltaY)) * (e.ctrlKey ? 0.01 : 0.0022)), share(e));
    }, { passive: false });
    svg.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      svg.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, [e.clientX, e.clientY]);
      if (pointers.size === 1) moved = 0;
      pinch = 0;
    });
    svg.addEventListener('pointermove', (e) => {
      const was = pointers.get(e.pointerId);
      if (!was) return;
      pointers.set(e.pointerId, [e.clientX, e.clientY]);
      if (pointers.size === 1) {
        moved += Math.abs(e.clientX - was[0]) + Math.abs(e.clientY - was[1]);
        if (moved < 5) return;
        const s = scale();
        this.view[0] -= (e.clientX - was[0]) * s;
        this.view[1] -= (e.clientY - was[1]) * s;
        this.apply();
      } else if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const gap = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (pinch) this.zoom(gap / pinch, share({ clientX: (a[0] + b[0]) / 2, clientY: (a[1] + b[1]) / 2 }));
        pinch = gap;
        moved = 99;
      }
    });
    const up = (e: PointerEvent) => {
      if (!pointers.delete(e.pointerId) || pointers.size || moved > 5 || e.type === 'pointercancel') return;
      const under = document.elementFromPoint(e.clientX, e.clientY);
      const room = under?.closest('[data-room]')?.getAttribute('data-room');
      const kin = under?.closest('[data-person]')?.getAttribute('data-person');
      if (room) onRoom(Number(room));
      else if (kin) onPerson(Number(kin));
    };
    svg.addEventListener('pointerup', up);
    svg.addEventListener('pointercancel', up);
  }
}

const number = (n: number): string => ['', 'one', 'two', 'three'][n] ?? String(n);
