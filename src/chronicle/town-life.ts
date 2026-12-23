import { COINAGE, has, WRITING } from '../sim/crafts.ts';
import type { HistoryEvent, Person, Realm } from '../sim/types.ts';
import { SAMPLE } from '../sim/world.ts';
import { clamp, exp } from '../util/dmath.ts';
import { mix, Rng } from '../util/rng.ts';
import { tell, type Chronicle, type Rich } from './chronicle.ts';
import { count, describe, number, sentences, subject } from './prose.ts';

/**
 * What fills a town: its quarters, its buildings, its market and its people. All of it is
 * read out of the town's own past, so that nothing here contradicts the map or the chronicle.
 */

/** People per ward of the plan, near enough. */
const WARD = 1050;
const MOST = 128;
export const wardsFor = (people: number): number => clamp(Math.round(people / WARD) + 2, 3, MOST);

/** Years in which the town, having outgrown itself, was walled. */
export function wallsOf(c: Chronicle, p: number, year: number): { year: number; wards: number }[] {
  const out: { year: number; wards: number }[] = [];
  const marks = [5000, 22000, 60000];
  for (let i = 0; i < c.w.citySamples.length && i * SAMPLE <= year && out.length < marks.length; i++) {
    const at = i * SAMPLE;
    if (c.w.citySamples[i][p] >= marks[out.length] && c.ownerAt(p, at) >= 0) out.push({ year: at, wards: wardsFor(c.w.citySamples[i][p]) });
  }
  return out;
}

export type Where = 'market' | 'temple' | 'palace' | 'wonder' | 'centre' | 'mid' | 'edge' | 'quay';

export interface Building {
  /** Stays the same from year to year, so that the building does not wander. */
  key: number;
  where: Where;
  name: string;
  /** Shorter name to letter on the plan; only the great buildings have one. */
  label?: string;
  text: Rich;
  work?: number;
}
export interface Quarter {
  name: string;
  text: Rich;
}
export interface Good {
  name: string;
  from: Rich;
  price: string;
  note: string;
}
export interface Folk {
  name: Rich;
  role: string;
  text: Rich;
  /** Set for people with a page of their own. */
  person: number;
}

export interface TownLife {
  buildings: Building[];
  /** In the order the town grew them. */
  quarters: Quarter[];
  /** Named lanes, longest first. */
  lanes: { name: string; text: Rich }[];
  market: Good[];
  guilds: { name: string; text: Rich }[];
  folk: Folk[];
  story: Rich[];
  talk: Rich[];
}

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const ago = (n: number): string => (n < 1 ? 'this year' : n === 1 ? 'last year' : `${number(n)} years ago`);

/** Towns this one buys from and sells to, best first. */
export function partnersOf(c: Chronicle, p: number, year: number): { p: number; pull: number; bySea: boolean; foe: boolean }[] {
  const { w } = c;
  const q = w.land[p];
  const owner = c.ownerAt(p, year);
  const wars = c.warsAt(year);
  const hostile = (o: number) => o >= 0 && owner >= 0 && o !== owner && wars.some((x) => (x.attackers.includes(o) && x.defenders.includes(owner)) || (x.defenders.includes(o) && x.attackers.includes(owner)));
  const out: ReturnType<typeof partnersOf> = [];
  for (const o of w.land) {
    const size = c.cityAt(o.id, year);
    if (o.id === p || size < 1200) continue;
    const bySea = q.coastal && o.coastal && (o.island !== q.island || w.distance(p, o.id) > 60);
    if (o.island !== q.island && !bySea) continue;
    const pull = Math.sqrt(size) * exp(-w.distance(p, o.id) / (bySea ? 130 : 70)) * (o.resource === q.resource ? 0.5 : 1);
    out.push({ p: o.id, pull, bySea, foe: hostile(c.ownerAt(o.id, year)) });
  }
  return out.sort((a, b) => b.pull - a.pull || a.p - b.p);
}

/** Worth of a load at home, against a load of grain. */
const WORTH: Record<string, number> = { grain: 1, fish: 1, timber: 0.8, cattle: 1.6, salt: 2.2, copper: 3, iron: 3, horses: 5, marble: 3.5, wine: 3, olives: 2.2, furs: 5, amber: 8, silver: 14, gold: 22, gems: 24, spice: 14, silk: 16, incense: 12, ivory: 15 };
const CRAFT: Record<string, [string, string]> = {
  grain: ['Millers', 'grind for three provinces and are blamed in all of them'], fish: ['Fishmongers', 'have the first stalls inside the gate, by an old mistake'], timber: ['Carpenters', 'will not work with foreign nails'], ivory: ['Carvers', 'keep the shavings, and will not say why'], cattle: ['Butchers', 'march last in every procession and first to every riot'],
  salt: ['Salters', 'lend money, and are owed it by everyone'], copper: ['Coppersmiths', 'may be heard from dawn, by treaty'], iron: ['Smiths', 'arm whoever holds the town'], horses: ['Farriers', 'settle quarrels by racing'], marble: ['Masons', 'sign their stones where nobody will look'], wine: ['Vintners', 'keep the only cellar never yet searched'], olives: ['Oilmen', 'light the temple free of charge, and mention it'],
  furs: ['Furriers', 'close for the summer and argue'], amber: ['Amber cutters', 'number eleven, and always have'], silver: ['Silversmiths', 'weigh the coins again after the mint has weighed them'], gold: ['Goldsmiths', 'sweep their own floors'], gems: ['Lapidaries', 'speak a language of their own at table'], spice: ['Spicers', 'are the only physicians most people can afford'], silk: ['Silk throwers', 'are nearly all women, and answer to nobody'], incense: ['Chandlers', 'do best in plague years, and know it'],
};
const TRADES: [string, string][] = [
  ['Weavers', 'own more of the town than the crown does'], ['Tanners', 'were moved outside the wall, and then the wall was moved'], ['Potters', 'break anything unsigned'], ['Dyers', 'have turned the stream three colours, and pay for two'], ['Coopers', 'have never lost a lawsuit'], ['Bakers', 'are fined every spring and forgiven every autumn'], ['Porters', 'can close the town by sitting down'], ['Ropemakers', 'work walking backwards'], ['Barbers', 'also pull teeth, set bones and carry letters'],
];
const LANES: [string, string][] = [
  ['Needle Lane', 'It is that narrow.'], ['Cat Stairs', 'Forty steps, and nobody has ever counted the same number twice.'], ['The Shambles', 'The gutter runs down the middle. Keep to the left.'], ['Lantern Street', 'The first in the town to be lit, and the first to be charged for it.'], ['Blind Alley', 'It is not blind. There is a door at the end.'], ['Widows’ Row', 'The rents are kept low by a will that nobody can overturn.'],
  ['Goose Lane', 'Geese had the right of way once. It was never withdrawn.'], ['Scriveners’ Street', 'Letters written, read, and for a little more, forgotten.'], ['Pump Court', 'The water is good. The company is better.'], ['Candle Row', 'Burnt down twice.'], ['Thieves’ Bridge', 'There is no bridge.'], ['Dry Well Street', 'The well is not dry either, but the name keeps people away from it.'],
];

/** The more memorable things that have happened in a town. */
function memoriesOf(c: Chronicle, p: number, year: number): HistoryEvent[] {
  return c.eventsOf({ kind: 'province', id: p }).filter((e) => e.year <= year);
}

/** What an ordinary person who lived through it says about an event. */
function remembers(c: Chronicle, e: HistoryEvent, rng: Rng, he: string, home: number): Rich | null {
  const his = he === 'he' ? 'his' : 'her';
  switch (e.kind) {
    case 'sack': return rng.pick([tell`Spent the sack of ${e.year} in a cistern, and has not cared for water since.`, tell`Lost a house in the sack of ${e.year}, and can still tell you what was in every drawer.`]);
    case 'siege': return rng.pick([tell`Ate ${his} own boots in the siege of ${e.year}. Will describe it.`, tell`Carried water to the walls in the siege of ${e.year}, and has a medal made of tin.`]);
    case 'famine': return tell`Keeps a locked chest of flour, and has since ${e.year}.`;
    case 'battle': if (e.province !== home) return rng.pick([tell`Was at ${c.place(e.province!, e.year)} in ${e.year}, and will not talk about it.`, tell`Was at ${c.place(e.province!, e.year)} in ${e.year}, and will talk about nothing else.`, tell`Lost two fingers at ${c.place(e.province!, e.year)} in ${e.year}. Has a story about each.`]);
      return tell`Walks out to the field of ${e.year} every spring to look for a brother.`;
    case 'earthquake': return tell`Was dug out on the third day after the earthquake of ${e.year}. Sleeps by the door.`;
    case 'flood': return tell`Has a line painted on the wall at the height of the flood of ${e.year}, and stands visitors against it.`;
    case 'frost fair': return tell`Met ${he === 'he' ? 'a wife' : 'a husband'} on the ice in ${e.year}.`;
    case 'tournament': return tell`Bet on the wrong knight in ${e.year}, and has been polite to horses ever since.`;
    case 'trial': return tell`Sat in judgment in ${e.year}. Prefers not to say how ${he} voted.`;
    case 'bandits': return tell`Was robbed on the road in ${e.year} by someone who knew ${his} name.`;
    case 'wonder built': return tell`Worked on ${c.work(e.work!)} from the age of nine. Can point to ${his} own stone.`;
    case 'capital moved': return tell`Came with the court in ${e.year}, for a month.`;
    default: return null;
  }
}

export function townLife(c: Chronicle, p: number, year: number): TownLife {
  const { w } = c;
  const q = w.land[p];
  const size = c.cityAt(p, year);
  const owner = c.ownerAt(p, year);
  const realm: Realm | undefined = owner >= 0 ? w.realms[owner] : undefined;
  const here = c.place(p, year);
  const capital = realm !== undefined && c.capitalAt(realm, year) === p;
  const people = w.cultures[w.cultureLog.at(p, year)];
  const faith = w.faiths[w.faithLog.at(p, year)];
  const past = memoriesOf(c, p, year);
  const partners = partnersOf(c, p, year);
  const works = w.works.filter((x) => x.province === p && x.made <= year);
  const learned = (craft: number) => realm !== undefined && has(realm.crafts, craft) && w.events.some((e) => e.kind === 'invention' && e.craft === craft && e.year <= year);
  /** The same for a whole lifetime, so that a town does not change its innkeeper every year. */
  const lasting = (salt: number, ...more: number[]) => new Rng(w.key, 900 + salt, p, ...more);
  const last = (kind: HistoryEvent['kind'], within = 1e9) => past.findLast((e) => e.kind === kind && year - e.year <= within);
  const reign = realm ? c.reignAt(realm, year) : undefined;

  // --- Buildings -----------------------------------------------------------------------------
  const buildings: Building[] = [];
  const build = (where: Where, seed: number, name: string, text: Rich, more: Partial<Building> = {}) => buildings.push({ key: mix(w.key, 901, p, seed), where, name, text: sentences(text), ...more });

  const charter = last('charter');
  const fair = partners.find((x) => !x.foe);
  build('market', 1, 'The market', tell`${size < 3000 ? 'Every ninth day, and never in the rain.' : 'Every day but the holy ones.'} The town sells ${q.resource}${fair ? tell`, mostly to ${c.place(fair.p, year)}, and buys whatever comes back` : ' to whoever asks'}.${charter ? tell` The charter of ${charter.year} is nailed up under glass, where it can be read but not checked.` : ''}`, { label: 'Market' });

  const turned = w.faithLog.spans(p).filter(([y]) => y <= year).pop()?.[0] ?? 0;
  const treasure = realm && w.works.filter((x) => x.kind === 'treasure' && x.made <= year && (x.lost < 0 || x.lost > year)).find((x) => x.holders.filter((h) => h.from <= year).pop()?.realm === realm.id);
  if (faith.kind === 'folk') build('temple', 2, 'The old shrine', tell`Older than the town. ${faith.deity} is honoured here with bread, and on bad years with something else.`, { label: 'Old shrine' });
  else build('temple', 2, `The temple of ${c.faith(faith.id).text.replace(/^the /, 'the ')}`, tell`${faith.holy === p ? tell`Pilgrims come from everywhere ${c.faith(faith.id)} is kept, because this is where ${faith.founder >= 0 ? c.person(faith.founder) : 'it'} began.` : tell`Kept by followers of ${c.faith(faith.id)}${turned > 0 ? ` since ${turned}. The older altar is still there, behind a curtain` : ''}.`} Over the door: “${faith.tenet}”`, { label: 'Temple' });

  const seats = w.realms.filter((r) => r.claimantOf < 0 && r.capitals.some((x, i) => x.is === p && x.from <= year && (i + 1 >= r.capitals.length || r.capitals[i + 1].from > x.from)) && r.founded <= year);
  if (capital && realm && reign) build('palace', 3, 'The palace', tell`${c.sovereign(reign.person, realm.id, year)} has lived here since ${reign.from}.${treasure ? tell` ${c.work(treasure.id)} is kept in a room with two locks, and the keys are held by people who dislike each other.` : ''}${seats.length > 1 ? tell` ${cap(number(seats.length))} realms have been ruled from this house. The arms over the gate have been recut each time, and the stone is getting thin.` : ''}`, { label: 'Palace' });
  else if (seats.length) {
    const r = seats[seats.length - 1];
    build('palace', 3, 'The old palace', tell`${c.land(r.id)} was ruled from here. ${size > 8000 ? 'The governor uses four rooms of it. The rest is let to weavers.' : 'The roof has gone, and swallows have the throne room.'}`, { label: 'Old palace' });
  }

  for (const x of works.filter((x) => x.kind === 'wonder').slice(-6)) {
    const gone = x.lost >= 0 && x.lost <= year;
    const label = c.aliases.get(c.keyOf({ kind: 'work', id: x.id })) ?? x.form;
    build('wonder', mix(10, x.key), gone ? `The ruins of the ${label}` : cap(c.work(x.id).text), gone ? tell`${c.work(x.id)} stood here from ${x.made} to ${x.lost}. Half the houses nearby have a very good doorstep.` : tell`Finished in ${x.made} under ${c.person(x.maker, true)}. ${['People who live in its shadow say they no longer see it.', 'It is mended every year out of a fund that ran dry long ago.', 'Pickpockets work here, and are very good.', 'Weddings are held here, and duels, at different hours.'][x.key % 4]}`, { label: gone ? `Ruins of the ${label}` : label, work: x.id });
  }

  const inns = Math.min(3, 1 + Math.floor(size / 9000));
  const told = lasting(9).shuffle(past.filter((e) => ['sack', 'siege', 'battle', 'comet', 'flood', 'frost fair', 'tournament', 'wonder lost', 'capital moved'].includes(e.kind)));
  const comforts = lasting(10).shuffle([' The beds are dry.', ' There is one good room, and somebody is always in it.', ' The cat has eaten better than most guests.', ' Supper is whatever was cheap at the market.']);
  const innNames: string[] = [];
  for (let k = 0; k < inns; k++) {
    const rng = lasting(2, k);
    const beast = rng.pick(['Heron', 'Ox', 'Eel', 'Hare', 'Crane', 'Ram', 'Pike', 'Bear', 'Goose', 'Fox']);
    const plain = rng.pick([`The ${number(rng.int(2, 7)).replace(/^./, (x) => x.toUpperCase())} ${beast === 'Ox' ? 'Oxen' : beast === 'Goose' ? 'Geese' : beast === 'Fox' ? 'Foxes' : `${beast}s`}`, `The ${rng.pick(['Blind', 'Patient', 'Drowned', 'Painted', 'Honest', 'Sleeping'])} ${beast}`]);
    const e = told[k];
    const name = innNames.includes(plain) ? `${plain} and Bell` : plain;
    innNames.push(name);
    const wall: Rich | string = !e ? comforts[k]
      : e.kind === 'comet' ? ` The comet of ${e.year} is painted on the ceiling, with a face.`
      : e.kind === 'flood' ? ` The flood of ${e.year} reached the third stair, and there is a brass nail to prove it.`
      : e.kind === 'frost fair' ? ` Part of the bar stood on the ice in ${e.year}.`
      : e.kind === 'tournament' ? ` The lance over the hearth is said to be from the tournament of ${e.year}. It is not.`
      : e.kind === 'capital moved' ? ` Built for the court’s clerks in ${e.year}, and still full of them.`
      : tell` There is a picture of ${subject(c, e)} over the hearth, and not one of the faces is right.`;
    build(k ? 'edge' : 'centre', 30 + k, name, tell`${k === 0 ? 'An inn. Carters, clerks and anyone waiting for an answer.' : k === 1 ? 'An inn by the road, for people who arrive after the gate is shut.' : 'An inn that is mostly a card game.'}${wall}`);
  }

  if (size > 7000) build('centre', 40, 'The guildhall', tell`${charter ? tell`Built on the strength of the charter of ${charter.year}.` : 'The guilds meet on the first of the month, and vote on the second.'} The measures for cloth, grain and ale are cut into the wall by the door. The one for ale is worn away.`);
  const school = last('school founded');
  if (school) build('mid', 41, `The school of ${['law', 'medicine', 'grammar', 'music', 'numbers', 'painting'][school.amount!]}`, tell`Open since ${school.year}. The students pay for lodgings, windows and lamp glass.`);
  for (const x of works.filter((x) => x.kind === 'book').slice(-2)) build('mid', mix(50, x.key), `The house of ${c.person(x.maker).text}`, tell`${c.person(x.maker)} wrote ${c.work(x.id)} here${year - x.made > 60 ? ['. The desk in the window is not the real desk', '. Two families live in it now, and are tired of being asked', '. There is a plaque, with a mistake in it'][x.key % 3] : ', in the upper room, with the shutters closed'}.`);
  for (const f of w.faiths) if (f.kind !== 'folk' && f.holy === p && f.born <= year && f.founder >= 0) build('mid', mix(51, f.key), `Where ${c.person(f.founder).text} first spoke`, tell`A yard with a stone in it. ${c.person(f.founder)} stood on the stone in ${f.born}. The neighbours complained, and are now a chapel.`);
  if (capital && learned(COINAGE)) build('centre', 42, 'The mint', tell`Strikes the coin of ${c.land(realm!.id)}. The dies are broken in public when a ruler dies.`);
  const army = realm ? c.realmStat(realm, realm.strengthSamples, year) : 0;
  if (realm && size > 4000) build('edge', 43, capital ? 'The arsenal' : 'The garrison', capital ? tell`Pikes for ${count(Math.max(300, army * 0.6))}, on racks, greased twice a year.` : tell`${cap(count(Math.max(40, army / Math.max(4, c.provincesOf(realm, year).length * 2.5))))} soldiers of ${c.land(realm.id)}, and a drum that tells the town when to go to bed.`);
  if (q.coastal && size > 2500) {
    const captain = w.people.find((x) => x.roles.some((r) => r.kind === 'explorer' && r.from <= year && realm && r.realm === realm.id));
    const lamp = partners.find((x) => x.bySea);
    build('quay', 44, 'The customs house', tell`Everything that comes over the quay is weighed here${lamp ? tell`. Ships for ${c.place(lamp.p, year)} leave on the ebb` : ''}.${capital && captain ? tell` ${c.person(captain.id)}’s chart hangs in the stairwell, with corrections.` : ''}`);
  }
  const foreign = partners.find((x) => c.ownerAt(x.p, year) >= 0 && c.ownerAt(x.p, year) !== owner);
  if (foreign && size > 9000) build('mid', 45, `The ${c.place(foreign.p, year).text} House`, foreign.foe ? tell`The merchants of ${c.place(foreign.p, year)} kept their stores here. It has been sealed since the war began, and smells of pepper.` : tell`Merchants from ${c.place(foreign.p, year)}, in ${c.land(c.ownerAt(foreign.p, year))}, live and store their goods here under their own law. The door is locked at dusk, from the outside.`);
  const sack = last('sack');
  if (sack) build('mid', 46, 'The burnt house', tell`Left as it was after ${c.land(sack.realm!)} took the town in ${sack.year}. ${year - sack.year < 40 ? 'Flowers are put in the window. Nobody asks by whom.' : 'Children dare each other to go in.'}`);
  const sick = w.plagues.filter((x) => (x.struck.get(p) ?? 1e9) <= year).pop();
  if (sick) build('edge', 47, 'The pits', tell`Where the dead of ${c.plague(sick.id)} were put in ${sick.struck.get(p)!}. Nothing is built on it, though it is good land and everybody knows the price.`);
  const quake = last('earthquake', 80);
  if (quake) build('mid', 48, 'The leaning tower', tell`It has leaned since the earthquake of ${quake.year}. A committee looks after it.`);
  for (const s of c.sites) if (s.province === p && s.year <= year) build('edge', mix(60, s.key), 'A way down', tell`${c.site(s.id)} can be reached from a yard here. ${['Boarded over, not very well.', 'The key is with the innkeeper.', 'Dogs will not go near it.'][s.key % 3]}`);

  // --- Quarters: fixed in order for all time, though what happened can rename them. ------------------
  const rng = lasting(5);
  const { traits, kinds } = w.describe(q);
  const crafts = rng.shuffle([...TRADES]);
  if (CRAFT[q.resource]) crafts.unshift(CRAFT[q.resource]);
  const before = w.cultureLog.spans(p).map(([, id]) => id).filter((id, i, all) => all.indexOf(id) === i);
  const base: Quarter[] = [{ name: 'Old Town', text: tell`Inside where the first walls stood. The streets go round things that are no longer there.` }];
  if (q.coastal) base.push({ name: 'Quayside', text: tell`Tar, nets and other people’s languages.` });
  else if (q.river >= 0) base.push({ name: 'Waterside', text: tell`Floods a little every spring. The rents are lower on the ground floor.` });
  crafts.slice(0, 2).forEach(([name]) => base.push({ name: `${name}’ Quarter`, text: tell`You can find it with your eyes shut.` }));
  const own = w.cultures[w.cultureLog.at(p, 0)].language;
  for (let k = 0, found = 0; k < 12 && found < 3; k++) {
    const { text, gloss } = own.name(mix(w.key, 905, p, k), traits, kinds);
    if (base.some((x) => x.name === text)) continue;
    found++;
    base.push({ name: text, text: tell`A village once, “${gloss!}” in the old tongue, until the town reached it.` });
  }
  base.push({ name: 'New Town', text: tell`Straight streets, laid out with a rope. People born here say they are from ${here}. People born elsewhere in ${here} say otherwise.` }, { name: 'Gallows Hill', text: tell`The view is excellent.` });
  crafts.slice(2, 4).forEach(([name]) => base.push({ name: `${name}’ Row`, text: tell`More families than houses.` }));
  if (before.length > 1 && w.cultureLog.spans(p)[1][0] <= year) base[4 % base.length] = { name: `${w.cultures[before[0]].adjective} Quarter`, text: tell`${c.culture(before[0])} were here before ${c.culture(people.id)}. The oldest still count in the old tongue.` };
  past.filter((e) => e.kind === 'sack').slice(-2).forEach((e, k) => (base[2 + k] = { name: k ? 'Ember Rows' : 'Ash Town', text: tell`Burnt in the sack of ${e.year}, and built again by whoever came back.` }));
  if (foreign && size > 14000) base[5 % base.length] = { name: `${c.place(foreign.p, 0).text} Quarter`, text: tell`Families from ${c.place(foreign.p, year)}, here for trade and then for good.` };
  const quarters = base.slice(0, clamp(Math.round(wardsFor(size) / 5), 1, 10)).map((x) => ({ name: x.name, text: sentences(x.text) }));

  // --- Lanes -------------------------------------------------------------------------------------
  const lanes: TownLife['lanes'] = [];
  for (const e of past.filter((x) => x.weight >= 2 && x.person !== undefined && x.person >= 0 && ['wonder built', 'charter', 'law code', 'jubilee', 'realm founded', 'restoration', 'revolt'].includes(x.kind)).filter((x, i, all) => all.findIndex((o) => o.person === x.person) === i).slice(-3)) lanes.push({ name: `${c.person(e.person!).text} Street`, text: tell`After ${c.person(e.person!, true)}, for ${subject(c, e)}, ${e.year}.` });
  const flood = last('flood');
  if (flood) lanes.push({ name: 'High Water Street', text: tell`The river came this far in ${flood.year}.` });
  for (const [name, text] of lasting(6).shuffle([...LANES]).slice(0, clamp(2 + Math.floor(size / 5000), 2, 9))) lanes.push({ name, text: [text] });
  const known = new Set<string>();
  const streets = lanes.filter((l) => !known.has(l.name) && known.add(l.name)).map((l) => ({ name: l.name, text: sentences(l.text) }));

  // --- The market -----------------------------------------------------------------------------------
  const market: Good[] = [];
  const hungry = realm && w.events.findLast((e) => e.kind === 'famine' && e.realm === realm.id && e.year <= year && year - e.year < 4);
  const besieged = past.findLast((e) => e.kind === 'siege' && year - e.year < 2);
  const offer = (name: string, from: Rich, dear: number, note = '') => market.push({ name: cap(name), from, price: dear < 1.1 ? 'cheap' : dear < 1.9 ? 'fair' : dear < 3.2 ? 'dear' : 'ruinous', note });
  offer(q.resource, tell`from here`, 0.8, 'What the town lives on.');
  if (q.resource !== 'grain') {
    const field = partners.find((x) => w.land[x.p].resource === 'grain' && !x.foe);
    offer('grain', field ? tell`from ${c.place(field.p, year)}` : tell`from the villages`, hungry || besieged ? 4 : field ? 1.2 + w.distance(p, field.p) / 160 : 1.3, hungry ? `Four times what it was before the harvest failed in ${hungry.year}.` : besieged ? 'Dear since the siege.' : '');
  } else if (hungry) market[0] = { ...market[0], price: 'ruinous', note: `The harvest failed in ${hungry.year}. There are guards on the carts.` };
  const seen = new Set<string>([q.resource, 'grain']);
  const stalls = 3 + Math.min(7, Math.floor(size / 4500));
  for (const x of partners.slice(0, 60)) {
    const thing: string = w.land[x.p].resource;
    if (market.length >= stalls) break;
    if (seen.has(thing)) continue;
    // Cheap things are not worth carrying far.
    const far = w.distance(p, x.p) / (x.bySea ? 1.8 : 1);
    if (far > 26 + 14 * (WORTH[thing] ?? 2)) continue;
    seen.add(thing);
    offer(thing, tell`from ${c.place(x.p, year)}`, (0.9 + far / 45) * (x.foe ? 2.2 : 1), x.foe ? 'Smuggled. There is a war on.' : far > 90 ? `${number(Math.round(far / 9))} days on the way.`.replace(/^./, (s) => s.toUpperCase()) : '');
  }

  // --- Guilds ----------------------------------------------------------------------------------------
  const guilds = crafts.slice(0, clamp(Math.floor(size / 5000), size > 2500 ? 1 : 0, 7)).map(([name, habit], k) => {
    const g = lasting(7, k);
    const masters = Math.max(4, Math.round((size / 260) * g.range(0.4, 1.2) * (k ? 0.6 : 1)));
    return { name: `The ${name}`, text: tell`${cap(number(masters))} masters. They ${habit}.` };
  });

  // --- People -----------------------------------------------------------------------------------------
  const folk: Folk[] = [];
  const real = (x: Person, role: string, text: Rich) => {
    if (x.died >= 0 && x.died <= year) return;
    if (!folk.some((f) => f.person === x.id)) folk.push({ name: [c.person(x.id)], role, text: sentences(text), person: x.id });
  };
  if (capital && realm && reign) {
    const ruler = w.people[reign.person];
    real(ruler, c.rulerStyle(realm, ruler, year), tell`${cap(ruler.temper)}, ${year - ruler.born} years old, in power since ${reign.from}.`);
    for (const s of ruler.spouses) if (w.people[s].born + 16 <= year) real(w.people[s], 'Consort', tell`${w.people[s].house >= 0 ? tell`Of ${c.house(w.people[s].house)}.` : 'Nobody asks from where.'} ${cap(w.people[s].temper)}, by most accounts.`);
    const heir = ruler.children.map((k) => w.people[k]).find((k) => k.born <= year && (k.died < 0 || k.died > year));
    if (heir) real(heir, 'Child of the house', tell`${year - heir.born < 1 ? 'Born this year' : `${cap(number(year - heir.born))} ${year - heir.born === 1 ? 'year' : 'years'} old`}, and watched by everyone.`);
    const general = w.people.find((x) => x.roles.some((r) => r.kind === 'commander' && r.realm === realm.id && r.from <= year && (r.to < 0 || r.to > year)) && (x.died < 0 || x.died > year));
    if (general) real(general, 'General', tell`Commands ${count(Math.max(300, army))} at full call. In town when there is no war, which people have learned to watch for.`);
  }
  for (const x of works) if (x.kind === 'book') real(w.people[x.maker], 'Writer', tell`Wrote ${c.work(x.id)} in ${x.made}, and has been explaining it since.`);
  for (const f of w.faiths) if (f.holy === p && f.founder >= 0 && f.born <= year) real(w.people[f.founder], 'Prophet', tell`Teaches ${c.faith(f.id)}, and is seldom alone.`);

  const offices: [string, Rich][] = [
    [capital ? 'Mayor' : size > 6000 ? 'Reeve' : 'Elder', tell`Has the town seal, and sleeps with it.`],
    [`Keeper of ${innNames[0]}`, tell`Knows who arrived last night, and what they had with them.`],
    guilds[0] ? [`Master of ${guilds[0].name.toLowerCase()}`, tell`Could buy the guildhall. Has thought about it.`] : ['Midwife', tell`Has met everyone in town before they met her.`],
    q.coastal ? ['Harbour master', tell`Can tell a ship’s cargo from how it sits.`] : ['Captain of the gate', tell`Has a list. You are probably not on it.`],
    ['Moneylender', tell`Remembers everything, and writes it down as well.`],
    ['Bell-ringer', tell`Deaf, and never late.`],
  ];
  const spoken = new Set<string>();
  const lived = [...past.filter((e) => year - e.year < 42 && year - e.year > 1), ...(owner >= 0 ? c.eventsOf({ kind: 'realm', id: owner }).filter((e) => e.year <= year && year - e.year < 36 && year - e.year > 1 && e.province !== p && (e.kind === 'battle' || e.kind === 'famine') && e.weight >= 2) : [])];
  offices.slice(0, clamp(3 + Math.floor(size / 12000), 3, 6)).forEach(([role, usual], k) => {
    // Somebody new takes over every generation, not all in the same year.
    const g = lasting(8, k, Math.floor((year + k * 7) / 24));
    const female = role === 'Midwife' || g.chance(0.45);
    let name = people.language.person(g.int(0, 1 << 30), female);
    for (let i = 0; i < 6 && spoken.has(name); i++) name = people.language.person(g.int(0, 1 << 30), female);
    spoken.add(name);
    const event = lived.length ? lived[g.int(0, 999) % lived.length] : undefined;
    const memory = event && !spoken.has(`${event.id}`) ? remembers(c, event, g, female ? 'she' : 'he', p) : null;
    if (memory) spoken.add(`${event!.id}`);
    folk.push({ name: [name], role, text: sentences(memory ? tell`${usual} ${memory}` : usual), person: -1 });
  });

  // --- Its story ----------------------------------------------------------------------------------------
  const story: Rich[] = [];
  const line = (r: Rich) => story.push(sentences(r));
  const names = w.placeNames[p].filter((n) => n.from <= year);
  const spans = w.ownerLog.spans(p).filter(([y]) => y <= year);
  const first = spans.find(([, o]) => o >= 0);
  line(tell`${names.length > 1 ? tell`It was ${names[0].text} before it was ${here}.` : tell`It has always been called ${here}${names[0].gloss ? `, “${names[0].gloss}”` : ''}.`} ${first ? tell`For its first ${first[0] > 1 ? `${number(first[0])} years` : 'years'} it answered to no one. Then came ${c.land(first[1])}.` : 'It has never had a ruler, and does not see the need.'}`);
  const rulers = new Set(spans.filter(([, o]) => o >= 0).map(([, o]) => o));
  if (rulers.size > 1) {
    const longest = spans.map(([from, o], i) => ({ o, years: (spans[i + 1]?.[0] ?? year) - from })).filter((x) => x.o >= 0).sort((a, b) => b.years - a.years)[0];
    line(tell`${cap(number(rulers.size))} realms have held it since. ${c.land(longest.o)} kept it longest, ${number(longest.years)} years in one stretch.`);
  }
  let peak = 0;
  for (let i = 0; i * SAMPLE <= year && i < w.citySamples.length; i++) if (w.citySamples[i][p] > w.citySamples[peak][p]) peak = i;
  const most = w.citySamples[peak][p];
  const walls = wallsOf(c, p, year);
  if (most > 2500) line(tell`${walls.length ? `It was walled about ${walls[0].year}${walls.length > 1 ? `, and again about ${walls[walls.length - 1].year}, when it had burst the first ring` : ''}. ` : ''}${most > size * 1.25 && year - peak * SAMPLE > 15 ? `It was largest about ${peak * SAMPLE}, with ${count(most)} people. There is room now for gardens.` : size >= most * 0.97 ? 'It has never been larger than it is now.' : 'It is nearly as large as it has ever been.'}`);
  const blows = past.filter((e) => ['sack', 'earthquake', 'eruption', 'flood'].includes(e.kind) || (e.kind === 'siege' && e.won));
  const years = (kind: HistoryEvent['kind']) => [...new Set(blows.filter((e) => e.kind === kind).map((e) => e.year))].slice(-3);
  const when = (list: number[]) => list.map((y, i) => `${i === 0 ? '' : i === list.length - 1 ? ' and ' : ', '}${y}`).join('');
  const suffered = ([['sack', 'It was sacked in'], ['siege', 'It fell to a siege in'], ['earthquake', 'The ground shook in'], ['flood', 'The river came through it in'], ['eruption', 'The mountain buried it in']] as const).filter(([k]) => years(k).length).map(([k, words]) => `${words} ${when(years(k))}.`);
  if (suffered.length || sick) line(tell`${suffered.length ? suffered.join(' ') : 'It has never been taken by force.'}${sick ? tell` ${c.plague(sick.id)} reached it in ${sick.struck.get(p)!}.` : ''}`);
  const great = past.filter((e) => e.weight >= 3 && !blows.includes(e) && e.kind !== 'battle' && e.kind !== 'siege').slice(-3);
  if (great.length) line(great.flatMap((e, i): Rich => [i ? ' ' : '', `In ${e.year}: `, ...describe(c, e)]));

  // --- What people are saying ------------------------------------------------------------------------------
  const near = new Set([p, ...q.links.map((l) => l.to), ...partners.slice(0, 8).map((x) => x.p)]);
  const opinion: Partial<Record<HistoryEvent['kind'], string>> = {
    'war begins': 'Bread will be dearer by winter.', battle: 'Nobody has had a letter.', siege: 'It is said they ate the horses first.', sack: 'Those who got out are at the gate.', plague: 'Nobody shakes hands.', famine: 'Doors are locked at noon.', peace: 'The bells rang, and people went back to work.', 'ruler dies': 'The black cloth sold out by midday.', 'ruler crowned': 'They say it will be different this time.', marriage: 'The dress is said to have cost a bridge.', comet: 'The price of roofs has gone up.', scandal: 'Everyone has heard it from someone who was there.', attempt: 'Everybody was somewhere else at the time.', coup: 'The portraits are being changed.', 'treasure taken': 'People who had never seen it are weeping.', voyage: 'Children are playing at ships.', conversion: 'There is a queue at the temple, to be seen in.', invention: 'The old people do not trust it.', bandits: 'Carters are travelling in threes.', 'tournament': 'The stands have not been paid for.',
  };
  const news = w.events.filter((e) => e.year <= year && year - e.year <= 4 && opinion[e.kind] && ((e.province !== undefined && near.has(e.province)) || (owner >= 0 && (e.realm === owner || e.foe === owner)))).sort((a, b) => b.weight - a.weight || b.year - a.year || a.id - b.id);
  const kindsTold = new Set<string>();
  const talk = news.filter((e) => !kindsTold.has(e.kind) && kindsTold.add(e.kind)).slice(0, 3).map((e) => sentences(tell`${describe(c, e)} That was ${ago(year - e.year)}. ${opinion[e.kind]!}`));
  if (!talk.length) talk.push([learned(WRITING) ? 'Nothing has happened for years. There is a petition about it.' : 'The weather, mostly.']);
  return { buildings, quarters, lanes: streets, market, guilds, folk, story, talk };
}
