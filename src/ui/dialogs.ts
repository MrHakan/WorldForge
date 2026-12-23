import { describe } from '../chronicle/prose.ts';
import { plain } from '../chronicle/chronicle.ts';
import type { Atlas } from '../map/atlas.ts';
import { Rng } from '../util/rng.ts';
import type { Climate, Shape, Size, WorldOptions } from '../world/types.ts';
import type { App, SaveFile } from './app.ts';
import { h, icon } from './dom.ts';
import { discard, download, parseSave, shelf, toHash } from './storage.ts';

export type Say = (message: string) => void;

function dialog(title: string, ...body: (Node | null)[]): HTMLDialogElement {
  const d = h('dialog', { 'aria-label': title }, h('header', null, h('h2', null, title), h('button', { class: 'icon-button', 'aria-label': 'Close', onclick: () => d.close() }, icon('close'))), ...body);
  d.addEventListener('close', () => d.remove());
  d.addEventListener('click', (e) => {
    if (e.target === d) d.close();
  });
  document.body.append(d);
  d.showModal();
  return d;
}

const FIRST = ['ember', 'salt', 'winter', 'amber', 'heron', 'cinder', 'willow', 'iron', 'lantern', 'thistle', 'copper', 'raven', 'harbour', 'sable', 'juniper', 'marrow', 'gilt', 'tallow', 'saffron', 'hollow'];
const SECOND = ['crown', 'tide', 'orchard', 'gate', 'road', 'choir', 'hearth', 'causeway', 'meadow', 'banner', 'well', 'archive', 'reef', 'bridge', 'furnace', 'vigil', 'harvest', 'compass', 'spire', 'moth'];

/** A seed worth remembering. */
export function randomSeed(): string {
  const rng = new Rng(Date.now(), Math.floor(Math.random() * 1e9));
  return `${rng.pick(FIRST)}-${rng.pick(SECOND)}-${rng.int(1, 99)}`;
}

const SHAPES: [Shape, string, string][] = [
  ['continent', 'One continent', 'M8,20C12,8 26,6 38,10S60,8 62,22S50,38 36,36S6,34 8,20Z'],
  ['twins', 'Two lands', 'M5,22C5,10 16,8 24,12S28,34 18,36S5,32 5,22ZM44,16C48,8 62,8 65,18S60,38 50,36S40,26 44,16Z'],
  ['inland', 'An inland sea', 'M6,22C6,8 20,6 36,7S64,8 64,22S52,39 35,39S6,36 6,22ZM20,23C20,29 28,31 36,30S52,29 51,22S42,15 34,15S20,17 20,23Z'],
  ['archipelago', 'Islands', 'M8,14a6,5 0 1,0 12,0a6,5 0 1,0 -12,0ZM27,24a9,7 0 1,0 18,0a9,7 0 1,0 -18,0ZM50,12a6,4 0 1,0 12,0a6,4 0 1,0 -12,0ZM10,33a7,4 0 1,0 14,0a7,4 0 1,0 -14,0ZM51,33a6,5 0 1,0 12,0a6,5 0 1,0 -12,0Z'],
];

export function openForge(app: App, say: Say): void {
  const now = app.options;
  const seed = h('input', { id: 'seed', type: 'text', value: randomSeed(), maxLength: 40, autocomplete: 'off', spellcheck: false, required: true });
  const radios = <T extends string>(name: string, options: [T, string][], chosen: T) =>
    h('div', { class: 'choice', role: 'radiogroup', 'aria-label': name }, options.map(([id, text]) => h('label', null, h('input', { type: 'radio', name, value: id, checked: id === chosen }), h('span', null, text))));
  const form = h('form', { class: 'forge' },
    h('label', { for: 'seed' }, 'Seed'),
    h('div', { class: 'seed' }, seed, h('button', { type: 'button', onclick: () => (seed.value = randomSeed()) }, 'Another')),
    h('p', { class: 'hint' }, 'Any word will do. The same seed and settings always grow the same world.'),
    h('fieldset', null, h('legend', null, 'Shape of the land'), h('div', { class: 'shapes' }, SHAPES.map(([id, text, path]) => {
      const picture = document.createElement('span');
      picture.innerHTML = `<svg viewBox="0 0 70 45" aria-hidden="true"><path d="${path}" fill-rule="evenodd"/></svg>`;
      return h('label', null, h('input', { type: 'radio', name: 'shape', value: id, checked: id === now.shape }), picture, h('span', null, text));
    }))),
    h('fieldset', null, h('legend', null, 'Climate'), radios<Climate>('climate', [['cold', 'Cold'], ['temperate', 'Temperate'], ['warm', 'Warm']], now.climate)),
    h('fieldset', null, h('legend', null, 'Provinces'), radios<Size>('size', [['small', 'Few'], ['medium', 'Many'], ['large', 'Very many']], now.size)),
    h('fieldset', null, h('legend', null, 'History to begin with'), radios('years', [['0', 'None'], ['250', '250 years'], ['500', '500 years'], ['1000', '1,000 years']], '500')),
    h('button', { class: 'primary', type: 'submit' }, 'Forge this world'),
  );
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const data = new FormData(form);
    const options: WorldOptions = { seed: seed.value.trim() || randomSeed(), shape: data.get('shape') as Shape, climate: data.get('climate') as Climate, size: data.get('size') as Size };
    d.close();
    void app.forge(options, Number(data.get('years')));
  });
  const d = dialog('New world', form, savedList(app, () => d.close(), say));
  seed.focus();
  seed.select();
}

function savedList(app: App, done: () => void, say: Say): HTMLElement {
  const box = h('section', { class: 'saved' });
  const fill = () => {
    const list = shelf();
    box.replaceChildren(
      h('h3', null, 'Your worlds'),
      list.length
        ? h('ul', null, list.map((s) => h('li', null,
            h('button', { class: 'open', onclick: () => {
              done();
              void app.forge(s.options, s.years, s);
            } }, h('b', null, s.name || s.options.seed), h('span', null, `${s.options.seed}, year ${s.years}${s.timelines.length > 1 ? `, ${s.timelines.length} histories` : ''}${Object.keys(s.notes).length ? ', with notes' : ''}`)),
            h('button', { class: 'icon-button', 'aria-label': `Forget ${s.name || s.options.seed}`, onclick: () => {
              discard(s);
              fill();
              say(`${s.name || s.options.seed} was removed from this browser.`);
            } }, icon('close')))))
        : h('p', { class: 'hint' }, 'Worlds you visit are kept in this browser and listed here.'),
      openFile(app, done, say),
    );
  };
  fill();
  return box;
}

function openFile(app: App, done: () => void, say: Say): HTMLElement {
  const input = h('input', { type: 'file', accept: '.json,application/json', class: 'unseen', onchange: async () => {
    const file = input.files?.[0];
    if (!file) return;
    try {
      const save: SaveFile = parseSave(await file.text());
      done();
      void app.forge(save.options, save.years, save);
    } catch (error) {
      say(error instanceof Error ? error.message : 'That file could not be opened.');
    }
    input.value = '';
  } });
  return h('label', { class: 'button file' }, 'Open a world file', input);
}

const slug = (s: string): string => s.normalize('NFD').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'world';

/** The chronicle as a document to read, print or paste elsewhere. */
export function chronicleText(app: App): string {
  const c = app.chronicle!;
  const { w } = c;
  const out = [`# ${w.name}`, '', `*A chronicle of ${w.year} years. Seed: ${app.options.seed}.${app.branch >= 0 ? ` In this history: ${app.timeline!.name}.` : ''}*`, ''];
  let century = -1;
  for (const e of w.events) {
    if (e.weight < 3) continue;
    const k = Math.floor(e.year / 100);
    if (k !== century) {
      century = k;
      out.push('', `## Years ${k * 100} to ${k * 100 + 99}`, '');
    }
    out.push(`- **${e.year}** ${plain(describe(c, e))}`);
  }
  out.push('', `## Realms standing in ${w.year}`, '');
  for (const r of c.realmsAt(w.year)) {
    const reign = c.reignAt(r, w.year);
    out.push(`- **${plain([c.realm(r.id, w.year)])}**, founded ${r.founded}. ${reign ? `Ruled by ${plain([c.sovereign(reign.person, r.id, w.year)])} from ${plain([c.place(r.capital)])}.` : ''}`);
  }
  const notes = [...app.notes];
  if (notes.length) {
    const names = new Map<string, string>();
    const add = (kind: 'realm' | 'province' | 'person' | 'house' | 'culture' | 'faith' | 'war' | 'work', n: number) => {
      for (let id = 0; id < n; id++) names.set(c.keyOf({ kind, id }), plain([c.label({ kind, id })]));
    };
    add('realm', w.realms.length);
    add('province', w.n);
    add('person', w.people.length);
    add('house', w.houses.length);
    add('culture', w.cultures.length);
    add('faith', w.faiths.length);
    add('war', w.wars.length);
    add('work', w.works.length);
    out.push('', '## Notes', '');
    for (const [key, text] of notes) if (names.has(key)) out.push(`### ${names.get(key)}`, '', text, '');
  }
  return `${out.join('\n')}\n`;
}

/** Plain data for other tools: places, realms, people and events in the present year. */
export function worldData(app: App): string {
  const c = app.chronicle!;
  const { w } = c;
  return JSON.stringify({
    world: w.name, seed: app.options, year: w.year, cellKilometres: 4, grid: { width: w.geo.w, height: w.geo.h },
    places: w.land.map((q) => ({ id: q.id, name: c.place(q.id).text, meaning: w.placeNames[q.id].at(-1)!.gloss, x: q.x, y: q.y, realm: w.owner[q.id] >= 0 ? c.realmName(w.realms[w.owner[q.id]]) : null, city: Math.round(w.city[q.id]), people: Math.round(w.pop[q.id]), culture: w.cultures[w.culture[q.id]].name, faith: w.faiths[w.faith[q.id]].name, biome: q.biome, resource: q.resource, coastal: q.coastal, roads: q.links.map((l) => ({ to: l.to, bySea: l.sea })) })),
    realms: w.realms.filter((r) => r.claimantOf < 0).map((r) => ({ id: r.id, name: c.realmName(r), government: r.government, founded: r.founded, ended: r.ended < 0 ? null : r.ended, capital: c.place(r.capital).text, rulers: r.reigns.map((x) => ({ name: c.person(x.person, true).text, from: x.from, to: x.to < 0 ? null : x.to })) })),
    features: w.geo.features.map((f) => ({ kind: f.kind, name: c.featureName(f.id), x: Math.round(f.x), y: Math.round(f.y) })),
    events: w.events.filter((e) => e.weight >= 2).map((e) => ({ year: e.year, kind: e.kind, weight: e.weight, text: plain(describe(c, e)), causes: e.causes })),
  }, null, 1);
}

export function openMenu(app: App, atlas: Atlas, say: Say): void {
  const name = slug(app.timelines[0]?.world.name ?? 'world');
  const ready = Boolean(app.chronicle) && !app.busy;
  const item = (title: string, text: string, run: () => void | Promise<void>, always = false) =>
    h('li', null, h('button', { disabled: !ready && !always, onclick: async () => {
      try {
        await run();
        d.close();
      } catch (error) {
        say(error instanceof Error ? error.message : 'That did not work.');
      }
    } }, h('b', null, title), h('span', null, text)));
  const d = dialog(app.timelines[0]?.world.name ?? 'WorldForge',
    h('ul', { class: 'menu' },
      item('New world', 'Or open one you have kept', () => {
        setTimeout(() => openForge(app, say));
      }, true),
      item('Copy a link', 'Anyone who opens it sees this world, this year, this history', async () => {
        const url = `${location.origin}${location.pathname}${toHash(app.save())}`;
        try {
          await navigator.clipboard.writeText(url);
        } catch {
          throw new Error('The browser would not allow copying. The address bar holds the same link.');
        }
        say('Link copied. Notes and new names stay with you: use a world file to share those.');
      }),
      item('Save a world file', 'Everything, with your names, notes and other histories', () => {
        download(`${name}.worldforge.json`, JSON.stringify(app.save()), 'application/json');
        say('World file saved.');
      }),
      item('Save the map', 'A large picture of the map as it is now', async () => {
        download(`${name}-${app.lens}-${app.year}.png`, await atlas.toImage());
        say('Map saved.');
      }),
      item('Save the chronicle', 'The history as a Markdown document', () => {
        download(`${name}-chronicle.md`, chronicleText(app), 'text/markdown');
        say('Chronicle saved.');
      }),
      item('Save the data', 'Places, realms, rulers and events as JSON', () => {
        download(`${name}-data.json`, worldData(app), 'application/json');
        say('Data saved.');
      }),
    ),
    h('section', { class: 'keys' }, h('h3', null, 'Keys'), h('dl', null,
      [['/', 'Search'], ['Space', 'Let the years pass, or stop'], ['[ ]', 'Back or forward ten years'], ['1 to 6', 'Change what the map shows'], ['Arrows, + −', 'Move and zoom the map'], ['Backspace', 'Previous page']].map(([k, v]) => [h('dt', null, k), h('dd', null, v)]))),
    h('p', { class: 'hint' }, 'WorldForge 6. Everything runs in this browser and nothing is sent anywhere. ', h('a', { href: 'https://github.com/MrHakan/WorldForge' }, 'Source code'), '.'),
  );
}
