import type { Chronicle, Rich } from '../chronicle/chronicle.ts';
import { roman, tell } from '../chronicle/chronicle.ts';
import { faithSign, houseArms, realmArms, shield } from '../chronicle/heraldry.ts';
import { count, describe, number, provinces, sentence, subject, withArticle } from '../chronicle/prose.ts';
import { accountOf, battleOf, chaptersOf } from '../chronicle/battles.ts';
import { lifeOf } from '../chronicle/lives.ts';
import { townLife } from '../chronicle/town-life.ts';
import { portrait } from '../plans/portrait.ts';
import type { Concept } from '../lang/language.ts';
import { CELL_KM2 } from '../map/lenses.ts';
import { CRAFTS, has } from '../sim/crafts.ts';
import type { Change, ChangeKind, HistoryEvent, Person, Realm, Ref, War } from '../sim/types.ts';
import { SAMPLE } from '../sim/world.ts';
import { INKS } from '../util/inks.ts';
import type { App, Tab } from './app.ts';
import { areaChart } from './chart.ts';
import { h, svg } from './dom.ts';
import { sitePage, siteRow, threadsPage } from './stories.ts';
import { citySize, people } from './words.ts';

export type Content = (Node | string | null | undefined | false)[];

export interface Links {
  /** Show a place on the map. */
  find(ref: Ref): void;
  ages(year: number): string;
}

/** Turn text with links into nodes. Links to realms carry the realm's own colour. */
export function rich(app: App, text: Rich): Node[] {
  return text.map((s) => (typeof s === 'string' ? document.createTextNode(s) : link(app, s.ref, s.text)));
}

export function link(app: App, ref: Ref, text: string): HTMLElement {
  const w = app.world!;
  const ink = ref.kind === 'realm' ? INKS[w.realms[ref.id].color] : ref.kind === 'faith' ? INKS[w.faiths[ref.id].color] : ref.kind === 'culture' ? INKS[w.cultures[ref.id].color] : '';
  const open = (e: Event) => {
    e.preventDefault();
    e.stopPropagation();
    app.look(ref);
  };
  return h('a', { href: '#', class: ink ? 'inked' : '', style: ink ? `--ink-of:${ink}` : undefined, onclick: open }, text);
}

export function section(title: string, ...body: Content): HTMLElement {
  return h('section', null, h('h3', null, title), ...body);
}

export function facts(...rows: ([string, Content | Node | string] | null)[]): HTMLElement {
  return h('dl', { class: 'facts' }, rows.filter((r) => r !== null).map(([k, v]) => [h('dt', null, k), h('dd', null, Array.isArray(v) ? v : [v])]));
}

/** Sentences about events, each with its year. Choosing the year opens the event itself. */
export function annals(app: App, events: HistoryEvent[]): HTMLElement {
  const c = app.chronicle!;
  return h('ol', { class: 'annals' }, events.map((e) =>
    h('li', { class: `w${e.weight}` },
      h('a', { href: '#', class: 'year', title: 'Why this happened, and what came of it', onclick: (x: Event) => {
        x.preventDefault();
        app.look({ kind: 'event', id: e.id });
      } }, e.year),
      h('p', null, rich(app, describe(c, e))))));
}

export function more<T>(items: T[], first: number, render: (part: T[]) => Node, words: (left: number) => string): HTMLElement {
  const box = h('div', { class: 'more' });
  let shown = 0;
  const grow = (by: number) => {
    const part = items.slice(shown, shown + by);
    shown += part.length;
    box.querySelector(':scope > button')?.remove();
    if (part.length) box.append(render(part));
    if (shown < items.length) box.append(h('button', { class: 'plain', onclick: () => grow(Math.max(first, 40)) }, words(items.length - shown)));
  };
  grow(first);
  return box;
}

function realmRow(app: App, r: Realm, year: number, max: number): HTMLElement {
  const c = app.chronicle!;
  const pop = c.realmStat(r, r.popSamples, year);
  return h('li', null, h('a', { href: '#', class: 'row', onclick: (e: Event) => {
    e.preventDefault();
    app.look({ kind: 'realm', id: r.id });
  } }, svg(shield(realmArms(c.w, r), 22)), h('span', { class: 'row-name' }, c.realmName(r)), h('span', { class: 'row-bar' }, h('i', { style: `width:${Math.max(2, (pop / max) * 100)}%;background:${INKS[r.color]}` })), h('span', { class: 'row-value' }, people(pop))));
}

// --- Front pages --------------------------------------------------------------------------------

const DETAIL = ['Everything', 'Notable', 'Great events'] as const;
let detail = 2;

export function homePage(app: App, tab: Tab, links: Links): Content {
  const c = app.chronicle!;
  const { year } = app;
  const tabs: [Tab, string][] = [['now', 'This year'], ['chronicle', 'Chronicle'], ['threads', 'Loose ends'], ['index', 'Index']];
  const bar = h('nav', { class: 'tabs', 'aria-label': 'Front pages' }, tabs.map(([id, name]) => h('button', { 'aria-current': id === tab ? 'page' : undefined, onclick: () => app.home(id) }, name)));
  const body = tab === 'now' ? nowPage(app, c, year, links) : tab === 'chronicle' ? chroniclePage(app, c, year) : tab === 'threads' ? threadsPage(app, c, year) : indexPage(app, c, year);
  return [bar, ...body];
}

function nowPage(app: App, c: Chronicle, year: number, links: Links): Content {
  const { w } = c;
  const realms = c.realmsAt(year);
  let total = 0;
  let free = 0;
  let city = 0;
  for (let p = 0; p < w.n; p++) {
    const v = c.popAt(p, year);
    total += v;
    if (c.ownerAt(p, year) < 0) free += v;
    if (c.cityAt(p, year) > c.cityAt(city, year)) city = p;
  }
  const wars = c.warsAt(year);
  const recent = w.events.filter((e) => e.year <= year && e.year > year - 12 && e.weight >= 2).reverse();
  const max = realms.length ? c.realmStat(realms[0], realms[0].popSamples, year) : 1;
  const opening: Rich = realms.length
    ? tell`${sentence([number(realms.length)])} ${realms.length === 1 ? 'realm holds' : 'realms hold'} land in the world, and ${people(total)} people live in it${free > total * 0.02 ? tell`, ${free > total * 0.85 ? 'most' : `${Math.round((free / total) * 100)}%`} of them beyond any crown` : ''}. ${c.cityAt(city, year) > 3000 ? tell`The largest city is ${c.place(city, year)}, with ${people(c.cityAt(city, year))} inhabitants.` : 'There are no cities yet.'}`
    : tell`${people(total)} people live here, in villages and camps. Nobody rules more than a valley.`;
  return [
    h('header', { class: 'page-head' }, h('h2', null, `Year ${year}`), links.ages(year) && h('p', { class: 'age' }, links.ages(year))),
    h('p', { class: 'lede' }, rich(app, opening)),
    realms.length > 0 && section(realms.length > 8 ? 'Greatest realms' : 'Realms', h('ul', { class: 'rows' }, realms.slice(0, 8).map((r) => realmRow(app, r, year, max))), realms.length > 8 && h('button', { class: 'plain', onclick: () => app.home('index') }, `All ${realms.length} realms`)),
    wars.length > 0 && section('At war', h('ul', { class: 'wars' }, wars.map((x) => h('li', null, rich(app, sentence(warLine(c, x))))))),
    recent.length > 0 && section('Of late', annals(app, recent.slice(0, 12))),
  ];
}

function warLine(c: Chronicle, x: War): Rich {
  const side = (ids: number[]): Rich => (ids.length === 1 ? tell`${c.land(ids[0])}` : tell`${c.land(ids[0])} and ${number(ids.length - 1)} ${ids.length === 2 ? 'ally' : 'allies'}`);
  return tell`${c.war(x.id)}: ${side(x.attackers)} against ${side(x.defenders)}, since ${x.start}.`;
}

function chroniclePage(app: App, c: Chronicle, year: number): Content {
  const least = detail + 1;
  const events = c.w.events.filter((e) => e.year <= year && e.weight >= (least === 3 ? 4 : least));
  events.reverse();
  return [
    h('div', { class: 'choice', role: 'group', 'aria-label': 'How much to show' }, DETAIL.map((name, i) => h('button', { 'aria-pressed': i === detail ? 'true' : 'false', onclick: () => {
      detail = i;
      app.touch('page');
    } }, name)).reverse()),
    events.length ? more(events, 40, (part) => annals(app, part), (n) => `Earlier (${n.toLocaleString('en')} more)`) : h('p', { class: 'quiet' }, `Nothing on this scale had happened by year ${year}.`),
  ];
}

function indexPage(app: App, c: Chronicle, year: number): Content {
  const { w } = c;
  const realms = c.realmsAt(year);
  const max = realms.length ? c.realmStat(realms[0], realms[0].popSamples, year) : 1;
  const cities = w.land.map((q) => q.id).filter((p) => c.cityAt(p, year) > 4000).sort((a, b) => c.cityAt(b, year) - c.cityAt(a, year));
  const folk = w.cultures.filter((k) => k.born <= year).map((k) => ({ k, n: c.spread('culture', k.id, year).length })).filter((x) => x.n).sort((a, b) => b.n - a.n);
  const faiths = w.faiths.filter((f) => f.kind !== 'folk' && f.born <= year).map((f) => ({ f, n: c.spread('faith', f.id, year).length })).sort((a, b) => b.n - a.n);
  const wars = w.wars.filter((x) => x.start <= year && x.dead > 20000).sort((a, b) => b.dead - a.dead);
  const works = w.works.filter((x) => x.made <= year);
  const fold = (title: string, n: number, body: () => Node, open = false) => {
    if (!n) return null;
    const d = h('details', { open }, h('summary', null, title, h('span', null, n)));
    const fill = () => d.childElementCount === 1 && d.append(body());
    if (open) fill();
    d.addEventListener('toggle', fill);
    return d;
  };
  const line = (ref: Ref, name: string, value: string) => h('li', null, link(app, ref, name), h('span', null, value));
  return [
    fold('Realms', realms.length, () => h('ul', { class: 'rows' }, realms.map((r) => realmRow(app, r, year, max))), true),
    fold('Cities', cities.length, () => h('ul', { class: 'lines' }, cities.slice(0, 80).map((p) => line({ kind: 'province', id: p }, c.place(p, year).text, people(c.cityAt(p, year)))))),
    fold('Peoples', folk.length, () => h('ul', { class: 'lines' }, folk.map(({ k, n }) => line({ kind: 'culture', id: k.id }, c.culture(k.id).text.replace(/^the /, ''), provinces(n))))),
    fold('Faiths', faiths.length, () => h('ul', { class: 'lines' }, faiths.map(({ f, n }) => line({ kind: 'faith', id: f.id }, sentence([c.faith(f.id).text])[0] as string, n ? provinces(n) : 'no followers left')))),
    fold('Deadliest wars', wars.length, () => h('ul', { class: 'lines' }, wars.slice(0, 40).map((x) => line({ kind: 'war', id: x.id }, sentence([c.war(x.id).text])[0] as string, `${count(x.dead)} dead`)))),
    ...(['wonder', 'treasure', 'book'] as const).map((kind) => {
      const list = works.filter((x) => x.kind === kind);
      return fold({ wonder: 'Wonders', treasure: 'Treasures', book: 'Books' }[kind], list.length, () => h('ul', { class: 'lines' }, list.map((x) => line({ kind: 'work', id: x.id }, sentence([c.work(x.id).text])[0] as string, `made ${x.made}`))));
    }),
    fold('Ruins and tombs', c.sites.filter((x) => x.year <= year).length, () => h('ul', { class: 'lines' }, c.sites.filter((x) => x.year <= year).reverse().map((x) => siteRow(app, c, x)))),
    fold('Fallen realms', w.realms.filter((r) => r.claimantOf < 0 && r.ended >= 0 && r.ended <= year && r.ended - r.founded > 25).length, () =>
      h('ul', { class: 'lines' }, w.realms.filter((r) => r.claimantOf < 0 && r.ended >= 0 && r.ended <= year && r.ended - r.founded > 25).map((r) => line({ kind: 'realm', id: r.id }, c.realmName(r), `${r.founded}–${r.ended}`)))),
  ];
}

// --- Entities -----------------------------------------------------------------------------------

export function refPage(app: App, ref: Ref, links: Links): Content {
  const c = app.chronicle!;
  switch (ref.kind) {
    case 'realm': return realmPage(app, c, c.w.realms[ref.id]);
    case 'province': return provincePage(app, c, ref.id);
    case 'person': return personPage(app, c, c.w.people[ref.id]);
    case 'house': return housePage(app, c, ref.id);
    case 'culture': return culturePage(app, c, ref.id);
    case 'faith': return faithPage(app, c, ref.id);
    case 'war': return warPage(app, c, ref.id, links);
    case 'work': return workPage(app, c, ref.id);
    case 'plague': return plaguePage(app, c, ref.id);
    case 'site': return sitePage(app, c, c.sites[ref.id]);
    case 'event': return eventPage(app, c, c.w.events[ref.id], links);
    default: return [];
  }
}

export function head(title: string, under: Rich | string, app: App, mark?: HTMLElement): HTMLElement {
  return h('header', { class: 'page-head' }, mark, h('div', null, h('h2', null, title), h('p', { class: 'age' }, typeof under === 'string' ? under : rich(app, under))));
}

export const upper = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** Offer to visit a time when this thing existed, if the viewed year is not one. */
export function elsewhen(app: App, from: number, to: number, before: string, after: string): Node | null {
  const { year } = app;
  if (year < from) return h('p', { class: 'elsewhen' }, `${before} `, h('button', { class: 'plain', onclick: () => app.setYear(from) }, `Go to year ${from}`));
  if (to >= 0 && year >= to) return h('p', { class: 'elsewhen' }, `${after} `, h('button', { class: 'plain', onclick: () => app.setYear(Math.max(from, to - 1)) }, `Go to year ${Math.max(from, to - 1)}`));
  return null;
}

function realmPage(app: App, c: Chronicle, r: Realm): Content {
  const { w } = c;
  const { year } = app;
  const at = Math.max(r.founded, Math.min(year, r.ended >= 0 ? r.ended - 1 : year));
  const here = c.lives(r, year);
  const reign = c.reignAt(r, at);
  const mine = c.provincesOf(r, at);
  const arms = realmArms(w, r);
  const state = c.realmStat(r, r.stabilitySamples, at);
  const mood = state > 68 ? 'secure' : state > 50 ? 'steady' : state > 34 ? 'uneasy' : state > 18 ? 'troubled' : 'coming apart';
  const allies = w.alliances.filter((x) => (x.a === r.id || x.b === r.id) && x.from <= at && (x.to < 0 || x.to > at)).map((x) => (x.a === r.id ? x.b : x.a));
  const wars = c.warsAt(at).filter((x) => x.attackers.includes(r.id) || x.defenders.includes(r.id));
  const events = c.eventsOf({ kind: 'realm', id: r.id }).filter((e) => e.weight >= 2 && e.year <= year);
  const known = CRAFTS.filter((_, i) => has(r.crafts, i));
  const life = r.ended >= 0 ? tell`${r.founded} to ${r.ended}${r.heir >= 0 ? tell`, then part of ${c.land(r.heir)}` : ''}` : tell`Founded in ${r.founded}`;
  return [
    head(upper(c.realm(r.id, at).text), r.claimantOf >= 0 ? tell`One side of a civil war in ${c.land(r.claimantOf)}, ${r.founded}` : life, app, svg(shield(arms, 62))),
    elsewhen(app, r.founded, r.ended, `In year ${year} this realm did not exist yet.`, `By year ${year} this realm was gone.`),
    facts(
      reign ? ['Ruler', rich(app, tell`${c.sovereign(reign.person, r.id, at)}, since ${reign.from}`)] : null,
      ['Capital', rich(app, tell`${c.place(c.capitalAt(r, at), at)}`)],
      ['People', `${people(c.realmStat(r, r.popSamples, at))} in ${provinces(mine.length)}`],
      ['Tongue', rich(app, tell`${c.culture(r.culture)}`)],
      ['Faith', rich(app, tell`${c.faith(c.faithAt(r, at))}`)],
      ['Army', `${people(c.realmStat(r, r.strengthSamples, at))} at full call`],
      ['State', `${upper(mood)} (${state} of 100)`],
      allies.length ? ['Allies', rich(app, list(allies.map((x) => tell`${c.land(x)}`)))] : null,
      wars.length ? ['At war', rich(app, list(wars.map((x) => tell`${c.war(x.id)}`)))] : null,
    ),
    areaChart(r.popSamples, { label: 'People', start: r.since * SAMPLE, step: SAMPLE, color: INKS[r.color], year, format: people, onPick: (y) => app.setYear(y) }),
    here && whatIf(app, c, { realm: r }),
    r.claimantOf < 0 && h('div', { class: 'faces' }, r.reigns.filter((x) => x.from <= year).slice(-5).map((x) => h('figure', null, face(app, c, x.person, Math.min(year, x.to < 0 ? year : x.to), 56), h('figcaption', null, String(x.from))))),
    r.claimantOf < 0 && section('Rulers', reignList(app, c, r, year)),
    events.length > 0 && section('History', more(events.reverse(), 14, (part) => annals(app, part), (n) => `Earlier (${n} more)`)),
    section('Arms', h('p', { class: 'blazon' }, `${arms.blazon}.`)),
    known.length > 0 && section(r.ended >= 0 ? 'Had learned' : 'Has learned', h('p', { class: 'prose' }, `${upper(known.map((k) => k.name).join(', '))}.`)),
  ];
}

function reignList(app: App, c: Chronicle, r: Realm, year: number): HTMLElement {
  const reigns = r.reigns.filter((x) => x.from <= year).reverse();
  return more(reigns, 7, (part) => h('ol', { class: 'reigns' }, part.map((x) => {
    const p = c.w.people[x.person];
    const now = x.to < 0 || x.to > year;
    const name = c.person(p.id, true);
    return h('li', { class: now ? 'now' : '' }, h('span', { class: 'years' }, `${x.from}–${now ? '' : x.to}`), h('span', null, link(app, name.ref, name.text), p.house >= 0 && [' ', h('small', null, c.w.houses[p.house].name)]), h('span', { class: 'how' }, x.how === 'inheritance' ? '' : { founding: 'founder', election: 'elected', usurpation: 'seized power', 'new house': 'new house', union: 'by union', restoration: 'restored' }[x.how as string]));
  })), (n) => `Earlier rulers (${n} more)`);
}

export function list(items: Rich[]): Rich {
  return items.flatMap((x, i): Rich => (i === 0 ? x : [i === items.length - 1 ? ' and ' : ', ', ...x]));
}

/** Life in a town, read beside its plan. */
function townPage(app: App, c: Chronicle, p: number): Content {
  const { year } = app;
  const life = townLife(c, p, year);
  const owner = c.ownerAt(p, year);
  const size = c.cityAt(p, year);
  return [
    head(c.place(p, year).text, owner < 0 ? tell`${citySize(size)} beyond any crown, in ${year}` : tell`${citySize(size)} in ${c.land(owner)}, in ${year}`, app),
    ...life.story.map((x, i) => h('p', { class: i ? 'prose' : 'lede' }, rich(app, x))),
    section('Being said in the street', ...life.talk.map((x) => h('p', { class: 'prose' }, rich(app, x)))),
    section('On the plan', h('ol', { class: 'rooms' }, life.buildings.map((b, i) =>
      h('li', { id: `room-${i}`, onmouseenter: () => app.onRoom(i), onmouseleave: () => app.onRoom(-1) }, h('b', null, i + 1), h('p', null, h('strong', null, `${b.name}. `), rich(app, b.text))))), app.planNotes.length > 0 && h('p', { class: 'hint' }, app.planNotes.join(' '))),
    section('Who lives here', h('ul', { class: 'folk' }, life.folk.map((f) => h('li', null, f.person >= 0 && face(app, c, f.person, year, 44), h('p', null, h('strong', null, rich(app, f.name), `, ${f.role.charAt(0).toLowerCase()}${f.role.slice(1)}. `), rich(app, f.text)))))),
    section('In the market', h('table', { class: 'market' }, h('tbody', null, life.market.map((g) => h('tr', null, h('th', { scope: 'row' }, g.name), h('td', null, rich(app, g.from), g.note && h('small', null, g.note)), h('td', { class: g.price }, g.price)))))),
    life.guilds.length > 0 && section('Guilds', h('ul', { class: 'folk' }, life.guilds.map((g) => h('li', null, h('p', null, h('strong', null, `${g.name}. `), rich(app, g.text)))))),
    section('Quarters', h('ul', { class: 'folk' }, life.quarters.map((x) => h('li', null, h('p', null, h('strong', null, `${x.name}. `), rich(app, x.text)))))),
    section('Streets', h('ul', { class: 'folk' }, life.lanes.map((x) => h('li', null, h('p', null, h('strong', null, `${x.name}. `), rich(app, x.text)))))),
  ];
}

/** A small likeness that leads to the person's page. */
function face(app: App, c: Chronicle, id: number, year: number, size: number): HTMLElement {
  return h('button', { class: 'face', 'aria-label': c.person(id).text, onclick: () => app.look({ kind: 'person', id }) }, svg(portrait(c, id, year, size)));
}

function provincePage(app: App, c: Chronicle, p: number): Content {
  if (app.plate?.kind === 'town') return townPage(app, c, p);
  const { w } = c;
  const { year } = app;
  const q = w.land[p];
  const owner = c.ownerAt(p, year);
  const holder = w.occupierLog.at(p, year);
  const names = w.placeNames[p].filter((n) => n.from <= year);
  const now = names[names.length - 1];
  const spans = w.ownerLog.spans(p).filter(([y]) => y <= year);
  const events = c.eventsOf({ kind: 'province', id: p }).filter((e) => e.year <= year && e.kind !== 'ruler crowned');
  const works = w.works.filter((x) => x.province === p && x.made <= year && x.kind !== 'treasure');
  const city = c.cityAt(p, year);
  const size = citySize(city);
  const under = c.sites.filter((x) => x.province === p && x.year <= year);
  const setting = q.coastal ? (q.harbour > 0.45 ? 'on a sheltered harbour' : 'on the coast') : q.river >= 0 ? 'on a river' : q.rugged > 0.45 ? 'in the hills' : 'inland';
  const river = q.river >= 0 && w.geo.rivers[q.river].feature >= 0 ? c.featureName(w.geo.rivers[q.river].feature) : '';
  const series = w.citySamples.map((s) => s[p]);
  const renamed = c.aliases.has(`province:${p}`);
  return [
    head(c.place(p, year).text, owner < 0 ? tell`${size} beyond any crown` : c.capitalAt(w.realms[owner], year) === p ? tell`Capital of ${c.land(owner)}` : tell`${size} in ${c.land(owner)}`, app),
    !renamed && now.gloss && h('p', { class: 'gloss' }, `“${upper(now.gloss)}” in the tongue of the ${w.cultures[now.culture].name}.`),
    holder >= 0 && h('p', { class: 'elsewhen' }, rich(app, tell`Occupied by ${c.land(holder)}.`)),
    facts(
      ['Lies', `${upper(setting)}${river && setting === 'on a river' ? `, the ${river}` : ''}, in ${{ 'temperate forest': 'forest', ice: 'the ice' }[q.biome as string] ?? q.biome} country`],
      ['City', `${people(city)} people`],
      ['Province', `${people(c.popAt(p, year))} people, ${Math.max(1, Math.round(c.popAt(p, year) / (q.area * CELL_KM2)))} to the square kilometre`],
      ['Known for', q.resource],
      ['Climate', `${Math.round(q.temp)} °C on average, ${(Math.round(q.rain / 50) * 50).toLocaleString('en')} mm of rain`],
      ['Tongue', rich(app, tell`${c.culture(w.cultureLog.at(p, year))}`)],
      ['Faith', rich(app, tell`${c.faith(w.faithLog.at(p, year))}`)],
    ),
    areaChart(series, { label: 'City', start: 0, step: SAMPLE, color: owner >= 0 ? INKS[w.realms[owner].color] : '#b9cbd2', year, format: people, onPick: (y) => app.setYear(y) }),
    whatIf(app, c, { province: p }),
    section('Who has held it', h('div', { class: 'spans', role: 'img', 'aria-label': 'Rulers of this place over time' }, spans.map(([from, o], i) => {
      const to = i + 1 < spans.length ? spans[i + 1][0] : Math.max(year, from + 1);
      return h('i', { style: `flex:${to - from};background:${o >= 0 ? INKS[w.realms[o].color] : '#dce7ea'}`, title: `${o >= 0 ? c.realmName(w.realms[o]) : 'Free'}, ${from}–${to}` });
    })), more([...spans].reverse(), 6, (part) => h('ul', { class: 'lines' }, part.map(([from, o]) => h('li', null, h('span', { class: 'since' }, `from ${from}`), o >= 0 ? link(app, { kind: 'realm', id: o }, c.realmName(w.realms[o])) : 'Nobody'))), (n) => `Earlier (${n} more)`)),
    names.length > 1 && section('Former names', h('ul', { class: 'lines' }, names.slice(0, -1).map((n, i) => h('li', null, h('span', { class: 'since' }, `until ${names[i + 1].from}`), n.text)))),
    under.length > 0 && section('Underground', h('ul', { class: 'lines' }, under.map((x) => siteRow(app, c, x)))),
    works.length > 0 && section('Made here', h('ul', { class: 'lines' }, works.map((x) => h('li', null, link(app, { kind: 'work', id: x.id }, sentence([c.work(x.id).text])[0] as string), h('span', null, x.lost >= 0 && x.lost <= year ? `${x.made}–${x.lost}` : x.made))))),
    events.length > 0 && section('History', more(events.reverse(), 14, (part) => annals(app, part), (n) => `Earlier (${n} more)`)),
  ];
}

function personPage(app: App, c: Chronicle, p: Person): Content {
  const { w } = c;
  const { year } = app;
  const name = c.person(p.id, true);
  const born = Math.max(0, p.born);
  const dead = p.died >= 0 && p.died <= year;
  const age = (dead ? p.died : year) - p.born;
  const they = p.female ? 'She' : 'He';
  const roles = p.roles.filter((x) => x.from <= year).map((x): Rich => {
    const where = x.realm >= 0 ? c.land(x.realm) : undefined;
    const until = x.to >= 0 && x.to <= year ? `from ${x.from} to ${x.to}` : `since ${x.from}`;
    switch (x.kind) {
      case 'ruler': return w.realms[x.realm].claimantOf >= 0 ? tell`Fought for the throne of ${c.land(w.realms[x.realm].claimantOf)} in ${x.from}` : tell`${c.rulerStyle(w.realms[x.realm], p, x.from)} of ${where}${(x.numeral ?? 1) > 1 ? `, ${roman(x.numeral!)} of that name` : ''}, ${until}`;
      case 'consort': return tell`Consort in ${where}, ${until}`;
      case 'commander': return tell`General of ${where}, ${until}`;
      case 'prophet': return tell`Prophet, ${until}`;
      case 'scholar': return tell`Writer at the court of ${where}`;
      case 'inventor': return tell`Maker, of ${where}`;
      case 'explorer': return tell`Captain and explorer, of ${where}`;
      case 'claimant': return tell`Claimant to ${where}, ${until}`;
    }
  });
  const relation = (title: string, ids: number[]) => (ids.length ? ([title, rich(app, list(ids.map((i) => tell`${c.person(i, true)} (${Math.max(0, w.people[i].born)}–${w.people[i].died >= 0 && w.people[i].died <= year ? w.people[i].died : ''})`)))] as [string, Node[]]) : null);
  const parents = [p.father, p.mother].filter((i) => i >= 0);
  const siblings = parents.length ? w.people[parents[0]].children.filter((i) => i !== p.id && w.people[i].born <= year) : [];
  const kin = [
    ...parents.map((id) => ({ id, as: w.people[id].female ? 'Mother' : 'Father' })),
    ...p.spouses.map((id) => ({ id, as: w.people[id].female ? 'Wife' : 'Husband' })),
    ...p.children.map((id) => ({ id, as: w.people[id].female ? 'Daughter' : 'Son' })),
  ].filter((k) => w.people[k.id].born <= year).slice(0, 10);
  // Their temper already names the strongest gift or lack, so list only the others.
  const named: Record<string, string> = { warlike: 'war', timid: 'war', shrewd: 'ruling', careless: 'ruling', beloved: 'winning hearts', cold: 'winning hearts' };
  const talents = ([['war', p.war], ['ruling', p.rule], ['winning hearts', p.charm]] as const).filter(([k]) => named[p.temper] !== k);
  const gifts = talents.filter(([, v]) => v > 7).map(([k]) => k);
  const lacks = talents.filter(([, v]) => v < 3).map(([k]) => k);
  const nature = `${upper(p.temper)} by nature${gifts.length ? `, with a gift for ${gifts.join(' and ')}` : ''}${lacks.length ? `${gifts.length ? ' but' : ', with'} no talent for ${lacks.join(' or ')}` : ''}.`;
  const events = c.eventsOf({ kind: 'person', id: p.id }).filter((e) => e.year <= year && e.kind !== 'ruler crowned');
  return [
    head(name.text, `${born}–${dead ? p.died : ''}`, app, year >= p.born ? svg(portrait(c, p.id, year, 84)) : undefined),
    year < p.born ? elsewhen(app, born, -1, `${name.text} was not born yet in year ${year}.`, '') : h('p', { class: 'prose' }, dead ? `${they} died aged ${age}. ` : `${they} is ${age} years old. `, nature),
    p.conqueror && year >= p.born + 16 && h('p', { class: 'prose' }, 'One of the few born with the will and the talent to overturn the world.'),
    roles.length > 0 && h('ul', { class: 'lines loose' }, roles.map((r) => h('li', null, h('span', { class: 'free' }, rich(app, r))))),
    year >= p.born && section('Life', ...lifeOf(c, p.id, year).map((x) => h('p', { class: 'prose' }, rich(app, x)))),
    h('div', { class: 'kin' }, facts(
      p.house >= 0 ? ['House', [svg(shield(houseArms(w, w.houses[p.house]), 18), 'inline'), ' ', ...rich(app, tell`${c.house(p.house)}`)]] : null,
      ['People', rich(app, tell`${c.culture(p.culture)}`)],
      ['Faith', rich(app, tell`${c.faith(p.faith)}`)],
      relation('Parents', parents),
      relation('Married', p.spouses.filter((i) => w.people[i].born <= year)),
      relation('Children', p.children.filter((i) => w.people[i].born <= year)),
      relation('Siblings', siblings),
    )),
    kin.length > 0 && h('div', { class: 'faces' }, kin.map((k) => h('figure', null, face(app, c, k.id, year, 56), h('figcaption', null, k.as)))),
    events.length > 0 && section('Deeds', more(events, 16, (part) => annals(app, part), (n) => `Later (${n} more)`)),
  ];
}

function housePage(app: App, c: Chronicle, id: number): Content {
  const { w } = c;
  const x = w.houses[id];
  const arms = houseArms(w, x);
  const { year } = app;
  const crowned = new Map<number, [number, number]>();
  for (const r of w.realms) for (const reign of r.reigns) if (reign.from <= year && w.people[reign.person].house === id && r.claimantOf < 0) crowned.set(r.id, [Math.min(crowned.get(r.id)?.[0] ?? 1e9, reign.from), (crowned.get(r.id)?.[1] ?? 0) + 1]);
  const members = w.people.filter((p) => p.house === id && p.born <= year);
  const living = members.filter((p) => p.died < 0 || p.died > year);
  return [
    head(upper(c.house(id).text), tell`Risen in ${x.founded} at ${c.place(x.seat, x.founded)}`, app, svg(shield(arms, 62))),
    h('p', { class: 'blazon' }, `${arms.blazon}.`),
    h('p', { class: 'prose' }, rich(app, living.length ? tell`${sentence([number(living.length)])} of the house ${living.length === 1 ? 'is' : 'are'} known to be living in ${year}.` : tell`No one of the house is known to be living in ${year}.`)),
    crowned.size > 0 && section('Thrones', h('ul', { class: 'lines' }, [...crowned].map(([r, [from, n]]) => h('li', null, link(app, { kind: 'realm', id: r }, c.realmName(w.realms[r])), h('span', null, `${number(n)} ${n === 1 ? 'ruler' : 'rulers'}, first in ${from}`))))),
    section('Members', more(members, 24, (part) => h('ul', { class: 'lines' }, part.map((p) => h('li', null, link(app, { kind: 'person', id: p.id }, c.person(p.id, true).text), h('span', null, `${Math.max(0, p.born)}–${p.died >= 0 && p.died <= year ? p.died : ''}`)))), (n) => `${n} more`)),
  ];
}

const SAMPLES: Concept[] = ['river', 'sea', 'mountain', 'forest', 'king', 'god', 'fort', 'harbour', 'sun', 'moon', 'horse', 'wolf', 'iron', 'salt', 'winter', 'star'];

function culturePage(app: App, c: Chronicle, id: number): Content {
  const { w } = c;
  const k = w.cultures[id];
  const { year } = app;
  const homes = c.spread('culture', id, year);
  const parent = k.parent >= 0 ? w.cultures[k.parent] : undefined;
  const kin = w.cultures.filter((x) => x.id !== id && x.language.family === k.language.family && x.born <= year);
  const realms = c.realmsAt(year).filter((r) => r.culture === id);
  const events = c.eventsOf({ kind: 'culture', id }).filter((e) => e.weight >= 2 && e.year <= year);
  const customs: Record<string, string> = { martial: 'a warrior people', mercantile: 'born traders', seafaring: 'at home on the water', devout: 'strict in their devotions', scholarly: 'lovers of learning', pastoral: 'herders and riders', stoic: 'patient in hardship', proud: 'slow to take on foreign ways' };
  return [
    head(upper(c.culture(id).text), homes.length ? `${upper(provinces(homes.length))} in ${year}` : `Gone by ${year}`, app, h('span', { class: 'swatch', style: `background:${INKS[k.color]}` })),
    h('p', { class: 'prose' }, rich(app, tell`They are ${customs[k.traits[0]]} and ${customs[k.traits[1]]}. ${k.law === 'sons' ? 'Sons inherit before daughters.' : 'The eldest child inherits, son or daughter.'} Their oldest home is ${c.place(k.hearth, year)}.`)),
    section('Their tongue', parent && h('p', { class: 'prose' }, rich(app, tell`Descended from that of ${c.culture(parent.id)}${k.born > 0 ? ` and distinct since ${k.born}` : ''}.`)),
      h('table', { class: 'words' }, h('tbody', null, SAMPLES.reduce<Concept[][]>((rows, x, i) => (i % 2 ? rows[rows.length - 1].push(x) : rows.push([x]), rows), []).map((pair) => h('tr', null, pair.map((x) => [h('td', null, x), h('td', { class: 'word' }, k.language.words.get(x) ?? '', parent && parent.language.words.get(x) !== k.language.words.get(x) && h('small', null, ` < ${parent.language.words.get(x)}`))])))))),
    kin.length > 0 && section('Related peoples', h('p', { class: 'prose' }, rich(app, list(kin.map((x) => tell`${c.culture(x.id)}`))), '.')),
    realms.length > 0 && section('Their realms', h('ul', { class: 'rows' }, realms.slice(0, 10).map((r) => realmRow(app, r, year, c.realmStat(realms[0], realms[0].popSamples, year))))),
    events.length > 0 && section('History', annals(app, events.reverse().slice(0, 16))),
  ];
}

function faithPage(app: App, c: Chronicle, id: number): Content {
  const { w } = c;
  const f = w.faiths[id];
  const { year } = app;
  const homes = c.spread('faith', id, year);
  let souls = 0;
  for (const p of homes) souls += c.popAt(p, year);
  const children = w.faiths.filter((x) => x.parent === id && x.kind !== 'folk' && x.born <= year);
  const realms = c.realmsAt(year).filter((r) => c.faithAt(r, year) === id);
  const series = w.popSamples.map((s, i) => {
    let sum = 0;
    for (let p = 0; p < w.n; p++) if (w.faithLog.at(p, i * SAMPLE) === id) sum += s[p];
    return sum;
  });
  const events = c.eventsOf({ kind: 'faith', id }).filter((e) => e.year <= year);
  const nature: Record<string, string> = { folk: `The customs of the ${f.name.replace(/ rites$/, '')} people, older than memory. They honour ${f.deity}.`, sun: 'A faith of light and sworn oaths.', 'one god': `A faith of one god, ${f.deity}.`, 'two powers': 'A faith of two powers, forever in balance.', ancestors: 'A faith of the honoured dead.', path: 'A way of life rather than a worship.', mysteries: 'A faith of secrets, told only to the initiated.', covenant: 'A faith of law and shared promise.' };
  return [
    head(upper(c.faith(id).text), f.kind === 'folk' ? 'Folk religion' : tell`Since ${f.born}`, app, svg(faithSign(f.kind, INKS[f.color], 56))),
    elsewhen(app, f.born, -1, `No one had heard of it in year ${year}.`, ''),
    h('p', { class: 'prose' }, nature[f.kind]),
    f.tenet && h('blockquote', null, f.tenet),
    facts(
      f.founder >= 0 ? ['Prophet', rich(app, tell`${c.person(f.founder)}`)] : null,
      f.kind !== 'folk' ? ['Holy city', rich(app, tell`${c.place(f.holy, year)}${c.ownerAt(f.holy, year) >= 0 ? tell`, in ${c.land(c.ownerAt(f.holy, year))}` : ''}`)] : null,
      ['Followers', homes.length ? `${people(souls)} in ${provinces(homes.length)}` : 'None left'],
      f.parent >= 0 ? ['Broke from', rich(app, tell`${c.faith(f.parent)}`)] : null,
      children.length ? ['Offshoots', rich(app, list(children.map((x) => tell`${c.faith(x.id)}`)))] : null,
      realms.length ? ['Kept by', rich(app, list(realms.slice(0, 12).map((r) => tell`${c.land(r.id)}`)))] : null,
    ),
    areaChart(series, { label: 'Followers', start: 0, step: SAMPLE, color: INKS[f.color], year, format: people, onPick: (y) => app.setYear(y) }),
    events.length > 0 && section('History', more(events.reverse(), 14, (part) => annals(app, part), (n) => `Earlier (${n} more)`)),
  ];
}

function warPage(app: App, c: Chronicle, id: number, links: Links): Content {
  const { w } = c;
  const x = w.wars[id];
  const { year } = app;
  const over = x.end >= 0 && x.end <= year;
  const events = c.eventsOf({ kind: 'war', id }).filter((e) => e.year <= year && e.id !== x.cause && e.id !== x.peace);
  const chapters = chaptersOf(c, x, year);
  const side = (ids: number[], won: boolean) => h('div', { class: 'side' }, h('ul', null, ids.map((r) => h('li', null, svg(shield(realmArms(w, w.realms[r]), 26)), link(app, { kind: 'realm', id: r }, c.realmName(w.realms[r]))))), over && won && h('b', null, 'Won'));
  return [
    head(upper(c.war(id).text), over ? `${x.start}–${x.end}` : `Since ${x.start}`, app),
    elsewhen(app, x.start, -1, `In year ${year} this war had not begun.`, ''),
    h('div', { class: 'sides' }, side(x.attackers, x.outcome === 'attackers'), h('span', null, 'against'), side(x.defenders, x.outcome === 'defenders')),
    facts(['Dead', count(x.dead)], ['Fought', `${number(x.battles.length)} ${x.battles.length === 1 ? 'engagement' : 'engagements'}`], x.ceded.length && over ? ['Changed hands', rich(app, list(x.ceded.slice(0, 14).map((p) => tell`${c.place(p, x.end)}`)))] : null),
    chapters.length > 0 && h('section', { class: 'chapters' }, h('h3', null, 'How it went'), h('ol', null, chapters.map((k) => h('li', { class: k.year === year ? 'now' : '' },
      h('h4', null, h('button', { class: 'plain', title: `Show the map in ${k.year}`, onclick: () => {
        app.setYear(k.year);
        if (k.province >= 0) links.find({ kind: 'province', id: k.province });
      } }, `${k.year}`), ` ${k.title}`),
      h('p', null, rich(app, k.text)),
      battleOf(c, w.events[k.event]) && h('button', { class: 'plain', onclick: () => {
        app.look({ kind: 'event', id: k.event });
        app.setPlate({ kind: 'battle', event: k.event });
      } }, w.events[k.event].kind === 'siege' ? 'Plan of the siege' : 'Plan of the battle')))),
      !over && year >= x.start && h('p', { class: 'quiet' }, 'It is not over.')),
    events.length > 0 && h('details', null, h('summary', null, 'Everything on record', h('span', null, events.length)), annals(app, events)),
    x.cause >= 0 && whyLink(app, x.cause),
  ];
}

const whyLink = (app: App, event: number): HTMLElement => h('button', { class: 'plain', onclick: () => app.look({ kind: 'event', id: event }) }, 'Why it began, and what came of it');

function workPage(app: App, c: Chronicle, id: number): Content {
  const { w } = c;
  const x = w.works[id];
  const { year } = app;
  const about = x.about >= 0 ? w.events[x.about] : undefined;
  const lost = x.lost >= 0 && x.lost <= year;
  const line = x.kind === 'book' ? tell`${upper(withArticle(x.form))} by ${c.person(x.maker)} of ${c.place(x.province, x.made)}, written in ${x.made}.` : x.kind === 'wonder' ? tell`Built at ${c.place(x.province, x.made)} under ${c.person(x.maker, true)} of ${c.land(x.realm)}, and finished in ${x.made}.${lost ? ` Destroyed in ${x.lost}.` : ''}` : tell`Made for ${c.person(x.maker, true)} at ${c.place(w.realms[x.holders[0].realm].capital, x.made)} in ${x.made}.`;
  const holders = x.holders.filter((k) => k.from <= year);
  const events = c.eventsOf({ kind: 'work', id }).filter((e) => e.year <= year);
  return [
    head(upper(c.work(id).text), { book: upper(withArticle(x.form)), wonder: 'A wonder of the world', treasure: 'A treasure' }[x.kind], app),
    elsewhen(app, x.made, -1, `In year ${year} it had not been made.`, ''),
    h('p', { class: 'prose' }, rich(app, line)),
    about && h('p', { class: 'prose' }, rich(app, tell`It tells of ${subject(c, about)}, in the year ${about.year}: ${describe(c, about)}`)),
    x.kind === 'treasure' && section('Who has held it', h('ul', { class: 'lines' }, holders.map((k) => h('li', null, h('span', { class: 'since' }, `from ${k.from}`), k.realm >= 0 ? link(app, { kind: 'realm', id: k.realm }, c.realmName(w.realms[k.realm])) : 'Lost')))),
    events.length > 0 && section('History', annals(app, events)),
  ];
}

function plaguePage(app: App, c: Chronicle, id: number): Content {
  const x = c.w.plagues[id];
  const { year } = app;
  const struck = [...x.struck].filter(([, y]) => y <= year);
  const over = x.end >= 0 && x.end <= year;
  const near = c.eventsOf({ kind: 'plague', id }).filter((e) => e.year <= year);
  const came = c.effectsOf(c.w.events[x.event]).filter((e) => e.year <= year && e.weight >= 2 && e.kind !== 'plague ends');
  return [
    head(upper(c.plague(id).text), over ? `${x.start}–${x.end}` : `Since ${x.start}`, app),
    h('p', { class: 'prose' }, rich(app, tell`It began in ${c.place(x.origin, x.start)} and travelled the trade roads to ${number(struck.length)} ${struck.length === 1 ? 'province' : 'provinces'}. ${over ? `${upper(count(x.dead))} people died.` : 'It is not over.'}`)),
    near.length > 0 && section('History', annals(app, near)),
    came.length > 0 && section('What came of it', annals(app, came.slice(0, 20))),
  ];
}

/** An event, what led to it, and what followed. */
function eventPage(app: App, c: Chronicle, e: HistoryEvent, links: Links): Content {
  const { w } = c;
  const before: HTMLElement[] = [];
  const seen = new Set([e.id]);
  const chain = (id: number, depth: number): HTMLElement | null => {
    if (seen.has(id) || depth > 5) return null;
    seen.add(id);
    const x = w.events[id];
    const roots = x.causes.map((k) => chain(k, depth + 1)).filter((k) => k !== null);
    return h('li', null, annals(app, [x]), roots.length > 0 && h('ul', null, roots));
  };
  for (const id of e.causes) {
    const x = chain(id, 0);
    if (x) before.push(x);
  }
  const after = c.effectsOf(e).filter((x) => x.weight >= 2 || c.effectsOf(e).length < 8);
  const place = e.province ?? -1;
  const account = accountOf(c, e);
  return [
    h('header', { class: 'page-head' }, h('div', null, h('h2', null, `Year ${e.year}`), h('p', { class: 'age' }, links.ages(e.year)))),
    h('p', { class: 'lede' }, rich(app, describe(c, e))),
    account && section('The day', h('div', { class: 'faces' }, [account.attacker, account.defender].map((s) => h('figure', null, face(app, c, s.commander, e.year, 64), h('figcaption', null, link(app, { kind: 'realm', id: s.realm }, c.realmName(w.realms[s.realm])), h('br', null), `${count(s.men)} strong`)))), ...account.text.map((x) => h('p', { class: 'prose' }, rich(app, x)))),
    before.length ? section('Why it happened', h('ul', { class: 'causes' }, before)) : h('p', { class: 'quiet' }, 'Nothing on record led to this. Some things just happen.'),
    after.length > 0 && section('What came of it', annals(app, after.slice(0, 24))),
    place >= 0 && e.year >= 1 && e.year < app.world!.year && whatIf(app, c, { province: place, realm: e.realm !== undefined && e.realm >= 0 && c.lives(w.realms[e.realm], e.year) ? w.realms[e.realm] : undefined, year: e.year }),
  ];
}

// --- What if --------------------------------------------------------------------------------------

/** Ways to make history go differently from here. */
function whatIf(app: App, c: Chronicle, at: { realm?: Realm; province?: number; year?: number }): Node | null {
  const year = at.year ?? app.year;
  const { w } = c;
  if (year < 1 || app.busy) return null;
  const options: { text: string; name: string; change: Change }[] = [];
  const add = (kind: ChangeKind, province: number, text: string, name: string, target?: number) => options.push({ text, name: `${name}, ${year}`, change: { kind, year, province, ...(target === undefined ? {} : { target }) } });
  const r = at.realm;
  if (r && r.claimantOf < 0) {
    const seat = c.capitalAt(r, year);
    const reign = c.reignAt(r, year);
    const land = c.realmName(r);
    if (reign) add('death', seat, `${c.person(reign.person).text} had died this year?`, `${c.person(reign.person).text} dies`);
    add('conqueror', seat, 'a born conqueror had seized its throne?', `A conqueror in ${land}`);
    add('peace', seat, 'it had found peace and good order?', `Calm in ${land}`);
    add('revolt', seat, 'its own people had turned on it?', `Unrest in ${land}`);
    const owners = c.owners(year);
    const border = new Map<number, number>();
    owners.forEach((o, p) => {
      if (o === r.id) for (const l of w.land[p].links) if (owners[l.to] >= 0 && owners[l.to] !== r.id && w.realms[owners[l.to]].claimantOf < 0) border.set(owners[l.to], (border.get(owners[l.to]) ?? 0) + 1);
    });
    const foe = [...border].sort((a, b) => b[1] - a[1]).find(([o]) => !c.warsAt(year).some((x) => [...x.attackers, ...x.defenders].includes(o) && [...x.attackers, ...x.defenders].includes(r.id)));
    if (foe) add('war', seat, `it had gone to war with ${c.realmName(w.realms[foe[0]])}?`, `${land} attacks ${c.realmName(w.realms[foe[0]])}`, c.capitalAt(w.realms[foe[0]], year));
  }
  if (at.province !== undefined) {
    const p = at.province;
    const name = c.place(p, year).text;
    add('plague', p, `plague had broken out in ${name}?`, `Plague in ${name}`);
    add('prophet', p, `a prophet had spoken in ${name}?`, `A prophet in ${name}`);
    add('earthquake', p, `an earthquake had struck ${name}?`, `Earthquake at ${name}`);
    add('bounty', p, `the land around ${name} had been blessed?`, `Good years at ${name}`);
    const o = c.ownerAt(p, year);
    if (o < 0) add('found', p, `${name} had founded a realm?`, `${name} founds a realm`);
    else if (!r && c.capitalAt(w.realms[o], year) !== p) add('revolt', p, `${name} had risen in revolt?`, `${name} revolts`);
  }
  return h('details', { class: 'what-if' }, h('summary', null, `What if, in ${year}…`), h('ul', null, options.map((o) => h('li', null, h('button', { onclick: () => void app.whatIf(o.name, o.change) }, o.text)))), h('p', { class: 'hint' }, 'Choosing one starts a second history from that year. The first is kept.'));
}

/** Two histories side by side in the same year. */
export function comparePage(app: App): Content {
  const here = app.chronicle!;
  const line = app.timeline!;
  const first = app.timelines[0].chronicle;
  const { year } = app;
  const changed = app.branch;
  const read = (c: Chronicle) => {
    const { w } = c;
    const realms = year <= w.year ? c.realmsAt(year) : [];
    let total = 0;
    let city = 0;
    const faiths = new Map<number, number>();
    for (let p = 0; p < w.n; p++) {
      const v = c.popAt(p, year);
      total += v;
      const f = w.faithLog.at(p, year);
      if (w.faiths[f].kind !== 'folk') faiths.set(f, (faiths.get(f) ?? 0) + v);
      if (c.cityAt(p, year) > c.cityAt(city, year)) city = p;
    }
    return { c, realms, total, city, faith: [...faiths].sort((a, b) => b[1] - a[1])[0]?.[0] ?? -1 };
  };
  const a = read(first);
  const b = read(here);
  const keys = (x: typeof a) => new Set(x.realms.map((r) => r.key));
  const [ka, kb] = [keys(a), keys(b)];
  const gone = a.realms.filter((r) => !kb.has(r.key)).slice(0, 8);
  const risen = b.realms.filter((r) => !ka.has(r.key)).slice(0, 8);
  let moved = 0;
  for (let p = 0; p < here.w.n; p++) {
    const [x, y] = [first.ownerAt(p, year), here.ownerAt(p, year)];
    if ((x < 0 ? 0 : first.w.realms[x].key) !== (y < 0 ? 0 : here.w.realms[y].key)) moved++;
  }
  const row = (name: string, x: string, y: string) => h('tr', null, h('th', { scope: 'row' }, name), h('td', null, x), h('td', null, y));
  const largest = (x: typeof a) => (x.realms[0] ? x.c.realmName(x.realms[0]) : 'none');
  return [
    head(line.name, `Two histories, side by side in ${year}`, app),
    h('p', { class: 'lede' }, year < changed ? `Until ${changed} the two are the same. Move to a later year to see them part.` : moved === 0 ? `By ${year}, not one province has changed hands because of it.` : `By ${year}, ${moved === here.w.n ? 'every province' : `${moved} of ${here.w.n} provinces`} ${moved === 1 ? 'answers' : 'answer'} to someone else.`),
    h('table', { class: 'compare' }, h('thead', null, h('tr', null, h('td', null), h('th', { scope: 'col' }, 'As it was'), h('th', { scope: 'col' }, 'What if'))), h('tbody', null,
      row('People', people(a.total), people(b.total)), row('Realms', String(a.realms.length), String(b.realms.length)), row('Greatest', largest(a), largest(b)),
      row('Largest city', first.place(a.city, year).text, here.place(b.city, year).text), row('Leading faith', a.faith < 0 ? 'none' : upper(first.faith(a.faith).text), b.faith < 0 ? 'none' : upper(here.faith(b.faith).text)))),
    risen.length > 0 && section('Only in this history', h('ul', { class: 'rows' }, risen.map((r) => realmRow(app, r, year, here.realmStat(b.realms[0], b.realms[0].popSamples, year))))),
    gone.length > 0 && section('Missing from it', h('p', { class: 'prose' }, `${gone.map((r) => first.realmName(r)).join(', ')}.`)),
    changed >= 0 && section('Since the change', annals(app, here.w.events.filter((e) => e.year >= changed && e.year <= Math.min(year, changed + 40) && e.weight >= 3).slice(0, 14))),
  ];
}
