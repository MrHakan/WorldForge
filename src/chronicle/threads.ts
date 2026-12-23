import type { Ref } from '../sim/types.ts';
import { tell, type Chronicle, type Rich } from './chronicle.ts';
import { number } from './prose.ts';

export interface Thread {
  title: string;
  body: Rich;
  ref: Ref;
}

/** Unfinished business in a given year: places for a story to start. */
export function threadsAt(c: Chronicle, year: number): Thread[] {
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
    pretenders.push({ title: 'A claimant at large', ref: { kind: 'person', id: person }, body: tell`${c.person(person)} lost ${c.war(war.id)} in ${war.end} and was never caught. There are still people in ${c.land(r)} who would open a gate.` });
  }

  const lost = kind();
  for (const x of w.works) {
    if (x.kind !== 'treasure' || x.made > year) continue;
    const last = x.holders.filter((k) => k.from <= year).pop()!;
    if (last.realm >= 0) continue;
    const e = w.events[last.event];
    lost.push({ title: 'Something missing', ref: { kind: 'work', id: x.id }, body: tell`Nobody has seen ${c.work(x.id)} since ${c.place(e.province!, e.year)} fell in ${last.from}.` });
  }

  const holy = kind();
  for (const f of w.faiths) {
    if (f.kind === 'folk' || f.born > year) continue;
    const o = c.ownerAt(f.holy, year);
    if (o < 0) continue;
    const state = c.faithAt(w.realms[o], year);
    if (state === f.id || c.spread('faith', f.id, year).length < 6) continue;
    holy.push({ title: 'A holy city in other hands', ref: { kind: 'faith', id: f.id }, body: tell`${c.place(f.holy, year)}, where ${c.faith(f.id)} began, belongs to ${c.land(o)}, whose rulers keep ${c.faith(state)}.` });
  }

  const regents = kind();
  const heirless = kind();
  for (const r of realms) {
    const reign = c.reignAt(r, year);
    if (!reign) continue;
    const p = w.people[reign.person];
    const age = year - p.born;
    const government = c.governmentAt(r, year);
    if (government === 'republic' || government === 'theocracy') continue;
    if (age < 15) regents.push({ title: 'A child on the throne', ref: { kind: 'person', id: p.id }, body: tell`${c.sovereign(p.id, r.id, year)} of ${c.land(r.id)} is ${number(Math.max(1, age))} years old. Someone else signs the orders.` });
    else if (age > 54 && !p.children.some(alive)) heirless.push({ title: 'No heir', ref: { kind: 'person', id: p.id }, body: tell`${c.sovereign(p.id, r.id, year)} of ${c.land(r.id)} is ${age} and has no living child.` });
  }

  const stateless = kind();
  const ruling = new Set(realms.map((r) => r.culture));
  for (const k of w.cultures) {
    if (k.born > year || ruling.has(k.id)) continue;
    const homes = c.spread('culture', k.id, year);
    if (homes.length < 4) continue;
    const under = new Map<number, number>();
    for (const p of homes) if (c.ownerAt(p, year) >= 0) under.set(c.ownerAt(p, year), (under.get(c.ownerAt(p, year)) ?? 0) + 1);
    const [most] = [...under].sort((a, b) => b[1] - a[1]);
    if (!most) continue;
    stateless.push({ title: 'A people without a realm', ref: { kind: 'culture', id: k.id }, body: tell`${c.culture(k.id)} live in ${number(homes.length)} provinces and rule none of them. Most answer to ${c.land(most[0])}.` });
  }

  const memory = kind();
  for (const r of w.realms) {
    if (r.claimantOf >= 0 || r.ended < 0 || r.ended > year || year - r.ended > 55 || r.ended - r.founded < 60) continue;
    const o = c.ownerAt(r.capital, year);
    if (o < 0) continue;
    memory.push({ title: 'Within living memory', ref: { kind: 'realm', id: r.id }, body: tell`${c.land(r.id)} fell in ${r.ended}. In ${c.place(r.capital, year)}, now under ${c.land(o)}, the old banners are folded away, not burned.` });
  }

  const taken = kind();
  for (const r of realms) {
    const cap = c.capitalAt(r, year);
    const by = w.occupierLog.at(cap, year);
    if (by >= 0) taken.push({ title: 'An occupied capital', ref: { kind: 'realm', id: r.id }, body: tell`Soldiers of ${c.land(by)} hold ${c.place(cap, year)}, and the court of ${c.land(r.id)} is in hiding.` });
  }

  const sick = kind();
  for (const x of w.plagues) {
    if (x.start > year || (x.end >= 0 && x.end <= year)) continue;
    const struck = [...x.struck.values()].filter((y) => y <= year).length;
    sick.push({ title: 'Sickness on the roads', ref: { kind: 'plague', id: x.id }, body: tell`${c.plague(x.id)} has reached ${number(struck)} ${struck === 1 ? 'province' : 'provinces'} and is still spreading.` });
  }

  const ruins = kind();
  for (const x of w.works) {
    if (x.kind !== 'wonder' || x.lost < 0 || x.lost > year || year - x.lost > 120) continue;
    ruins.push({ title: 'Famous ruins', ref: { kind: 'work', id: x.id }, body: tell`${c.work(x.id)} has lain in ruins since ${x.lost}. Not everything under it was accounted for.` });
  }

  // Deal them out in turn, so no single sort of trouble crowds out the rest.
  const dealt: Thread[] = [];
  for (let round = 0; round < 3; round++) for (const list of out) if (list[round]) dealt.push(list[round]);
  return dealt.slice(0, 14);
}
