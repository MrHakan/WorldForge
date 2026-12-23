import type { HistoryEvent, Work } from '../sim/types.ts';
import { mix, Rng } from '../util/rng.ts';
import { tell, type Chronicle, type Rich } from './chronicle.ts';
import { layoutOf, type Layout } from './layout.ts';
import { count, number, sentence, sentences } from './prose.ts';

export type SiteKind = 'undercity' | 'crypt' | 'barrow' | 'ruin' | 'shrine' | 'buried';

/** Somewhere below ground that history put there. */
export interface Site {
  id: number;
  key: number;
  kind: SiteKind;
  province: number;
  /** Year it came to be. */
  year: number;
  /** Events that made it, oldest first. */
  events: number[];
  /** The fallen realm of a crypt, the wonder of a ruin, or the rites of a shrine. */
  of: number;
}

/**
 * Every such place in a world, oldest first. New history only ever adds to the end, so a
 * site's number is safe to link to.
 */
export function sitesOf(c: Chronicle): Site[] {
  const { w } = c;
  const found: Omit<Site, 'id'>[] = [];
  const at = new Map<string, Omit<Site, 'id'>>();
  const add = (kind: SiteKind, province: number, year: number, event: number, of: number) => {
    const spot = `${kind}:${province}${kind === 'crypt' || kind === 'ruin' ? `:${of}` : ''}`;
    const known = at.get(spot);
    if (known) {
      // A city sacked again is buried deeper, not twice.
      if (event >= 0 && year - w.events[known.events[known.events.length - 1]].year > 25) known.events.push(event);
      return;
    }
    const site = { key: mix(w.key, province, year, kind.length, kind.charCodeAt(0)), kind, province, year, events: event >= 0 ? [event] : [], of };
    at.set(spot, site);
    found.push(site);
  };
  for (const e of w.events) {
    const p = e.province ?? -1;
    if (p < 0) continue;
    if (e.kind === 'sack' && e.weight >= 3) add('undercity', p, e.year, e.id, -1);
    else if (e.kind === 'battle' && e.amount! >= 7000) add('barrow', p, e.year, e.id, -1);
    else if (e.kind === 'wonder lost') add('ruin', p, e.year, e.id, e.work!);
    else if (e.kind === 'eruption') add('buried', p, e.year, e.id, -1);
    else if (e.kind === 'annexation' || e.kind === 'realm falls') {
      const r = w.realms[e.kind === 'annexation' ? e.foe! : e.realm!];
      if (r.claimantOf < 0 && r.reigns.length >= 5) add('crypt', c.capitalAt(r, e.year), e.year, e.id, r.id);
    }
  }
  for (const f of w.faiths) {
    if (f.kind !== 'folk') continue;
    const turned = w.faithLog.spans(f.holy).find(([y, v]) => y > 0 && w.faiths[v].kind !== 'folk');
    if (turned) add('shrine', f.holy, turned[0], -1, f.id);
  }
  return found.sort((a, b) => a.year - b.year || a.key - b.key).map((s, id) => ({ ...s, id }));
}

const upper = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

export function siteName(c: Chronicle, s: Site): string {
  const place = c.place(s.province, s.year).text;
  switch (s.kind) {
    case 'undercity': return `the Undercity of ${place}`;
    case 'crypt': return `the Tombs of ${c.realmName(c.w.realms[s.of])}`;
    case 'barrow': return `the Barrows at ${place}`;
    case 'ruin': return `the ruins of ${c.work(s.of).text}`;
    case 'shrine': return `the Sealed Shrine at ${place}`;
    case 'buried': return `Old ${place}, under the ash`;
  }
}

/** Levels grow with each disaster that buried another layer. */
export const depthOf = (c: Chronicle, s: Site, year: number): number => (s.kind === 'undercity' ? Math.max(1, Math.min(3, s.events.filter((e) => c.w.events[e].year <= year).length)) : 1);

/** Treasures lost here and still missing in a year. */
export function hoard(c: Chronicle, s: Site, year: number): Work[] {
  return c.w.works.filter((x) => {
    if (x.kind !== 'treasure') return false;
    const last = x.holders.filter((k) => k.from <= year).pop();
    return last !== undefined && last.realm < 0 && c.w.events[last.event].province === s.province;
  }).filter((x) => {
    // One hiding place each: the oldest site that was there when it was lost.
    const lost = x.holders.filter((k) => k.from <= year).pop()!.from;
    const here = c.sites.filter((o) => o.province === s.province && o.year <= lost);
    return (here[0] ?? c.sites.find((o) => o.province === s.province))?.id === s.id;
  });
}

export interface Origin {
  text: Rich;
  /** Who is down there now. */
  now: string;
  /** Whether they can be talked to. */
  human: boolean;
}

/** What a site is, and who has moved in. */
export function originOf(c: Chronicle, s: Site, year: number): Origin {
  const { w } = c;
  const rng = new Rng(s.key, 1);
  const events = s.events.filter((e) => w.events[e].year <= year).map((e) => w.events[e]);
  const first = events[0];
  const place = c.place(s.province, year);
  let text: Rich;
  switch (s.kind) {
    case 'undercity': {
      const again = events.slice(1).map((e) => e.year);
      text = tell`When ${c.land(first.realm!)} sacked ${place} in ${first.year}, the streets nearest the walls were never cleared. The city was built again on top of them.${again.length ? ` It happened again in ${again.join(' and ')}, and each time the city climbed a little higher.` : ''}`;
      break;
    }
    case 'crypt': {
      const r = w.realms[s.of];
      text = tell`The rulers of ${c.land(r.id)} were buried here for ${r.ended - r.founded} years. When the realm fell in ${s.year}, nobody was left whose duty it was to keep the lamps lit.`;
      break;
    }
    case 'barrow': {
      const dead = events.reduce((n, e) => n + e.amount!, 0);
      text = tell`${upper(count(dead))} died here ${events.length > 1 ? `in ${number(events.length)} battles, the first in ${first.year}` : `in ${first.year}`}, when ${c.land(first.realm!)} met ${c.land(first.foe!)}. They were laid under turf, in stone-lined pits, with what they carried.`;
      break;
    }
    case 'ruin': {
      const x = w.works[s.of];
      text = tell`${sentence([c.work(x.id)])} stood for ${x.lost - x.made} years, until ${x.lost}. What was above ground was carted off for walls and pigsties. What was below is still there.`;
      break;
    }
    case 'shrine':
      text = tell`This was the oldest holy place of ${c.faith(s.of)}. When ${place} took up another faith in ${s.year}, the doors were bricked shut from the outside. Some say not everyone had come out.`;
      break;
    case 'buried':
      text = tell`The mountain buried the old town in a night, in ${s.year}. The ash set hard. Rooms are still rooms down there, with tables laid.`;
      break;
  }

  const q = w.land[s.province];
  const options: string[] = [];
  const war = w.wars.some((x) => x.start <= year && (x.end < 0 || x.end >= year - 6) && x.battles.some((b) => b.year <= year && Math.abs(w.land[b.province].x - q.x) + Math.abs(w.land[b.province].y - q.y) < 45));
  if (war) options.push('Deserters from the fighting nearby, nine or ten of them, hungry and quick to frighten.', 'Deserters from the fighting nearby, nine or ten of them, hungry and quick to frighten.');
  if (q.coastal || c.tradeAt(s.province, year) > 12) options.push('Smugglers, who keep the lower rooms dry and the upper ones frightening.');
  if (s.kind === 'shrine' || (s.kind === 'undercity' && c.spread('faith', w.cultures[w.cultureLog.at(s.province, year)].folk, year).length)) options.push('A handful of people who keep the old rites, and who will not be reasoned with about it.');
  if (s.kind === 'crypt' || s.kind === 'barrow') options.push('Grave robbers with a cart, a ledger and a buyer waiting.');
  const owner = c.ownerAt(s.province, year);
  if (owner >= 0) options.push(`A surveying party from the court of ${c.realmName(w.realms[owner])}, who have stopped sending reports.`);
  const beast = q.temp < 3 ? 'A bear, and the bones of what it has brought in.' : q.biome === 'desert' || q.biome === 'savanna' ? 'Hyenas, which have learned the sound of a dropped lamp.' : q.biome === 'rainforest' || q.biome === 'wetland' ? 'Snakes, in numbers.' : 'Wolves, in the outer rooms. They do not go further in.';
  const people = options.length;
  options.push(beast, 'Nobody. There are fresh footprints all the same, and they only go one way.');
  const pick = rng.int(0, options.length - 1);
  return { text: sentences(text), now: options[pick], human: pick < people };
}

export interface Chamber {
  name: string;
  text: Rich;
  /** Worth the journey. */
  prize?: boolean;
  /** What a surveyor would draw there. */
  mark?: 'pillars' | 'tomb' | 'water' | 'altar' | 'rubble';
}

/** Rooms whose description settles what is drawn in them. */
const MARKS: Record<string, Chamber['mark']> = {
  'Washing room': 'water', 'Well room': 'water', 'Bath house': 'water', Sewer: 'water', Cistern: 'water', Spring: 'water', 'Empty tomb': 'tomb', Chapel: 'altar', Shrine: 'altar',
  Undercroft: 'pillars', 'Fallen hall': 'rubble', 'Slipped chamber': 'rubble', 'Pilgrims’ hall': 'pillars', 'Buried street': 'rubble', Quarry: 'rubble',
};

/**
 * What stands in each room. `sizes` gives the floor area of each, the entrance first and
 * the furthest last, so that the grandest thing gets the grandest room.
 */
function chambersOf(c: Chronicle, s: Site, year: number, level: number, sizes: number[]): Chamber[] {
  const rooms = sizes.length;
  const { w } = c;
  const rng = new Rng(s.key, 2, level);
  const place = c.place(s.province, s.year);
  const events = s.events.map((e) => w.events[e]).filter((e) => e.year <= year);
  // The deepest level of an undercity is the oldest.
  const event: HistoryEvent | undefined = events[Math.max(0, events.length - 1 - level)];
  const people = w.cultures[w.cultureLog.at(s.province, s.year)];
  const god = w.faiths[people.folk].deity;
  const plain: [string, string][] = [];
  const special: Chamber[] = [];

  switch (s.kind) {
    case 'crypt': {
      const r = w.realms[s.of];
      const kings = r.reigns.map((x) => ({ x, p: w.people[x.person] })).filter(({ p }) => p.died >= 0 && p.died <= s.year);
      const chosen = kings.sort((a, b) => b.x.to - b.x.from - (a.x.to - a.x.from)).slice(0, Math.max(1, rooms - 4)).sort((a, b) => a.x.from - b.x.from);
      const lines = rng.shuffle(['A dog lies carved at the feet, its nose rubbed smooth.', 'There is a second place beside it, never filled.', 'The hands are folded over a sword too large for them.', 'The face has been recut, not well.', 'Coins have been pushed into every crack in the stone.', 'The crown on the effigy has been sawn off.', 'Somebody has left a cup here, more recently than they should have.', 'The inscription lists three titles and spells two of them wrong.', 'The lid does not quite meet the box.', 'It is smaller than you would expect.', 'The carving shows a hunt. The rider has no face.']);
      const said = new Set<string>();
      for (const { x, p } of chosen) {
        const years = x.to - x.from;
        const fitting = x.gained > 4 ? `A map is painted on the lid, with ${number(Math.min(12, x.gained))} places picked out in gold.` : x.lost > 3 ? 'The lid has been scratched by someone who took their time over it.' : years > 30 ? 'The steps up to it are worn hollow by visitors.' : years < 3 ? 'The inscription was started and not finished.' : '';
        const relic = fitting && !said.has(fitting) ? fitting : (lines.pop() ?? '');
        said.add(relic);
        special.push({ mark: 'tomb', name: `Tomb of ${c.person(p.id, true).text}`, text: tell`${c.person(p.id, true)} ruled from ${x.from} to ${x.to} and ${p.death ?? 'died'}. ${relic}` });
      }
      plain.push(['Porch', 'A row of hooks for cloaks. One cloak.'], ['Washing room', 'Two basins and a drain. The dead were made ready here, and the water still runs.'], ['Lamp store', `Several hundred clay lamps, stacked by reign. The stack stops in ${s.year}.`], ['Chapel', `A niche for ${god}, and marks on the floor where kneeling wore it down.`], ['Keepers’ room', 'A bed, a stove, and a rota on the wall with the last name underlined.'], ['Empty tomb', 'Cut, polished and never used. It was meant for whoever came next.']);
      break;
    }
    case 'undercity': {
      const dead = event ? count(event.amount!) : 'many';
      const foe = event ? c.realmName(w.realms[event.realm!]) : '';
      plain.push(
        ['Cellar', 'Barrels, all empty, all with the bungs taken out in a hurry.'], ['Buried street', 'A whole street, roofed over by the next one. Shop signs still hang at head height.'],
        ['Baker’s oven', 'The last loaves are still in it. They are charcoal.'], ['Well room', 'A public well. The rope is new.'], ['Bath house', 'A dry pool with a mosaic of fish. Someone sleeps in the deep end.'],
        ['Guard post', `Spears in a rack, points up. Whoever was on duty when ${foe} came did not get to them.`], ['Stable', 'Six stalls. The harness is good leather still.'], ['Counting house', 'Drawers pulled out and tipped over. They took the coins and left the debts.'],
        ['Potter’s yard', 'Rows of unfired bowls, each with the same thumbprint.'], ['Sewer', 'Knee deep, and it moves. This is how rats and other things get in.'],
        ['Schoolroom', 'Slates on the benches. They were learning to spell the name of the city.'], ['Wine shop', 'One table has been righted, and two stools. The dust on them is thinner.'],
      );
      special.push({ name: 'The shelter', text: tell`People hid here in ${event?.year ?? s.year}, and the way out was blocked. ${upper(dead)} died in the city that week. The names of those in this room are scratched on the wall by one hand, and then by another.` });
      break;
    }
    case 'barrow': {
      for (const e of events.slice(0, 2)) for (const id of [e.person!, e.rival!]) if (id >= 0 && w.people[id].died === e.year) special.push({ mark: 'tomb', name: `Grave of ${c.person(id, true).text}`, text: tell`${c.person(id, true)} fell here in ${e.year} and was given a chamber alone, sitting up, facing the way the enemy came.` });
      plain.push(['Entrance passage', 'Stones set on edge, close enough to touch both sides.'], ['Common pit', 'Laid in rows, heads to the west. After the first hundred they stopped making rows.'], ['Horse pit', 'Horses, with their bridles. They were killed for this.'], ['Weapon heap', 'Bent on purpose, every one, so that nobody would come for them.'], ['Side chamber', 'Both sides share this one. Somebody sorted them by age instead.'], ['Offering stones', 'Bowls, a comb, a child’s shoe. People came back for years.'], ['Slipped chamber', 'The roof has come down. An arm’s length of dark shows over the top.']);
      break;
    }
    case 'ruin': {
      const x = w.works[s.of];
      special.push({ name: 'The foundation stone', text: tell`Set by ${c.person(x.maker, true)}. It gives the year, ${x.made}, and the cost, which somebody has tried to chisel out.` });
      plain.push(['Undercroft', 'Pillars as thick as a cart. It was built to stand forever and nearly did.'], ['Workshop', 'Patterns, plumb lines, and a small model of the whole thing as it was meant to be.'], ['Plan chamber', 'The floor is scratched all over with full-size drawings of arches.'], ['Cistern', 'Black water, very clear. There is a door at the bottom.'], ['Store', 'Marble that was never needed, still crated.'], ['Fallen hall', 'Sky, a long way up. Birds come and go.'], ['Masons’ room', 'Marks of forty masons on one wall. One mark appears again further in, upside down.'], ['Stair foot', 'The stair went up. It now goes up four steps.'], ['Quarry', 'They cut the stone from under the thing they were building with it.']);
      break;
    }
    case 'shrine':
      plain.push(['Bricked door', 'The mortar is thicker on this side.'], ['Robing room', 'Masks on pegs, most of them animals.'], ['Spring', `The water ${god} was said to have come out of. It is warm.`], ['Bone room', 'Small bones, sorted. Goat, on the whole.'], ['Pilgrims’ hall', 'Benches for two hundred, and a gutter down the middle for spilled wine. It was wine.'], ['Painted passage', `${god} on every wall, getting older as you go in.`], ['Listening cell', 'Speak here and it is heard in the furthest room. It works the other way too.'], ['Archive', 'Tablets in a hand that few could read even then.']);
      special.push({ mark: 'altar', name: `The seat of ${god}`, text: tell`A stone chair too big for anyone. It is swept. In ${s.year} someone wrote across the back, in the script of the new faith: do not sit.` });
      break;
    case 'buried':
      plain.push(['Kitchen', 'A pot, a ladle, and the shape of a person made by the ash.'], ['Street', 'Cart ruts, ending in a cart.'], ['Garden', 'Roots gone to stone, in rows.'], ['Dyer’s shop', 'Vats of colour, dry now. The blue is still blue.'], ['Bedroom', 'A shuttered window with ash pressed against it like snow.'], ['Shrine', `A household niche for ${god}. The lamp was lit that evening.`], ['Tavern', 'Dice on the table. Whoever was winning took their stake with them.'], ['Granary', 'Full. They were expecting a good winter.']);
      special.push({ name: 'The strongroom', text: tell`The door was locked from inside. Whoever did it had time to write on the wall: the year, ${s.year}, and that they could hear digging.` });
      break;
  }

  const treasure = level === depthOf(c, s, year) - 1 ? hoard(c, s, year) : [];
  const out: (Chamber | undefined)[] = sizes.map(() => undefined);
  const make = ([name, text]: [string, string]): Chamber => ({ name, text: [text], mark: MARKS[name] });
  out[0] = make(plain[0]);
  if (treasure.length) {
    const x = treasure[0];
    const since = x.holders.filter((k) => k.from <= year).pop()!.from;
    out[rooms - 1] = { name: 'The hiding place', prize: true, text: tell`Behind a wall that rings hollow is ${c.work(x.id)}. It was put here in ${since} by someone who meant to come back for it.${treasure.length > 1 ? tell` Beside it lies ${c.work(treasure[1].id)}.` : ''}` };
  }
  const open = () => sizes.map((_, i) => i).filter((i) => !out[i]);
  if (s.kind === 'crypt') {
    // The longest reign lies in the largest room. The rest run from the door inwards, oldest first.
    const longest = special[special.findIndex((t) => t.name === `Tomb of ${longestReign(c, s)}`)] ?? special[0];
    const grand = open().sort((a, b) => sizes[b] - sizes[a] || b - a)[0];
    if (longest && grand !== undefined) out[grand] = longest;
    const rest = special.filter((t) => t !== longest);
    const small = open().sort((a, b) => sizes[a] - sizes[b] || a - b).slice(0, rest.length).sort((a, b) => a - b);
    small.forEach((i, k) => (out[i] = rest[k]));
  } else {
    for (const t of special) {
      const i = open().sort((a, b) => sizes[b] - sizes[a] || b - a)[0];
      if (i !== undefined) out[i] = t;
    }
  }
  const pool = rng.shuffle(plain.slice(1));
  for (const i of open()) {
    const next = pool.pop();
    out[i] = next ? make(next) : { name: 'Bare room', text: [rng.pick(['Nothing. It has been swept.', 'Scorch marks up one wall.', `Someone has scratched the name of ${place.text} here, spelled the old way.`])] };
  }
  return out as Chamber[];
}

/** The plan of one level, and what is in each of its rooms. */
export function roomsOf(c: Chronicle, s: Site, year: number, level: number): { plan: Layout; chambers: Chamber[] } {
  const plan = layoutOf(s.key, s.kind, level);
  const sizes = [...plan.rooms].sort((a, b) => a.n - b.n).map((r) => r.w * r.h);
  return { plan, chambers: chambersOf(c, s, year, level, sizes).map((x) => ({ ...x, text: sentences(x.text) })) };
}

function longestReign(c: Chronicle, s: Site): string {
  const r = c.w.realms[s.of];
  const best = r.reigns.filter((x) => c.w.people[x.person].died >= 0 && c.w.people[x.person].died <= s.year).sort((a, b) => b.to - b.from - (a.to - a.from))[0];
  return best ? c.person(best.person, true).text : '';
}

/** Treasures that were found again: the site remembers them as gaps. */
export function takenFrom(c: Chronicle, s: Site, year: number): Rich[] {
  return c.w.events.filter((e) => e.kind === 'treasure found' && e.province === s.province && e.year > s.year && e.year <= year).map((e) => tell`${sentence([c.work(e.work!)])} came out of the ground near here in ${e.year} and is not here now.`);
}
