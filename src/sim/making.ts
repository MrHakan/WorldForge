import { clamp } from '../util/dmath.ts';
import { mix } from '../util/rng.ts';
import { CRAFTS, has, level, VAULTS, WRITING } from './crafts.ts';
import { spawn } from './people.ts';
import type { HistoryEvent, Realm, Work } from './types.ts';
import { NONE, type World } from './world.ts';

/** Invention in rich, connected cities; imitation everywhere else. */
export function runCrafts(w: World): void {
  for (const id of w.activeRealms) {
    const r = w.realms[id];
    if (r.claimantOf >= 0) continue;
    const contacts = w.neighbours(r, w.seaReach(r) * 1.6);
    const culture = w.cultures[r.culture];
    let urban = 0;
    for (const p of r.provinces) urban += w.city[p];
    const learned = 1 + 0.25 * level(r.crafts, 'mind') + (culture.traits.includes('scholarly') ? 0.35 : 0);
    for (let c = 0; c < CRAFTS.length; c++) {
      const craft = CRAFTS[c];
      if (has(r.crafts, c) || w.year < craft.from || !craft.needs.every((k) => has(r.crafts, k))) continue;
      let teachers = 0;
      for (const [o, touch] of contacts) if (has(w.realms[o].crafts, c)) teachers += Math.min(3, touch);
      const rng = w.rng(70, r.key, c);
      if (teachers > 0) {
        if (rng.chance(clamp(0.012 + 0.012 * teachers) * learned)) r.crafts |= 1 << c;
        continue;
      }
      const taste = craft.likes && culture.traits.includes(craft.likes) ? 1.7 : 1;
      const known = w.invented[c] !== undefined;
      const late = 1 + clamp((w.year - craft.from) / 120, 0, 3);
      const chance = clamp((urban / 1.1e6) * 0.014 * learned * taste * late * (known ? 1.5 : 1), 0, 0.05);
      if (!rng.chance(chance)) continue;
      r.crafts |= 1 << c;
      if (known) continue;
      const place = rng.weighted([...r.provinces], (p) => w.city[p]) ?? r.capital;
      const maker = spawn(w, { key: mix(r.key, w.year, c), place, age: rng.int(24, 60), role: 'inventor', realm: id });
      const e = w.record('invention', c > 12 ? 4 : 3, { province: place, realm: id, person: maker.id, craft: c });
      w.invented[c] = e.id;
      r.prestige += 6;
    }
  }
}

const WONDERS: { form: string; needs: 'coast' | 'river' | 'any'; vault?: boolean }[] = [
  { form: 'Great Temple', needs: 'any' }, { form: 'Lighthouse', needs: 'coast' }, { form: 'Hanging Gardens', needs: 'river' }, { form: 'Colossus', needs: 'coast' },
  { form: 'Great Library', needs: 'any' }, { form: 'Long Walls', needs: 'any' }, { form: 'Sun Gate', needs: 'any' }, { form: 'Tomb of Kings', needs: 'any' },
  { form: 'Great Bridge', needs: 'river' }, { form: 'Star Tower', needs: 'any' }, { form: 'High Cathedral', needs: 'any', vault: true }, { form: 'University', needs: 'any', vault: true },
  { form: 'Marble Forum', needs: 'any' }, { form: 'Water Palace', needs: 'river' }, { form: 'Winter Palace', needs: 'any', vault: true }, { form: 'Observatory', needs: 'any', vault: true },
];

const TREASURES = ['Crown', 'Sword', 'Banner', 'Throne', 'Ring', 'Horn', 'Mirror', 'Sceptre', 'Lamp', 'Bell'];

/** Monuments, books and treasures. */
export function runWorks(w: World): void {
  for (const id of w.activeRealms) {
    const r = w.realms[id];
    if (r.claimantOf >= 0 || r.ruler < 0) continue;
    const rng = w.rng(80, r.key);
    const ruler = w.people[r.ruler];
    const reign = r.reigns[r.reigns.length - 1];
    const site = r.capital;

    if (w.year > 40 && r.stability > 58 && r.provinces.size >= 7 && w.warsOf(id).length === 0 && rng.chance(0.0035 * (1 + r.provinces.size / 18) * (0.5 + ruler.rule / 10))) {
      const place = rng.chance(0.7) ? site : rng.weighted([...r.provinces], (p) => w.city[p])!;
      const q = w.land[place];
      const built = new Set(w.works.filter((x) => x.kind === 'wonder' && x.lost < 0).map((x) => `${x.form}@${x.province}`));
      const options = WONDERS.filter((o) => (o.needs === 'any' || (o.needs === 'coast' ? q.coastal : q.river >= 0)) && (!o.vault || has(r.crafts, VAULTS)) && !built.has(`${o.form}@${place}`));
      if (options.length) {
        const { form } = rng.pick(options);
        const work = addWork(w, { kind: 'wonder', form, name: `the ${form} of ${w.cityName(place)}`, maker: r.ruler, realm: id, province: place, key: mix(r.key, w.year) });
        const e = w.record('wonder built', 3, { work: work.id, province: place, realm: id, person: r.ruler });
        work.holders[0].event = e.id;
        r.prestige += 10;
        r.stability += 5;
        reign.built++;
      }
    }

    if (has(r.crafts, WRITING) && rng.chance(0.004 + 0.0022 * level(r.crafts, 'mind'))) {
      const author = spawn(w, { key: mix(r.key, w.year, 9), place: site, age: rng.int(26, 66), role: 'scholar', realm: id });
      const theme = rng.weighted(recent(w, id), (e) => e.weight * e.weight * (e.realm === id ? 1.5 : 1));
      if (theme) {
        const forms = w.year - theme.year > 60 ? ['epic', 'history', 'tragedy', 'ballad'] : ['chronicle', 'lament', 'history', 'satire', 'ballad'];
        const form = theme.kind === 'faith founded' || theme.kind === 'schism' ? 'commentary' : theme.kind === 'invention' ? 'treatise' : rng.pick(forms);
        const coin = w.cultures[author.culture].language.coin(mix(author.key, 3));
        const work = addWork(w, { kind: 'book', form, name: rng.chance(0.5) ? `The ${coin}` : `The Book of ${coin}`, maker: author.id, realm: id, province: site, key: mix(author.key, 4) });
        work.about = theme.id;
        w.record('book written', 2, { work: work.id, province: site, realm: id, person: author.id, causes: [theme.id] });
      }
    }

    if (r.prestige > 45 && !w.works.some((x) => x.kind === 'treasure' && x.holders[0].realm === id) && rng.chance(0.03)) {
      const form = rng.pick(TREASURES);
      const work = addWork(w, { kind: 'treasure', form, name: `the ${form} of ${ruler.name}`, maker: r.ruler, realm: id, province: site, key: mix(r.key, w.year, 5) });
      const e = w.record('treasure made', 2, { work: work.id, province: site, realm: id, person: r.ruler });
      work.holders[0].event = e.id;
    }
  }

  // Lost treasures sometimes come to light.
  for (const x of w.works) {
    if (x.kind !== 'treasure' || x.lost < 0 || w.year - x.lost < 40) continue;
    if (!w.rng(81, x.key).chance(0.006)) continue;
    const o = w.owner[x.province];
    if (o < 0) continue;
    x.lost = NONE;
    x.realm = o;
    const e = w.record('treasure found', 2, { work: x.id, province: x.province, realm: o, causes: [x.holders[x.holders.length - 1].event] });
    x.holders.push({ from: w.year, realm: o, event: e.id });
    x.province = w.realms[o].capital;
    w.realms[o].prestige += 5;
  }
}

function addWork(w: World, x: Omit<Work, 'id' | 'made' | 'lost' | 'about' | 'holders'>): Work {
  const work: Work = { ...x, id: w.works.length, made: w.year, lost: NONE, about: NONE, holders: [{ from: w.year, realm: x.realm, event: NONE }] };
  w.works.push(work);
  return work;
}

function recent(w: World, realm: number): HistoryEvent[] {
  const out: HistoryEvent[] = [];
  for (let i = w.events.length - 1; i >= 0 && out.length < 40; i--) {
    const e = w.events[i];
    if (w.year - e.year > 160) break;
    if (e.weight >= 3 && (e.realm === realm || e.foe === realm || e.weight >= 4)) out.push(e);
  }
  return out;
}

export function loseWorksAt(w: World, p: number, chance: number, cause: number): void {
  for (const x of w.works) {
    if (x.kind !== 'wonder' || x.lost >= 0 || x.province !== p || !w.rng(82, x.key).chance(chance)) continue;
    x.lost = w.year;
    w.record('wonder lost', 3, { work: x.id, province: p, realm: w.owner[p], causes: [cause] });
  }
}

/** When a capital falls, its treasures change hands or vanish in the smoke. */
export function plunder(w: World, from: Realm, by: Realm | undefined, cause: number): void {
  for (const x of w.works) {
    if (x.kind !== 'treasure' || x.lost >= 0 || x.realm !== from.id) continue;
    if (by && w.rng(83, x.key).chance(0.72)) {
      const e = w.record('treasure taken', 2, { work: x.id, province: from.capital, realm: by.id, foe: from.id, causes: [cause] });
      x.realm = by.id;
      x.province = by.capital;
      x.holders.push({ from: w.year, realm: by.id, event: e.id });
      by.prestige += 6;
    } else {
      x.lost = w.year;
      const e = w.record('treasure lost', 2, { work: x.id, province: from.capital, realm: from.id, causes: [cause] });
      x.province = from.capital;
      x.realm = NONE;
      x.holders.push({ from: w.year, realm: NONE, event: e.id });
    }
  }
}
