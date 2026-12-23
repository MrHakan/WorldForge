import { h } from './dom.ts';

interface ChartOptions {
  label: string;
  /** Year of the first value, and years between values. */
  start: number;
  step: number;
  color: string;
  year: number;
  format: (v: number) => string;
  onPick: (year: number) => void;
}

const NS = 'http://www.w3.org/2000/svg';
const make = (tag: string, attrs: Record<string, string | number>): SVGElement => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
};

/** One measure over time: a filled line, its peak, the viewed year, and a reading under the pointer. */
export function areaChart(values: number[], o: ChartOptions): HTMLElement {
  if (values.length < 2) return h('p', { class: 'quiet' }, 'Too young to chart.');
  const W = 360;
  const H = 92;
  const top = 8;
  const base = H - 2;
  const max = Math.max(...values, 1);
  const x = (i: number) => (i / (values.length - 1)) * W;
  const y = (v: number) => base - (v / max) * (base - top);
  const line = values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  const root = make('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', 'aria-hidden': 'true' });
  root.append(
    make('path', { d: `${line}L${W},${base}L0,${base}Z`, fill: o.color, opacity: 0.45 }),
    make('path', { d: line, fill: 'none', stroke: '#14293a', 'stroke-width': 1.6, 'vector-effect': 'non-scaling-stroke', 'stroke-linejoin': 'round' }),
    make('line', { x1: 0, x2: W, y1: base, y2: base, stroke: '#9fb4be', 'vector-effect': 'non-scaling-stroke' }),
  );
  const end = o.start + (values.length - 1) * o.step;
  const at = (o.year - o.start) / o.step;
  if (at >= 0 && at <= values.length - 1) root.append(make('line', { x1: x(at), x2: x(at), y1: 0, y2: base, stroke: '#cf2f27', 'stroke-width': 1.5, 'vector-effect': 'non-scaling-stroke' }));
  const peak = values.indexOf(Math.max(...values));
  const reading = h('span', { class: 'chart-reading' }, `Peak ${o.format(values[peak])}, year ${o.start + peak * o.step}`);
  const cursor = make('line', { x1: 0, x2: 0, y1: 0, y2: base, stroke: '#14293a', 'stroke-width': 1, 'vector-effect': 'non-scaling-stroke', visibility: 'hidden' });
  root.append(cursor);
  const idle = reading.textContent!;
  const indexAt = (e: MouseEvent): number => {
    const r = root.getBoundingClientRect();
    return Math.max(0, Math.min(values.length - 1, Math.round(((e.clientX - r.left) / r.width) * (values.length - 1))));
  };
  const plot = h('div', { class: 'chart-plot' }, root as unknown as Node);
  plot.addEventListener('pointermove', (e) => {
    const i = indexAt(e);
    cursor.setAttribute('x1', String(x(i)));
    cursor.setAttribute('x2', String(x(i)));
    cursor.setAttribute('visibility', 'visible');
    reading.textContent = `${o.format(values[i])}, year ${o.start + i * o.step}`;
  });
  plot.addEventListener('pointerleave', () => {
    cursor.setAttribute('visibility', 'hidden');
    reading.textContent = idle;
  });
  plot.addEventListener('click', (e) => o.onPick(o.start + indexAt(e) * o.step));
  return h('figure', { class: 'chart', role: 'group', 'aria-label': `${o.label} from year ${o.start} to ${end}. ${idle}.` }, h('figcaption', null, h('b', null, o.label), reading), plot, h('div', { class: 'chart-ends' }, h('span', null, o.start), h('span', null, end)));
}
