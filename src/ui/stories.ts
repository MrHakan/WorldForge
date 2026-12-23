import type { Chronicle } from '../chronicle/chronicle.ts';
import { tell } from '../chronicle/chronicle.ts';
import { questText, siteText } from '../chronicle/handout.ts';
import { sentences } from '../chronicle/prose.ts';
import { questFor, type Quest } from '../chronicle/quests.ts';
import { hoard, originOf, roomsOf, takenFrom, type Site } from '../chronicle/sites.ts';
import { threadsAt } from '../chronicle/threads.ts';
import type { App } from './app.ts';
import { h } from './dom.ts';
import { elsewhen, facts, head, link, rich, section, upper, type Content } from './pages.ts';
import { download } from './storage.ts';

const slug = (s: string): string => s.normalize('NFD').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').toLowerCase();

// --- Loose ends -----------------------------------------------------------------------------------

export function threadsPage(app: App, c: Chronicle, year: number): Content {
  const list = threadsAt(c, year);
  // Ruins with something still in them come first, then the freshest.
  const places = c.sites.filter((s) => s.year <= year).map((s) => ({ s, rank: s.year + (hoard(c, s, year).length ? 1000 : 0) })).sort((a, b) => b.rank - a.rank).slice(0, 7);
  return [
    h('p', { class: 'hint' }, `Unfinished business in year ${year}. Follow any of it to see where it goes.`),
    list.length
      ? h('ul', { class: 'threads' }, list.map((t) => h('li', null, h('h4', null, t.title), h('p', null, rich(app, sentences(t.body))), h('button', { class: 'plain', onclick: () => app.go({ kind: 'quest', key: t.key, year }) }, 'Follow this'))))
      : h('p', { class: 'quiet' }, 'Nothing is left hanging this year. Try another.'),
    places.length > 0 && section('Ways down', h('ul', { class: 'lines' }, places.map(({ s }) => siteRow(app, c, s)))),
  ];
}

export function siteRow(app: App, c: Chronicle, s: Site): HTMLElement {
  return h('li', null, link(app, { kind: 'site', id: s.id }, upper(c.site(s.id).text)), h('span', null, `since ${s.year}`));
}

// --- Underground ------------------------------------------------------------------------------------

export function sitePage(app: App, c: Chronicle, s: Site): Content {
  const { year } = app;
  const name = upper(c.site(s.id).text);
  if (year < s.year) return [head(name, tell`Near ${c.place(s.province, year)}`, app), elsewhen(app, s.year, -1, `In year ${year} there was nothing here to find.`, '')];
  const level = app.plate?.kind === 'site' && app.plate.site === s.id ? app.plate.level : 0;
  const { plan, chambers } = roomsOf(c, s, year, level);
  const origin = originOf(c, s, year);
  const secret = plan.passages.filter((p) => p.door === 'secret').length;
  const locked = plan.passages.filter((p) => p.door === 'locked').length;
  return [
    head(name, tell`Near ${c.place(s.province, year)}, since ${s.year}`, app),
    h('p', { class: 'prose' }, rich(app, origin.text)),
    ...takenFrom(c, s, year).map((t) => h('p', { class: 'prose' }, rich(app, t))),
    facts(['There now', origin.now], secret || locked ? ['Doors', upper([locked && `${locked} locked`, secret && `${secret} hidden, marked S`].filter(Boolean).join(', '))] : null),
    section(app.plate?.kind === 'site' && app.plate.depth > 1 ? `Rooms on level ${level + 1}` : 'Rooms', h('ol', { class: 'rooms' }, chambers.map((x, i) =>
      h('li', { id: `room-${i}`, class: x.prize ? 'prize' : '', onmouseenter: () => app.onRoom(i), onmouseleave: () => app.onRoom(-1) }, h('b', null, i + 1), h('p', null, h('strong', null, `${x.name}. `), rich(app, x.text)))))),
    h('button', { class: 'plain', onclick: () => download(`${slug(name)}-${year}.md`, siteText(c, s, year), 'text/markdown') }, 'Save this as text'),
  ];
}

// --- Quests -------------------------------------------------------------------------------------------

/** How far each quest has been followed: the choices made, by scene. */
const followed = new Map<string, { scene: string; choice: number }[]>();
let known: { of: string; quest: Quest | null } = { of: '', quest: null };

export function questOf(app: App): Quest | null {
  if (app.page.kind !== 'quest' || !app.chronicle) return null;
  const of = `${app.active}|${app.world!.year}|${app.page.key}|${app.year}|${app.names.size}`;
  if (known.of !== of) known = { of, quest: questFor(app.chronicle, app.page.key, app.year) };
  return known.quest;
}

export function questPage(app: App): Content {
  if (app.page.kind !== 'quest') return [];
  const c = app.chronicle!;
  const { year } = app;
  const { key, year: from } = app.page;
  const q = questOf(app);
  if (!q) {
    return [
      head('An old story', `Year ${year}`, app),
      h('p', { class: 'elsewhen' }, `In year ${year} there is nothing to follow here: it has been settled, or has not come up yet. `, h('button', { class: 'plain', onclick: () => app.setYear(from) }, `Go back to year ${from}`)),
    ];
  }
  const trail = followed.get(key) ?? [];
  const marks = new Set<string>();
  const told: Node[] = [];
  let scene = q.scenes[0];
  const show = (s: typeof scene) => told.push(h('h4', null, s.title), h('p', null, rich(app, s.text), ...(s.if ?? []).filter((k) => marks.has(k.mark)).flatMap((k) => [' ', ...rich(app, k.text)])));
  for (const step of trail) {
    // A different year can tell it differently; follow the old choices only as far as they go.
    const choice = scene.id === step.scene ? scene.choices[step.choice] : undefined;
    if (!choice) break;
    show(scene);
    told.push(h('p', { class: 'chose' }, choice.text));
    if (choice.mark) marks.add(choice.mark);
    scene = q.scenes.find((s) => s.id === choice.to)!;
  }
  show(scene);
  const step = (choice: number) => {
    const done = trail.findIndex((t) => t.scene === scene.id);
    followed.set(key, [...(done < 0 ? trail : trail.slice(0, done)), { scene: scene.id, choice }]);
    app.touch('page');
  };
  const { end } = scene;
  const route = q.route && q.route.stops.length > 1 ? q.route : null;
  return [
    head(q.title, `A quest, year ${year}`, app),
    h('p', { class: 'lede' }, rich(app, q.hook)),
    facts(
      ['Asking', rich(app, tell`${q.patron.who}`)],
      route ? ['The way', rich(app, tell`${route.days} ${route.days === 1 ? 'day' : 'days'}${route.bySea ? ', partly by sea' : ''}, to ${c.place(route.stops[route.stops.length - 1], year)}`)] : null,
      q.site >= 0 ? ['Leads to', rich(app, tell`${c.site(q.site)}`)] : null,
    ),
    section('Ask them', ...q.talk.map((t) => h('details', { class: 'ask' }, h('summary', null, t.ask), h('p', null, rich(app, t.answer))))),
    h('section', { class: 'tale' }, h('h3', null, 'How it goes'), ...told,
      scene.choices.length > 0 && h('div', { class: 'choices' }, scene.choices.map((x, i) => h('button', { onclick: () => step(i) }, x.text))),
      end && h('div', { class: 'ending' },
        end.change && end.name && year >= 1 && !app.busy ? [h('p', null, 'This is one way it could have gone. The world does not know it yet.'), h('button', { class: 'primary', onclick: () => {
          followed.delete(key);
          void app.whatIf(`${end.name}, ${year}`, { ...end.change!, year });
        } }, 'Make it history'), h('p', { class: 'hint' }, `Starts a second history from ${year}: ${end.name}.`)] : h('p', null, 'That is the end of it. History does not notice.')),
      trail.length > 0 && h('button', { class: 'plain', onclick: () => {
        followed.delete(key);
        app.touch('page');
      } }, 'Start again')),
    q.cast.length > 0 && section('Who is in it', h('ul', { class: 'cast' }, q.cast.map((x) => h('li', null, h('b', null, rich(app, sentences(x.who))), ' ', x.what)))),
    h('button', { class: 'plain', onclick: () => download(`${slug(q.title)}-${year}.md`, questText(c, q, year), 'text/markdown') }, 'Save the whole quest as text'),
  ];
}
