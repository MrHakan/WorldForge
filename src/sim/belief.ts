import { clamp } from '../util/dmath.ts';
import { mix, Rng } from '../util/rng.ts';
import { newHouse, spawn } from './people.ts';
import { blame } from './realms.ts';
import type { Faith, FaithKind } from './types.ts';
import { NONE, type World } from './world.ts';

const DOCTRINES: Record<Exclude<FaithKind, 'folk'>, { names: string[]; tenets: string[] }> = {
  sun: { names: ['the Radiance of', 'the Morning Faith of', 'the Light of'], tenets: ['The sun sees every oath, and nothing sworn in daylight may be broken.', 'Fire is a gift on loan, and must be handed on.', 'All debts are forgiven at the longest day.'] },
  'one god': { names: ['the Word of', 'the Oneness of', 'the Witness of'], tenets: ['There is one god, who has no image and needs no temple.', 'A ruler is a servant who has forgotten it.', 'Every soul is weighed alone.'] },
  'two powers': { names: ['the Balance of', 'the Twofold Way of', 'the Scales of'], tenets: ['Light and dark made the world together, and neither may win.', 'Every kindness casts a shadow, and must be answered for.', 'The world is a quarrel, and the wise do not take sides.'] },
  ancestors: { names: ['the Lineage of', 'the Long Table of', 'the House of'], tenets: ['The dead sit at every table and must be served first.', 'No one is gone while their name is spoken.', 'A grave neglected is a door left open.'] },
  path: { names: ['the Way of', 'the Stillness of', 'the Nine Steps of'], tenets: ['Wanting is a wound, and patience closes it.', 'Walk softly, own little, and die owing nothing.', 'The river does not argue with the stone.'] },
  mysteries: { names: ['the Mysteries of', 'the Veil of', 'the Hidden Door of'], tenets: ['The truth is told only underground, and only once.', 'What is written down is already false.', 'Death is a gate with a password.'] },
  covenant: { names: ['the Covenant of', 'the Promise of', 'the Oath of'], tenets: ['The faithful are one people, whatever tongue they speak.', 'Bread refused to a stranger is bread stolen from god.', 'The law was given once, and is not for kings to mend.'] },
};
const KINDS = Object.keys(DOCTRINES) as Exclude<FaithKind, 'folk'>[];

export function foundFaith(w: World, p: number, causes: number[] = [], parent?: Faith): Faith {
  const rng = w.rng(90, p);
  const culture = w.cultures[w.culture[p]];
  const key = mix(w.key, w.year, p, 90);
  const prophet = spawn(w, { key: mix(key, 1), place: p, age: rng.int(24, 52), role: 'prophet', realm: w.owner[p] });
  if (rng.chance(0.4)) newHouse(w, prophet, p);
  prophet.charm = clamp(prophet.charm + 3, 0, 10);
  const kind = parent && parent.kind !== 'folk' && rng.chance(0.75) ? (parent.kind as Exclude<FaithKind, 'folk'>) : rng.pick(KINDS);
  const doctrine = DOCTRINES[kind];
  const deity = parent && parent.kind === kind ? parent.deity : kind === 'path' || kind === 'covenant' ? prophet.name : culture.language.god(key);
  const reformed = ['Reformed', 'Old', 'True', 'Penitent', 'Barefoot', 'Lesser', 'Eastern', 'Free'];
  const taken = new Set(w.faiths.map((f) => f.name));
  const free = parent ? reformed.map((r) => `the ${r} ${bare(parent.name)}`).filter((x) => !taken.has(x)) : [];
  const name = parent && parent.kind === kind && free.length ? rng.pick(free) : `${rng.pick(doctrine.names)} ${parent ? prophet.name : deity}`;
  const stem = parent && parent.kind === kind ? prophet.name : deity;
  const faith = w.addFaith({
    key, name, followers: `${stem.replace(/[aeiou]+$/, '')}ites`, kind, deity, tenet: rng.pick(doctrine.tenets), founder: prophet.id, holy: p, parent: parent?.id ?? NONE,
    zeal: rng.range(0.35, 1),
  });
  prophet.faith = faith.id;
  const e = w.record(parent && parent.kind !== 'folk' ? 'schism' : 'faith founded', 4, { faith: faith.id, person: prophet.id, province: p, realm: w.owner[p], causes });
  w.setFaith(p, faith.id);
  // The first converts are the prophet's own neighbours.
  for (const l of w.land[p].links) if (!l.sea && w.culture[l.to] === w.culture[p] && w.rng(91, l.to).chance(0.55)) w.setFaith(l.to, faith.id);
  void e;
  return faith;
}

const bare = (name: string): string => name.replace(/^the /, '').replace(/^(Reformed|Old|True|Penitent|Barefoot|Lesser|Eastern|Free) /, '');

export function runFaiths(w: World): void {
  const organised = w.faiths.filter((f) => f.kind !== 'folk');
  const rng = w.rng(92);
  const share = new Map<number, number>();
  for (let p = 0; p < w.n; p++) share.set(w.faith[p], (share.get(w.faith[p]) ?? 0) + 1);

  // Prophets appear in crowded, troubled places.
  const alive = organised.filter((f) => share.get(f.id)).length;
  if (w.year > 50 && rng.chance(0.017 / (1 + alive * 0.7))) {
    const q = rng.weighted(w.land, (l) => {
      const o = w.owner[l.id];
      const settled = organised.some((f) => f.id === w.faith[l.id]) ? 0.12 : 1;
      return (Math.sqrt(w.city[l.id]) + w.trade[l.id]) * (0.4 + w.unrest[l.id]) * (o >= 0 ? 1 : 0.25) * settled * (w.cultures[w.culture[l.id]].traits.includes('devout') ? 1.7 : 1);
    });
    if (q) {
      const o = w.owner[q.id];
      const r = o >= 0 ? w.realms[o] : undefined;
      foundFaith(w, q.id, r ? blame(w, r).slice(0, 1) : []);
    }
  }

  for (const f of organised) {
    const held = share.get(f.id) ?? 0;
    if (held < w.n * 0.09 || w.year - f.born < 90) continue;
    if (!rng.chance(0.0045 * (held / (w.n * 0.15)))) continue;
    // Far from the holy city, among another people, the faith changes shape.
    const spot = rng.weighted(w.land, (l) => {
      if (w.faith[l.id] !== f.id) return 0;
      const strange = w.culture[l.id] === w.culture[f.holy] ? 0.25 : 1;
      return strange * w.distance(l.id, f.holy) * Math.sqrt(w.city[l.id] + 50);
    });
    if (!spot) continue;
    const root = w.events.find((e) => (e.kind === 'faith founded' || e.kind === 'schism') && e.faith === f.id);
    const o = w.owner[spot.id];
    const child = foundFaith(w, spot.id, [root?.id ?? NONE, o >= 0 ? (w.realms[o].last.conversion ?? NONE) : NONE], f);
    for (let p = 0; p < w.n; p++) {
      if (w.faith[p] !== f.id) continue;
      const odds = (w.culture[p] === w.culture[spot.id] ? 0.8 : 0.1) * clamp(1.3 - w.distance(p, spot.id) / 130);
      if (w.rng(93, p).chance(odds)) w.setFaith(p, child.id);
    }
  }

  // Word travels along borders and trade routes, and faster with a ruler behind it.
  if (w.year % 2 === 0) {
    for (let p = 0; p < w.n; p++) {
      const links = w.land[p].links;
      const l = links[w.rng(94, p).int(0, links.length - 1)];
      const f = w.faiths[w.faith[l.to]];
      if (f.id === w.faith[p] || f.kind === 'folk') continue;
      const mine = w.faiths[w.faith[p]];
      const state = w.owner[p] >= 0 ? w.realms[w.owner[p]].faith : NONE;
      const ground = mine.kind === 'folk' ? 0.3 : 0.022;
      const throne = state === f.id ? 2.6 : state === mine.id && mine.kind !== 'folk' ? 0.3 : 1;
      const road = l.sea ? clamp(Math.min(w.trade[p], w.trade[l.to]) / 14) : 0.6 + clamp(w.trade[p] / 14);
      const tongue = w.culture[p] === w.culture[l.to] ? 1.35 : 1;
      if (w.rng(95, p).chance(ground * throne * road * tongue * (0.4 + f.zeal) * (1 - 0.4 * l.barrier))) w.setFaith(p, f.id);
    }
  }

  for (const id of w.activeRealms) {
    const r = w.realms[id];
    if (r.claimantOf >= 0 || r.ruler < 0) continue;
    const state = w.faiths[r.faith];
    const count = new Map<number, number>();
    let people = 0;
    for (const p of r.provinces) {
      count.set(w.faith[p], (count.get(w.faith[p]) ?? 0) + w.pop[p]);
      people += w.pop[p];
    }
    let best = r.faith;
    for (const [f, n] of count) if (w.faiths[f].kind !== 'folk' && n > (count.get(best) ?? 0) * (best === r.faith && state.kind !== 'folk' ? 1.25 : 0.5)) best = f;
    if (best === r.faith || (count.get(best) ?? 0) < 0.22 * people) continue;
    const pressure = state.kind === 'folk' ? 0.09 : 0.03;
    if (!w.rng(96, r.key).chance(pressure * ((count.get(best) ?? 0) / people))) continue;
    r.faith = best;
    r.faiths.push({ from: w.year, is: best });
    w.people[r.ruler].faith = best;
    const e = w.record('conversion', r.provinces.size > 9 ? 3 : 2, { realm: id, faith: best, person: r.ruler, province: r.capital, causes: [w.events.find((x) => (x.kind === 'faith founded' || x.kind === 'schism') && x.faith === best)?.id ?? NONE] });
    r.last.conversion = e.id;
    if (state.kind !== 'folk') r.stability -= 9;
  }
}

/** Peoples blend into their rulers, and long separation makes new ones. */
export function runCultures(w: World): void {
  if (w.year % 3 === 0) {
    for (let p = 0; p < w.n; p++) {
      const o = w.owner[p];
      if (o < 0) continue;
      const r = w.realms[o];
      if (w.culture[p] === r.culture || r.claimantOf >= 0) continue;
      const held = w.year - w.takenIn[p];
      if (held < 35) continue;
      let kin = 0;
      for (const l of w.land[p].links) if (!l.sea && w.culture[l.to] === r.culture) kin++;
      if (!kin) continue;
      const related = w.cultures[w.culture[p]].language.family === w.cultures[r.culture].language.family ? 1.8 : 1;
      const proud = w.cultures[w.culture[p]].traits.includes('proud') ? 0.45 : 1;
      if (!w.rng(97, p).chance(0.0048 * kin * related * proud * (0.5 + r.stability / 100) * (w.faith[p] === r.faith ? 1.4 : 0.7))) continue;
      const far = w.cultures[w.culture[p]].language.family !== w.cultures[r.culture].language.family;
      w.setCulture(p, r.culture);
      if (new Rng(w.key, 98, p, w.year).chance(far ? 0.5 : 0.18)) {
        const e = w.record('place renamed', 1, { province: p, realm: o, culture: r.culture, note: w.cityName(p), causes: [w.takenBy[p]] });
        w.namePlace(p, w.year);
        e.amount = w.placeNames[p].length - 1;
      }
    }
  }

  if (w.year % 10 !== 5 || w.year < 120 || w.cultures.length > 34) return;
  for (const id of w.activeRealms) {
    const r = w.realms[id];
    if (r.claimantOf >= 0 || w.year - r.founded < 80 || r.provinces.size < 4) continue;
    const old = w.cultures[r.culture];
    if (w.year - old.born < 160) continue;
    let total = 0;
    for (let p = 0; p < w.n; p++) if (w.culture[p] === old.id) total++;
    const mine = [...r.provinces].filter((p) => w.culture[p] === old.id);
    // Only a branch cut off from the main body of its people drifts.
    if (mine.length < 4 || mine.length > total * 0.6 || w.owner[old.hearth] === id) continue;
    if (!w.rng(99, r.key).chance(0.07)) continue;
    const child = w.addCulture(r.capital, old.id, 0);
    child.folk = old.folk;
    for (const p of mine) w.setCulture(p, child.id);
    r.culture = child.id;
    w.record('people born', 3, { culture: child.id, realm: id, province: r.capital, causes: [r.last.founding ?? NONE, r.last.crisis ?? NONE] });
  }
}
