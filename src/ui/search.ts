import { plain } from '../chronicle/chronicle.ts';
import type { Ref } from '../sim/types.ts';
import type { App } from './app.ts';
import { h, icon } from './dom.ts';

interface Entry {
  text: string;
  flat: string;
  what: string;
  ref: Ref;
  rank: number;
}

const flatten = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f’']/g, '').toLowerCase();

/** One box that finds anything with a name. */
export function searchBox(app: App): { el: HTMLElement; focus(): void } {
  let entries: Entry[] = [];
  let built = '';
  let found: Entry[] = [];
  let at = 0;

  const input = h('input', { type: 'search', placeholder: 'Find a place, person, realm…', 'aria-label': 'Search this world', role: 'combobox', 'aria-expanded': 'false', 'aria-controls': 'found', autocomplete: 'off', spellcheck: false });
  const list = h('ul', { id: 'found', class: 'found', role: 'listbox', hidden: true });
  const el = h('div', { class: 'search' }, icon('search'), input, list);

  const build = () => {
    const c = app.chronicle;
    if (!c) return;
    const { w } = c;
    const version = `${app.active}|${w.year}|${app.names.size}|${[...app.names.values()].join()}`;
    if (version === built) return;
    built = version;
    entries = [];
    const add = (ref: Ref, what: string, rank: number) => {
      const text = plain([c.label(ref)]);
      entries.push({ text, flat: flatten(text.replace(/^the /i, '')), what, ref, rank });
    };
    for (const r of w.realms) if (r.claimantOf < 0) add({ kind: 'realm', id: r.id }, r.ended < 0 ? `Realm, since ${r.founded}` : `Realm, ${r.founded}–${r.ended}`, 60 + r.sizeSamples.length / 10);
    for (const q of w.land) add({ kind: 'province', id: q.id }, w.owner[q.id] >= 0 ? `Place in ${c.realmName(w.realms[w.owner[q.id]])}` : 'Place', 50 + w.city[q.id] / 10000);
    for (const p of w.people) {
      const ruler = p.roles.find((x) => x.kind === 'ruler');
      const role = ruler ?? p.roles[0];
      if (!role) continue;
      const where = role.realm >= 0 ? ` of ${c.realmName(w.realms[role.realm])}` : '';
      add({ kind: 'person', id: p.id }, `${{ ruler: 'Ruler', consort: 'Consort', commander: 'General', prophet: 'Prophet', scholar: 'Writer', claimant: 'Claimant', inventor: 'Maker', explorer: 'Explorer' }[role.kind]}${where}, ${Math.max(0, p.born)}–${p.died >= 0 ? p.died : ''}`, ruler ? 30 : 10);
    }
    for (const x of w.houses) add({ kind: 'house', id: x.id }, `House, since ${x.founded}`, 14);
    for (const x of w.cultures) add({ kind: 'culture', id: x.id }, 'People', 45);
    for (const x of w.faiths) add({ kind: 'faith', id: x.id }, x.kind === 'folk' ? 'Folk religion' : 'Faith', x.kind === 'folk' ? 20 : 48);
    for (const x of w.wars) add({ kind: 'war', id: x.id }, `War, ${x.start}–${x.end >= 0 ? x.end : ''}`, 8 + x.dead / 60000);
    for (const x of w.works) add({ kind: 'work', id: x.id }, x.kind === 'book' ? `A ${x.form}` : x.kind === 'wonder' ? 'Wonder' : 'Treasure', x.kind === 'book' ? 9 : 25);
    for (const x of c.sites) add({ kind: 'site', id: x.id }, `Underground, since ${x.year}`, 22);
    for (const x of w.plagues) add({ kind: 'plague', id: x.id }, `Plague, ${x.start}`, 24);
  };

  const show = () => {
    const q = flatten(input.value.trim());
    const year = /^\d{1,4}$/.test(q) ? Number(q) : -1;
    found = q.length
      ? entries
          .map((e) => ({ e, s: e.flat.startsWith(q) ? 200 : e.flat.includes(` ${q}`) ? 110 : q.length > 1 && e.flat.includes(q) ? 40 : -1 }))
          .filter((x) => x.s > 0)
          .sort((a, b) => b.s + b.e.rank - (a.s + a.e.rank) || a.e.text.localeCompare(b.e.text))
          .slice(0, 12)
          .map((x) => x.e)
      : [];
    at = 0;
    const open = q.length > 0;
    list.hidden = !open;
    input.setAttribute('aria-expanded', String(open));
    if (!open) return;
    const rows: Node[] = [];
    if (year >= 0 && year <= (app.world?.year ?? -1)) rows.push(h('li', { role: 'option', onpointerdown: (e: Event) => {
      e.preventDefault();
      goYear(year);
    } }, h('b', null, `Go to year ${year}`)));
    found.forEach((e, i) => rows.push(h('li', { role: 'option', id: `found-${i}`, onpointerdown: (x: Event) => {
      x.preventDefault();
      choose(e);
    } }, h('b', null, e.text), h('span', null, e.what))));
    list.replaceChildren(...(rows.length ? rows : [h('li', { class: 'none' }, `Nothing in this world is called “${input.value.trim()}”.`)]));
    mark();
  };
  const mark = () => {
    list.querySelectorAll('[id^=found-]').forEach((li, i) => li.setAttribute('aria-selected', String(i === at)));
    if (found.length) input.setAttribute('aria-activedescendant', `found-${at}`);
    list.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
  };
  const close = () => {
    input.value = '';
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.blur();
  };
  const choose = (e: Entry) => {
    close();
    app.look(e.ref);
  };
  const goYear = (year: number) => {
    close();
    app.setYear(year);
  };

  input.addEventListener('focus', () => {
    build();
    show();
  });
  input.addEventListener('input', () => {
    build();
    show();
  });
  input.addEventListener('blur', () => (list.hidden = true));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (found.length) at = (at + (e.key === 'ArrowDown' ? 1 : found.length - 1)) % found.length;
      mark();
    } else if (e.key === 'Enter') {
      const year = /^\d{1,4}$/.test(input.value.trim()) ? Number(input.value.trim()) : -1;
      if (found[at]) choose(found[at]);
      else if (year >= 0) goYear(year);
    } else if (e.key === 'Escape') close();
    e.stopPropagation();
  });
  return { el, focus: () => input.focus() };
}
