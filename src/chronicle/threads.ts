import type { Ref } from '../sim/types.ts';
import { tell, type Chronicle, type Rich } from './chronicle.ts';
import { number } from './prose.ts';

export type ThreadKind = 'claimant' | 'treasure' | 'holy' | 'child' | 'heirless' | 'stateless' | 'memory' | 'occupied' | 'plague' | 'ruins' | 'war';

/** Something unfinished in a given year. Keeps its key for as long as it stays unfinished. */
export interface Thread {
  key: string;
  kind: ThreadKind;
  title: string;
  body: Rich;
  ref: Ref;
  /** Where it would lead someone who followed it. */
  province: number;
  person?: number;
  realm?: number;
  work?: number;
  faith?: number;
  culture?: number;
  plague?: number;
  war?: number;
}

/** Unfinished business in a given year, grouped by sort. */
function everyThread(c: Chronicle, year: number): Thread[][] {
  const { w } = c;
  const out: Thread[][] = [];
  const kind = (): Thread[] => {
    const list: Thread[] = [];
    out.push(list);
    return list;
  };
  const alive = (id: number) => w.people[id].born <= year && (w.people[id].died < 0 || w.people[id].died > year);
  const realms = c.realmsAt(year);

  const pretenders = kind();
  for (const war of w.wars) {
    if (war.kind !== 'civil' || war.end < 0 || war.end > year || year - war.end > 40 || war.outcome !== 'attackers') continue;
    const camp = w.realms[war.defenders[0]];
    const person = camp.reigns[0].person;
    const r = war.attackers[0];
    if (!alive(person) || !c.lives(w.realms[r], year)) continue;
    pretenders.push({ key: `claimant.${w.people[person].key}`, kind: 'claimant', province: camp.capital, person, realm: r, title: 'A claimant at large', ref: { kind: 'person', id: person }, body: tell`${c.person(person)} lost ${c.war(war.id)} in ${war.end} and was never caught. There are still people in ${c.land(r)} who would open a gate.` });
  }

  const lost = kind();
  for (const x of w.works) {
    if (x.kind !== 'treasure' || x.made > year) continue;
    const last = x.holders.filter((k) => k.from <= year).pop()!;
    if (last.realm >= 0) continue;
    const e = w.events[last.event];
    lost.push({ key: `treasure.${x.key}`, kind: 'treasure', province: e.province!, work: x.id, title: 'Something missing', ref: { kind: 'work', id: x.id }, body: tell`Nobody has seen ${c.work(x.id)} since ${c.place(e.province!, e.year)} fell in ${last.from}.` });
  }

  const holy = kind();
  for (const f of w.faiths) {
    if (f.kind === 'folk' || f.born > year) continue;
    const o = c.ownerAt(f.holy, year);
    if (o < 0) continue;
    const state = c.faithAt(w.realms[o], year);
    if (state === f.id || c.spread('faith', f.id, year).length < 6) continue;
    holy.push({ key: `holy.${f.key}`, kind: 'holy', province: f.holy, faith: f.id, realm: o, title: 'A holy city in other hands', ref: { kind: 'faith', id: f.id }, body: tell`${c.place(f.holy, year)}, where ${c.faith(f.id)} began, belongs to ${c.land(o)}, whose rulers keep ${c.faith(state)}.` });
  }

  const regents = kind();
  const heirless = kind();
  for (const r of realms) {
    const reign = c.reignAt(r, year);
    if (!reign || (reign.to >= 0 && reign.to <= year)) continue;
    const p = w.people[reign.person];
    const age = year - p.born;
    const government = c.governmentAt(r, year);
    if (government === 'republic' || government === 'theocracy') continue;
    const seat = c.capitalAt(r, year);
    if (age < 15) regents.push({ key: `child.${p.key}`, kind: 'child', province: seat, person: p.id, realm: r.id, title: 'A child on the throne', ref: { kind: 'person', id: p.id }, body: tell`${c.sovereign(p.id, r.id, year)} of ${c.land(r.id)} is ${number(Math.max(1, age))} ${age <= 1 ? 'year' : 'years'} old. Someone else signs the orders.` });
    else if (age > 54 && !p.children.some(alive)) {
      // The answer, if there is one, was sent somewhere out of the way.
      const away = c.provincesOf(r, year).filter((q) => q !== seat).sort((a, b) => w.distance(b, seat) - w.distance(a, seat) || a - b)[0] ?? seat;
      heirless.push({ key: `heirless.${p.key}`, kind: 'heirless', province: away, person: p.id, realm: r.id, title: 'No heir', ref: { kind: 'person', id: p.id }, body: tell`${c.sovereign(p.id, r.id, year)} of ${c.land(r.id)} is ${age} and has no living child.` });
    }
  }

  const stateless = kind();
  const ruling = new Set(realms.map((r) => r.culture));
  for (const k of w.cultures) {
    if (k.born > year || ruling.has(k.id)) continue;
    const homes = c.spread('culture', k.id, year);
    if (homes.length < 4) continue;
    const under = new Map<number, number>();
    for (const p of homes) if (c.ownerAt(p, year) >= 0) under.set(c.ownerAt(p, year), (under.get(c.ownerAt(p, year)) ?? 0) + 1);
    const [most] = [...under].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
    if (!most) continue;
    const town = homes.filter((p) => c.ownerAt(p, year) === most[0]).sort((a, b) => c.cityAt(b, year) - c.cityAt(a, year) || a - b)[0];
    stateless.push({ key: `stateless.${k.key}`, kind: 'stateless', province: town, culture: k.id, realm: most[0], title: 'A people without a realm', ref: { kind: 'culture', id: k.id }, body: tell`${c.culture(k.id)} live in ${number(homes.length)} provinces and rule none of them. Most answer to ${c.land(most[0])}.` });
  }

  const memory = kind();
  for (const r of w.realms) {
    if (r.claimantOf >= 0 || r.ended < 0 || r.ended > year || year - r.ended > 55 || r.ended - r.founded < 60) continue;
    const seat = c.capitalAt(r, r.ended);
    const o = c.ownerAt(seat, year);
    if (o < 0) continue;
    memory.push({ key: `memory.${r.key}`, kind: 'memory', province: seat, realm: r.id, title: 'Within living memory', ref: { kind: 'realm', id: r.id }, body: tell`${c.land(r.id)} fell in ${r.ended}. In ${c.place(seat, year)}, now under ${c.land(o)}, the old banners are folded away, not burned.` });
  }

  const taken = kind();
  for (const r of realms) {
    const cap = c.capitalAt(r, year);
    const by = w.occupierLog.at(cap, year);
    if (by >= 0) taken.push({ key: `occupied.${r.key}`, kind: 'occupied', province: cap, realm: r.id, title: 'An occupied capital', ref: { kind: 'realm', id: r.id }, body: tell`Soldiers of ${c.land(by)} hold ${c.place(cap, year)}, and the court of ${c.land(r.id)} is in hiding.` });
  }

  const sick = kind();
  for (const x of w.plagues) {
    if (x.start > year || (x.end >= 0 && x.end <= year)) continue;
    const struck = [...x.struck].filter(([, y]) => y <= year);
    // Follow it to where it arrived last.
    const front = struck.sort((a, b) => b[1] - a[1] || c.cityAt(b[0], year) - c.cityAt(a[0], year) || a[0] - b[0])[0][0];
    sick.push({ key: `plague.${x.start}.${x.origin}`, kind: 'plague', province: front, plague: x.id, title: 'Sickness on the roads', ref: { kind: 'plague', id: x.id }, body: tell`${c.plague(x.id)} has reached ${number(struck.length)} ${struck.length === 1 ? 'province' : 'provinces'} and is still spreading.` });
  }

  const fighting = kind();
  for (const x of c.warsAt(year).sort((a, b) => b.dead - a.dead || a.id - b.id)) {
    const field = x.battles.filter((b) => b.year <= year).pop();
    if (!field) continue;
    fighting.push({ key: `war.${x.key}`, kind: 'war', province: field.province, war: x.id, title: 'A war nobody is winning', ref: { kind: 'war', id: x.id }, body: tell`${c.war(x.id)} has gone on since ${x.start}. The armies of ${c.land(x.attackers[0])} and ${c.land(x.defenders[0])} are near ${c.place(field.province, year)}.` });
  }

  const ruins = kind();
  for (const x of w.works) {
    if (x.kind !== 'wonder' || x.lost < 0 || x.lost > year || year - x.lost > 120) continue;
    ruins.push({ key: `ruins.${x.key}`, kind: 'ruins', province: x.province, work: x.id, title: 'Famous ruins', ref: { kind: 'work', id: x.id }, body: tell`${c.work(x.id)} has lain in ruins since ${x.lost}. Not everything under it was accounted for.` });
  }
  return out;
}

/** A selection for one year, dealt out so that no single sort of trouble crowds out the rest. */
export function threadsAt(c: Chronicle, year: number): Thread[] {
  const all = everyThread(c, year);
  const dealt: Thread[] = [];
  for (let round = 0; round < 3; round++) for (const list of all) if (list[round]) dealt.push(list[round]);
  return dealt.slice(0, 16);
}

export const threadByKey = (c: Chronicle, year: number, key: string): Thread | undefined => everyThread(c, year).flat().find((t) => t.key === key);
