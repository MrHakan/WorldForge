import { CRAFTS } from '../sim/crafts.ts';
import type { HistoryEvent, Person, Realm } from '../sim/types.ts';
import { tell, type Chronicle, type Rich } from './chronicle.ts';
import { count, number, provinces, sentences, subject, withArticle } from './prose.ts';

const ORDINAL = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth'];
/** Name a few and count the rest: "A, B, C and four more". */
const some = (items: Rich[], most = 3): Rich => list(items.length > most + 1 ? [...items.slice(0, most), [`${number(items.length - most)} more`]] : items);
const list = (items: Rich[]): Rich => items.flatMap((x, i): Rich => (i === 0 ? x : [i === items.length - 1 ? ' and ' : ', ', ...x]));

/** The most memorable thing happening around a place at a time, for saying "in the year of …". */
function yearOf(c: Chronicle, year: number, realm: number, not?: number): HistoryEvent | undefined {
  const near = c.w.events.filter((e) => Math.abs(e.year - year) <= 1 && e.year <= year && e.id !== not && (e.weight >= 4 || e.kind === 'comet' || (e.weight >= 3 && (e.realm === realm || e.foe === realm))) && e.kind !== 'invention' && e.kind !== 'intervention');
  return near.sort((a, b) => b.weight - a.weight || b.id - a.id)[0];
}

/** Everyone descended from a person, nearest first. */
export function descendants(c: Chronicle, p: Person, year: number): Person[] {
  const out: Person[] = [];
  const seen = new Set([p.id]);
  const queue = [p];
  for (const x of queue) for (const id of x.children) {
    const child = c.w.people[id];
    if (seen.has(id) || child.born > year) continue;
    seen.add(id);
    out.push(child);
    queue.push(child);
  }
  return out;
}

/** A life as it could be told in a given year, in a few paragraphs. */
export function lifeOf(c: Chronicle, id: number, year: number): Rich[] {
  const { w } = c;
  const p = w.people[id];
  if (year < p.born) return [];
  const dead = p.died >= 0 && p.died <= year;
  const end = dead ? p.died : year;
  const [they, their, them, theirs] = p.female ? ['she', 'her', 'her', 'hers'] : ['he', 'his', 'him', 'his'];
  const me = c.person(id);
  const roles = p.roles.filter((r) => r.from <= year);
  const events = c.eventsOf({ kind: 'person', id }).filter((e) => e.year <= year);
  const out: Rich[] = [];
  const say = (r: Rich) => {
    if (r.length) out.push(sentences(r));
  };

  // --- Beginnings
  const father = p.father >= 0 ? w.people[p.father] : undefined;
  const mother = p.mother >= 0 ? w.people[p.mother] : undefined;
  const parent = [father, mother].find((x) => x?.roles.some((r) => r.kind === 'ruler'));
  const throne = parent?.roles.find((r) => r.kind === 'ruler' && w.realms[r.realm].claimantOf < 0);
  if (father && mother) {
    const place = throne ? c.capitalAt(w.realms[throne.realm], p.born) : -1;
    const order = mother.children.indexOf(id);
    const omen = yearOf(c, p.born, throne?.realm ?? -1);
    say(tell`${me} was born in ${p.born}${place >= 0 ? tell` at ${c.place(place, p.born)}` : ''}, ${order >= 0 && mother.children.length > 1 ? `the ${ORDINAL[order] ?? 'youngest'} child` : 'the only child'} of ${c.person(father.id, true)} and ${c.person(mother.id, true)}${omen ? tell`, in the time of ${subject(c, omen)}` : ''}.${youth()}`);
  } else {
    const first = roles[0];
    const at = first && first.realm >= 0 ? c.capitalAt(w.realms[first.realm], first.from) : events.find((e) => e.province !== undefined)?.province;
    say(tell`Nobody wrote down where ${me} was born. ${upper(they)} enters the record in ${first?.from ?? Math.max(0, p.born)}${at !== undefined ? tell`, at ${c.place(at, first?.from ?? year)}` : ''}, already ${Math.max(16, (first?.from ?? end) - p.born)} years old.`);
  }

  function youth(): Rich {
    const bits: Rich[] = [];
    const lost = [father, mother].filter((x): x is Person => x !== undefined && x.died >= 0 && x.died <= Math.min(end, p.born + 16));
    if (lost.length === 2) bits.push(tell`Both parents were dead before ${they} was ${Math.max(...lost.map((x) => x.died)) - p.born + 1}.`);
    else if (lost.length) bits.push(tell`${upper(their)} ${lost[0].female ? 'mother' : 'father'} died when ${they} was ${number(Math.max(1, lost[0].died - p.born))}.`);
    const siblings = (mother?.children ?? []).filter((s) => s !== id).map((s) => w.people[s]);
    const early = siblings.filter((s) => s.died >= 0 && s.died - s.born < 13 && s.died <= end);
    if (early.length && end - p.born > 12) bits.push(tell`${early.length === 1 ? tell`A ${early[0].female ? 'sister' : 'brother'}, ${c.person(early[0].id)},` : `${upper(number(early.length))} of ${their} brothers and sisters`} did not live to grow up.`);
    return bits.flatMap((b) => [' ', ...b]);
  }

  // --- Marriage and children
  const matches = p.spouses.map((s) => w.people[s]);
  const weddings = matches.map((s) => ({ s, e: events.find((e) => e.kind === 'marriage' && (e.person === s.id || e.rival === s.id)) })).filter(({ s, e }) => (e ? e.year <= year : s.born + 16 <= year));
  if (weddings.length) {
    const kids = p.children.map((k) => w.people[k]).filter((k) => k.born <= year);
    const lost = kids.filter((k) => k.died >= 0 && k.died <= end).length;
    const { s, e } = weddings[0];
    say(tell`${upper(they)} married ${c.person(s.id, true)}${e ? tell` of ${c.land(e.person === s.id ? e.realm! : e.foe!)} in ${e.year}` : ''}${weddings.length > 1 ? tell`, and later ${list(weddings.slice(1).map((x) => tell`${c.person(x.s.id, true)}`))}` : ''}. ${
      kids.length === 0 ? 'There were no children.' : tell`There ${kids.length === 1 ? 'was one child' : `were ${number(kids.length)} children`}${lost ? `, ${lost === kids.length ? (kids.length === 1 ? `who died before ${them}` : `all of whom died before ${them}`) : `of whom ${number(lost)} died before ${them}`}` : ''}.`}`);
  }

  // --- Offices
  for (const role of roles) {
    const r: Realm | undefined = role.realm >= 0 ? w.realms[role.realm] : undefined;
    const to = role.to >= 0 && role.to <= year ? role.to : -1;
    switch (role.kind) {
      case 'ruler': if (r) say(reign(r, role.from, to)); break;
      case 'commander': say(command(r)); break;
      case 'prophet': {
        const f = w.faiths.find((x) => x.founder === id);
        if (!f) break;
        const then = c.spread('faith', f.id, Math.min(year, end)).length;
        const now = c.spread('faith', f.id, year).length;
        say(tell`In ${f.born}, at ${c.place(f.holy, f.born)}, ${they} began to teach what became ${c.faith(f.id)}: “${f.tenet}” When ${they} ${dead ? 'died' : 'speaks now'} it ${dead ? 'was' : 'is'} kept in ${provinces(Math.max(1, then))}.${dead && now > then ? ` By ${year} it is kept in ${number(now)}.` : ''}`);
        break;
      }
      case 'scholar': {
        const books = w.works.filter((x) => x.maker === id && x.kind === 'book');
        for (const x of books) say(tell`${upper(they)} is remembered for ${c.work(x.id)}, ${withArticle(x.form)} of ${subject(c, w.events[x.about])}, finished in ${x.made} ${x.made - w.events[x.about].year > 40 ? 'from what old people remembered of what older people had said' : 'while many who had seen it were still alive to disagree'}.`);
        break;
      }
      case 'inventor': {
        const e = events.find((x) => x.kind === 'invention');
        if (e) say(tell`${upper(they)} taught ${r ? c.land(r.id) : 'people'} ${CRAFTS[e.craft!].gerund}, in ${e.year}. Within a lifetime nobody could imagine having done without it.`);
        break;
      }
      case 'explorer': {
        const e = events.find((x) => x.kind === 'voyage');
        if (e) say(tell`${upper(they)} sailed for ${r ? c.land(r.id) : 'a foreign court'} as far as ${c.place(e.province!, e.year)}, about ${count(Math.round(w.distance(e.province!, c.capitalAt(r!, e.year)) * 4))} kilometres from home, and came back in ${e.year}.`);
        break;
      }
      case 'claimant': {
        const e = events.find((x) => x.kind === 'succession crisis' && x.rival === id);
        if (e && r) say(tell`In ${e.year} ${they} claimed ${c.land(r.id)} against ${c.person(e.person!)}, and raised an army at ${c.place(e.province!, e.year)} to prove it.`);
        break;
      }
      case 'consort': break;
    }
  }

  function reign(r: Realm, from: number, to: number): Rich {
    const x = r.reigns.find((k) => k.person === id && k.from === from);
    if (!x) return [];
    const last = to < 0 ? year : to;
    const where = c.land(r.claimantOf >= 0 ? r.claimantOf : r.id);
    if (r.claimantOf >= 0) {
      const war = w.wars.find((k) => k.kind === 'civil' && k.defenders[0] === r.id);
      return war ? tell`For ${number(Math.max(1, (war.end >= 0 ? Math.min(war.end, year) : year) - war.start))} years there were two courts in ${where}, and ${they} ruled one of them.${war.end >= 0 && war.end <= year ? (war.outcome === 'defenders' ? ' It became the only one.' : war.outcome === 'attackers' ? ' It was the one that lost.' : '') : ''}` : [];
    }
    const age = from - p.born;
    const came = { founding: tell`made ${where} out of nothing at ${c.place(c.capitalAt(r, from), from)}`, inheritance: age < 15 ? tell`inherited ${where} at ${number(Math.max(1, age))}, and was not asked about it` : tell`inherited ${where} at ${age}`, election: tell`was chosen to lead ${where} at ${age}`, usurpation: tell`took ${where} by force at ${age}`, 'new house': tell`was raised to the throne of ${where} by its lords`, union: tell`joined ${where} to ${their} own crown`, restoration: tell`brought ${where} back from the dead` }[x.how];
    const wars = w.wars.filter((k) => k.start <= last && (k.end < 0 || k.end > from) && k.start >= from && (k.attackers[0] === r.id || k.defenders[0] === r.id) && k.kind !== 'civil');
    const won = wars.filter((k) => k.end >= 0 && k.end <= last && ((k.outcome === 'attackers' && k.attackers[0] === r.id) || (k.outcome === 'defenders' && k.defenders[0] === r.id)));
    const lost = wars.filter((k) => k.end >= 0 && k.end <= last && ((k.outcome === 'defenders' && k.attackers[0] === r.id) || (k.outcome === 'attackers' && k.defenders[0] === r.id)));
    const deeds: Rich[] = [];
    if (won.length) deeds.push(tell`won ${some(won.map((k) => tell`${c.war(k.id)}`))}`);
    if (lost.length) deeds.push(tell`lost ${some(lost.map((k) => tell`${c.war(k.id)}`))}`);
    const mine = events.filter((e) => e.realm === r.id && e.year >= from && e.year <= last);
    const built = mine.filter((e) => e.kind === 'wonder built');
    if (built.length) deeds.push(tell`finished ${list(built.map((e) => tell`${c.work(e.work!)}`))}`);
    if (mine.some((e) => e.kind === 'law code')) deeds.push(tell`had the laws written down`);
    const turned = mine.find((e) => e.kind === 'conversion');
    if (turned) deeds.push(tell`took up ${c.faith(turned.faith!)}`);
    if (mine.some((e) => e.kind === 'empire proclaimed')) deeds.push(tell`was hailed as ${p.female ? 'empress' : 'emperor'}`);
    const sum: Rich[] = [];
    const length = last - from;
    if (deeds.length) sum.push(tell`In ${length < 2 ? 'that short time' : `${number(length)} years`} ${they} ${list(deeds)}.`);
    else if (length > 9) sum.push(tell`${upper(number(length))} years went by without a war worth naming, which is rarer than it sounds.`);
    if (x.gained > 0 || x.lost > 0) sum.push(tell`${where} ${x.gained > x.lost ? `grew by ${provinces(x.gained - x.lost)}` : x.gained < x.lost ? `shrank by ${provinces(x.lost - x.gained)}` : 'ended the reign the size it began it'}.`);
    const plots = mine.filter((e) => e.kind === 'attempt' && e.person === id).length;
    if (plots) sum.push(tell`${upper(number(plots))} ${plots === 1 ? 'attempt was' : 'attempts were'} made on ${their} life.`);
    const talk = mine.find((e) => e.kind === 'scandal');
    if (talk) sum.push(tell`There was talk, in ${talk.year}, and it was mostly true.`);
    const quarrel = mine.find((e) => e.kind === 'feud');
    if (quarrel) sum.push(tell`${upper(they)} did not speak to ${c.person(quarrel.rival!)} after ${quarrel.year}.`);
    return tell`${me} ${came} in ${from}${x.numeral > 1 ? `, the ${ORDINAL[x.numeral - 1] ?? 'latest'} of that name` : ''}. ${sum.flatMap((s, i): Rich => (i ? [' ', ...s] : s))}`;
  }

  function command(r: Realm | undefined): Rich {
    const fought = w.wars.flatMap((x) => x.battles).filter((b) => b.year <= year && (b.attackerCommander === id || b.defenderCommander === id));
    if (!fought.length || !r) return tell`${upper(they)} commanded the army of ${r ? c.land(r.id) : 'a forgotten court'}, in years when it had little to do.`;
    const won = fought.filter((b) => (b.attackerCommander === id) === b.attackerWon);
    const best = [...won].sort((a, b) => b.dead - a.dead)[0];
    const worst = fought.filter((b) => !won.includes(b)).sort((a, b) => b.dead - a.dead)[0];
    return tell`${upper(they)} led the armies of ${c.land(r.id)} in ${number(fought.length)} ${fought.length === 1 ? 'battle' : 'battles'} and won ${won.length === fought.length ? (won.length === 1 ? 'it' : 'all of them') : number(won.length)}.${best ? tell` The greatest was at ${c.place(best.province, best.year)} in ${best.year}, where ${count(best.dead)} died.` : ''}${worst ? tell` ${upper(they)} never got over ${c.place(worst.province, worst.year)}.` : ''}`;
  }

  // --- Endings
  if (dead) {
    const crisis = c.w.events.find((e) => e.kind === 'succession crisis' && e.year >= p.died && e.year <= p.died + 1 && roles.some((r) => r.kind === 'ruler' && r.realm === e.realm && r.to === p.died));
    say(tell`${upper(they)} ${p.death ?? 'died'} in ${p.died}, aged ${p.died - p.born}.${crisis ? tell` Within the year ${c.person(crisis.person!)} and ${c.person(crisis.rival!)} were at war over what ${they} left.` : ''}`);
    const named = w.works.filter((x) => x.kind === 'treasure' && x.maker === id && x.made <= year);
    const told = w.works.filter((x) => x.kind === 'book' && x.made <= year && x.made > p.died && [w.events[x.about].person, w.events[x.about].rival].includes(id));
    const line = descendants(c, p, year).filter((k) => k.roles.some((r) => r.kind === 'ruler' && r.from <= year && w.realms[r.realm].claimantOf < 0));
    const after: Rich[] = [];
    if (p.epithet) after.push([[`People came to say ${p.name} ${p.epithet}, though never to ${their} face.`, `History calls ${them} ${p.name} ${p.epithet}.`, `${upper(they)} is ${p.name} ${p.epithet} in all the books, and was called other things at the time.`, `It was the soldiers who first said ${p.name} ${p.epithet}.`][p.key % 4]]);
    if (named.length) after.push(tell`${c.work(named[0].id)} still carries ${their} name.`);
    if (told.length) after.push(tell`${c.person(told[0].maker)} put ${them} in ${c.work(told[0].id)}.`);
    if (line.length) after.push(line.length === 1 ? tell`One descendant of ${theirs} wore a crown: ${c.person(line[0].id, true)}.` : tell`${upper(number(line.length))} descendants of ${theirs} wore a crown, the last of them ${c.person(line[line.length - 1].id, true)}.`);
    if (after.length) say(after.flatMap((s, i): Rich => (i ? [' ', ...s] : s)));
  }
  return out;
}

const upper = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
