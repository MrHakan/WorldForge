import { SAMPLE } from '../sim/world.ts';
import type { Chronicle } from './chronicle.ts';

export interface Age {
  from: number;
  to: number;
  name: string;
}

/** Divide history into ages by looking at who, if anyone, dominated it. */
export function agesOf(c: Chronicle): Age[] {
  const { w } = c;
  const samples = w.popSamples.length;
  if (samples < 4) return [];
  const label: string[] = [];
  for (let s = 0; s < samples; s++) {
    let total = 0;
    for (const v of w.popSamples[s]) total += v;
    let owned = 0;
    const top: { id: number; pop: number }[] = [];
    for (const r of w.realms) {
      const v = r.popSamples[s - r.since];
      if (v === undefined || r.claimantOf >= 0) continue;
      owned += v;
      top.push({ id: r.id, pop: v });
    }
    top.sort((a, b) => b.pop - a.pop);
    const [a, b] = top;
    if (owned < 0.4 * total) label.push('first');
    else if (a && a.pop > 0.2 * owned) label.push(`one:${a.id}`);
    else if (a && b && a.pop + b.pop > 0.25 * owned) label.push(`two:${Math.min(a.id, b.id)}:${Math.max(a.id, b.id)}`);
    else label.push('many');
  }

  type Run = { from: number; to: number; what: string };
  let runs: Run[] = [];
  label.forEach((what, s) => {
    const last = runs[runs.length - 1];
    if (last && last.what === what) last.to = s;
    else runs.push({ from: s, to: s, what });
  });
  // Fold brief spells into a neighbour until every age is long enough to deserve a name.
  const least = Math.max(5, Math.round(samples / 22));
  while (runs.length > 1) {
    let k = 0;
    for (let i = 1; i < runs.length; i++) if (runs[i].to - runs[i].from < runs[k].to - runs[k].from) k = i;
    if (runs[k].to - runs[k].from + 1 >= least) break;
    const left = runs[k - 1];
    const right = runs[k + 1];
    const into = !left ? right : !right ? left : left.to - left.from >= right.to - right.from ? left : right;
    into.from = Math.min(into.from, runs[k].from);
    into.to = Math.max(into.to, runs[k].to);
    runs.splice(k, 1);
    runs = runs.reduce<Run[]>((out, r) => {
      const last = out[out.length - 1];
      if (last && last.what === r.what) last.to = r.to;
      else out.push(r);
      return out;
    }, []);
  }

  const used = new Set<string>();
  const MANY = ['Age of Many Crowns', 'Quarrelling Kingdoms', 'Age of Small Thrones', 'Unsettled Years', 'Time of Banners'];
  return runs.map((r) => {
    const from = r.from * SAMPLE;
    const to = Math.min(w.year, (r.to + 1) * SAMPLE);
    const [kind, a, b] = r.what.split(':');
    let options: string[];
    if (kind === 'first') options = ['First Fires', 'Age of Hearths'];
    else if (kind === 'one') {
      const name = c.realmName(w.realms[Number(a)]);
      options = [`Age of ${name}`, `Second Age of ${name}`, `Late Age of ${name}`, `Long Evening of ${name}`];
    } else if (kind === 'two') {
      const [x, y] = [c.realmName(w.realms[Number(a)]), c.realmName(w.realms[Number(b)])];
      options = [`${x} and ${y}`, `Second Age of ${x} and ${y}`];
    } else {
      const fall = w.events.find((e) => (e.kind === 'collapse' || e.kind === 'realm falls') && e.weight >= 4 && Math.abs(e.year - from) < 25);
      options = fall ? [`After ${c.realmName(w.realms[fall.realm!])}`, ...MANY] : MANY;
    }
    const name = options.find((o) => !used.has(o)) ?? `${options[options.length - 1]} (${from})`;
    used.add(name);
    return { from, to, name };
  });
}
