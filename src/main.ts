import '@fontsource-variable/archivo/wdth.css';
import '@fontsource-variable/brygada-1918/index.css';
import '@fontsource-variable/brygada-1918/wght-italic.css';
import './styles/main.css';
import { Atlas } from './map/atlas.ts';
import { legendFor, LENSES } from './map/lenses.ts';
import { battleOf } from './chronicle/battles.ts';
import type { Spot } from './chronicle/places.ts';
import { rootOf } from './plans/tree.ts';
import type { Ref } from './sim/types.ts';
import { App, DEFAULTS, type Part, type Tab } from './ui/app.ts';
import { openForge, openMenu } from './ui/dialogs.ts';
import { h, icon, svg } from './ui/dom.ts';
import { Histomap } from './ui/histomap.ts';
import { comparePage, homePage, refPage } from './ui/pages.ts';
import { Plate } from './ui/plate.ts';
import { questOf, questPage } from './ui/stories.ts';
import { searchBox } from './ui/search.ts';
import { fromHash, keep, recall, shelf, toHash } from './ui/storage.ts';

const app = new App();
const root = document.getElementById('app')!;

// --- The sheet: map, folio, and the strip of history beneath -------------------------------------

const mapHost = h('div', { class: 'map-host' });
const worldName = h('h1', null, 'WorldForge');
const caption = h('p', { class: 'caption' });
const lensBar = h('div', { class: 'lenses', role: 'radiogroup', 'aria-label': 'What the map shows' }, LENSES.map((l) => h('button', { role: 'radio', 'data-lens': l.id, title: l.hint, onclick: () => app.setLens(l.id) }, l.name)));
const legend = h('ul', { class: 'legend' });
const mapTip = h('div', { class: 'map-tip', hidden: true });
const scaleBar = h('div', { class: 'scale', 'aria-hidden': 'true' });
const rose = svg('<svg viewBox="0 0 60 72" width="52" height="62"><g fill="none" stroke="#14293a" stroke-width="1.200"><circle cx="30" cy="42" r="19"/><circle cx="30" cy="42" r="13"/></g><path d="M30,12L34.500,37.500L60,42L34.500,46.500L30,72L25.500,46.500L0,42L25.500,37.500Z" fill="#f7fafa" stroke="#14293a" stroke-width="1.200" stroke-linejoin="round"/><path d="M30,12L34.500,37.500L30,42ZM60,42L34.500,46.500L30,42ZM30,72L25.500,46.500L30,42ZM0,42L25.500,37.500L30,42Z" fill="#14293a"/><path d="M26.500,8V0L33.500,8V0" fill="none" stroke="#14293a" stroke-width="1.800"/></svg>', 'rose');
const status = h('div', { class: 'status', role: 'status' });
const zoom = h('div', { class: 'zoom' },
  h('button', { 'aria-label': 'Zoom in', onclick: () => (app.plate ? plan.zoom(1.5) : atlas?.zoom(1.5)) }, icon('plus')),
  h('button', { 'aria-label': 'Zoom out', onclick: () => (app.plate ? plan.zoom(1 / 1.5) : atlas?.zoom(1 / 1.5)) }, icon('minus')),
  h('button', { 'aria-label': 'Show all of it', onclick: () => (app.plate ? plan.home() : atlas?.home()) }, icon('whole')));
const plan = new Plate(app, (room) => {
  const entry = document.getElementById(`room-${room}`);
  entry?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  document.querySelectorAll('.rooms .lit').forEach((e) => e.classList.remove('lit'));
  entry?.classList.add('lit');
  plan.light(room);
}, (id) => app.look({ kind: 'person', id }));
app.onRoom = (room) => plan.light(room);
const map = h('section', { class: 'map', 'aria-label': 'Map' }, mapHost, h('div', { class: 'plate' }, worldName, caption, lensBar, legend), scaleBar, rose, plan.el, zoom, mapTip, status);

const search = searchBox(app);
const backButton = h('button', { class: 'icon-button', 'aria-label': 'Previous page', onclick: () => app.back() }, icon('back'));
const page = h('div', { class: 'page', tabIndex: -1 });
const folio = h('aside', { class: 'folio', 'aria-label': 'Reader' },
  h('div', { class: 'folio-bar' }, backButton, search.el, h('button', { class: 'icon-button', 'aria-label': 'Menu: new world, share, save', onclick: () => atlas && openMenu(app, atlas, say) }, icon('menu'))),
  page);

const yearText = h('output', { class: 'clock-year' }, '0');
const ageText = h('span', { class: 'age-name' });
const playButton = h('button', { class: 'play', onclick: () => app.play() });
const skipBack = h('button', { class: 'icon-button', 'aria-label': 'To the beginning', onclick: () => app.setYear(0) }, icon('first'));
const skipOn = h('button', { class: 'icon-button', 'aria-label': 'To the present', onclick: () => app.setYear(app.world?.year ?? 0) }, icon('last'));
const tallButton = h('button', { class: 'icon-button', 'aria-label': 'Taller timeline', 'aria-pressed': 'false', onclick: () => setTall(!strip.classList.contains('tall')) }, icon('tall'));
const histories = h('div', { class: 'histories', role: 'tablist', 'aria-label': 'Histories', hidden: true });
const stripHost = h('div', { class: 'strip-host' });
const onward = h('button', { class: 'onward', onclick: () => {
  if (app.busy || !app.world) return;
  app.setYear(app.world.year);
  void app.run(app.world.year + 100, 'watch');
} }, h('span', null, 'Another'), h('b', null, '100'), h('span', null, 'years'));
const strip = h('section', { class: 'strip', 'aria-label': 'Timeline' }, histories, h('div', { class: 'clock' }, yearText, ageText, h('div', { class: 'clock-buttons' }, skipBack, playButton, skipOn, tallButton)), stripHost, onward);
const toast = h('div', { class: 'toast', role: 'status', 'aria-live': 'polite' });
root.append(map, folio, strip, toast);

let toastTimer = 0;
function say(message: string): void {
  toast.textContent = message;
  toast.classList.add('up');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove('up'), 5200);
}
app.onError = say;

function setTall(on: boolean): void {
  strip.classList.toggle('tall', on);
  tallButton.setAttribute('aria-pressed', String(on));
}

// --- The map --------------------------------------------------------------------------------------

let atlas: Atlas | null = null;
try {
  atlas = new Atlas(mapHost, {
    pick(p, onTown) {
      const c = app.chronicle;
      if (!c || app.busy === 'land') return;
      if (p < 0) {
        if (app.page.kind === 'ref') app.home('now');
        return;
      }
      pickPlace(p, onTown);
    },
    hover(p, x, y, spot) {
      showTip(p, x, y, spot);
    },
    pickSpot(spot) {
      picking = true;
      if (spot.ref) app.look(spot.ref);
    },
    leave() {
      mapTip.hidden = true;
    },
    view(close, scale) {
      map.classList.toggle('close', close);
      measure(scale);
    },
  });
} catch (error) {
  const lacking = error instanceof Error && error.message === 'webgl2';
  mapHost.append(h('div', { class: 'no-map' }, h('p', null, lacking ? 'The map needs WebGL 2, which this browser has turned off or does not support. The history, timeline and reader still work.' : 'The map could not be drawn. The history, timeline and reader still work.')));
  if (!lacking) console.error(error);
}
app.onStage = (stage) => atlas?.setStage(stage);

/** What a click on the land opens depends on what the map is showing. */
function pickPlace(p: number, onTown: boolean): void {
  const c = app.chronicle!;
  const { w } = c;
  const { year, lens, selected } = app;
  const owner = c.ownerAt(p, year);
  let ref: Ref = { kind: 'province', id: p };
  if (!onTown) {
    if (lens === 'peoples') ref = { kind: 'culture', id: w.cultureLog.at(p, year) };
    else if (lens === 'faiths') ref = { kind: 'faith', id: w.faithLog.at(p, year) };
    else if (lens === 'realms' && owner >= 0) ref = { kind: 'realm', id: owner };
    // A second click on the same realm goes on to the place itself.
    if (selected && selected.kind === ref.kind && selected.id === ref.id) ref = { kind: 'province', id: p };
  }
  picking = true;
  app.look(ref);
}
let picking = false;

/** A bar of round kilometres at the present scale. */
let measured = 0;
function measure(scale: number): void {
  if (Math.abs(scale - measured) < 0.001) return;
  measured = scale;
  const km = [5, 10, 20, 50, 100, 200, 500, 1000].find((k) => (k / 4) * scale > 58) ?? 1000;
  scaleBar.style.width = `${(km / 4) * scale}px`;
  scaleBar.textContent = `${km} km`;
}

function showTip(p: number, x: number, y: number, spot?: Spot): void {
  const c = app.chronicle;
  if (!c || (p < 0 && !spot) || app.busy === 'land') {
    mapTip.hidden = true;
    return;
  }
  const { w } = c;
  const { year, lens } = app;
  if (p < 0) p = spot!.province;
  const owner = c.ownerAt(p, year);
  const land = owner >= 0 ? c.realmName(w.realms[owner]) : 'Beyond any crown';
  const population = Math.round(c.popAt(p, year) / (w.land[p].area * 16));
  const detail = lens === 'peoples' ? c.culture(w.cultureLog.at(p, year)).text : lens === 'faiths' ? c.faith(w.faithLog.at(p, year)).text : lens === 'population' ? `${Math.max(1, population)} people per km²` : lens === 'trade' ? `${land}. Known for ${w.land[p].resource}` : lens === 'land' ? `${w.land[p].biome}, ${Math.round(w.land[p].temp)} °C` : land;
  if (spot) mapTip.replaceChildren(h('b', null, spot.name || spot.note), spot.name && h('span', null, spot.note));
  else mapTip.replaceChildren(h('b', null, c.place(p, year).text), h('span', null, detail.charAt(0).toUpperCase() + detail.slice(1)));
  mapTip.hidden = false;
  const wide = mapTip.offsetWidth;
  const flip = x + wide + 24 > mapHost.clientWidth;
  mapTip.style.transform = `translate(${flip ? x - wide - 14 : x + 16}px, ${Math.min(y + 14, mapHost.clientHeight - 60)}px)`;
}

// --- The strip -------------------------------------------------------------------------------------

const histomap = new Histomap(stripHost, {
  scrub(year) {
    app.playing = false;
    app.setYear(year);
    app.touch('run');
  },
  pick(realm, year) {
    app.playing = false;
    app.setYear(year);
    app.touch('run');
    if (realm >= 0) app.look({ kind: 'realm', id: realm });
  },
});

// --- Drawing the page ------------------------------------------------------------------------------

const find = (ref: Ref) => {
  const c = app.chronicle;
  if (!c || !atlas) return;
  if (app.plate) app.setPlate(null);
  if (ref.kind === 'realm') {
    const r = c.w.realms[ref.id];
    const year = c.lives(r, app.year) ? app.year : r.founded;
    atlas.focusProvinces(c.provincesOf(r, year));
  } else if (ref.kind === 'culture' || ref.kind === 'faith') {
    const list = c.spread(ref.kind, ref.id, app.year);
    app.setLens(ref.kind === 'culture' ? 'peoples' : 'faiths');
    if (list.length) atlas.focusProvinces(list);
  } else atlas.focusProvince(c.whereIs(ref, app.year));
};
const links = { find, ages: (year: number) => histomap.ageAt(year)?.name ?? '' };

function selection(): Ref | null {
  const { selected } = app;
  const c = app.chronicle;
  if (!selected || !c) return null;
  if (selected.kind === 'event') {
    const p = c.w.events[selected.id].province;
    return p !== undefined && p >= 0 ? { kind: 'province', id: p } : null;
  }
  return selected;
}

let shownPage: unknown = null;
function drawPage(): void {
  const c = app.chronicle;
  backButton.disabled = app.trail.length === 0;
  if (!c) {
    page.replaceChildren(h('header', { class: 'page-head' }, h('h2', null, 'A new world')), h('p', { class: 'lede' }, app.busy === 'land' ? 'Plates are closing, and rivers are cutting the land they raise.' : 'Choose “New world” from the menu to begin.'));
    return;
  }
  // Do not pull the page out from under someone who is writing on it.
  const active = document.activeElement;
  if (shownPage === app.page && active && page.contains(active) && (active instanceof HTMLTextAreaElement || active instanceof HTMLInputElement)) return;
  const { page: p } = app;
  const body = p.kind === 'home' ? homePage(app, p.tab, links) : p.kind === 'compare' ? comparePage(app) : p.kind === 'quest' ? questPage(app) : refPage(app, p.ref, links);
  const open = shownPage === app.page ? [...page.querySelectorAll('details')].map((d) => d.open) : null;
  const top = shownPage === app.page ? page.scrollTop : 0;
  const nodes = body.filter((n): n is Node | string => Boolean(n));
  if (p.kind === 'ref' && p.ref.kind !== 'event') {
    const at = nodes.findIndex((n) => n instanceof HTMLElement && n.classList.contains('page-head'));
    nodes.splice(at + 1, 0, tools(p.ref));
    nodes.push(notesFor(p.ref));
  } else if (p.kind === 'ref') nodes.splice(1, 0, h('div', { class: 'tools' }, h('button', { onclick: () => find(p.ref) }, 'Show on the map'), !app.plate && battleOf(c, c.w.events[p.ref.id]) && h('button', { onclick: () => app.setPlate({ kind: 'battle', event: p.ref.id }) }, 'See the battle plan')));
  page.replaceChildren(...nodes);
  if (open) page.querySelectorAll('details').forEach((d, i) => open[i] !== undefined && (d.open = open[i]));
  page.scrollTop = top;
  shownPage = app.page;
}

const hasKin = (id: number): boolean => {
  const p = app.chronicle!.w.people[id];
  return p.father >= 0 || p.mother >= 0 || p.children.length > 0;
};

function tools(ref: Ref): HTMLElement {
  const bar = h('div', { class: 'tools' },
    ref.kind !== 'house' && ref.kind !== 'work' && h('button', { onclick: () => find(ref) }, 'Show on the map'),
    ref.kind === 'province' && !app.plate && h('button', { onclick: () => app.setPlate({ kind: 'town', province: ref.id }) }, 'See the town'),
    ref.kind === 'person' && app.plate?.kind !== 'tree' && hasKin(ref.id) && h('button', { onclick: () => app.setPlate({ kind: 'tree', root: rootOf(app.chronicle!, ref.id), focus: ref.id }) }, 'Family tree'),
    ref.kind === 'house' && app.plate?.kind !== 'tree' && app.chronicle!.w.houses[ref.id].founder >= 0 && h('button', { onclick: () => app.setPlate({ kind: 'tree', root: app.chronicle!.w.houses[ref.id].founder, focus: app.chronicle!.w.houses[ref.id].founder }) }, 'Family tree'),
    ref.kind === 'site' && !app.plate && app.chronicle!.sites[ref.id].year <= app.year && h('button', { onclick: () => app.setPlate({ kind: 'site', site: ref.id, level: 0, depth: 1 }) }, 'See the plan'),
    h('button', { onclick: () => {
      const title = page.querySelector('h2')!;
      const now = app.chronicle!.label(ref, app.year).text.replace(/^the /, '');
      const input = h('input', { class: 'rename', value: now, maxLength: 60, 'aria-label': 'New name' });
      let done = false;
      const finish = (keepIt: boolean) => {
        // Taking the box away blurs it, which would finish a second time.
        if (done || !input.isConnected) return;
        done = true;
        const value = input.value.trim();
        input.replaceWith(title);
        if (keepIt && value !== now) app.rename(ref, value);
        shownPage = null;
        app.touch('page');
      };
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') finish(true);
        if (e.key === 'Escape') finish(false);
        e.stopPropagation();
      });
      input.addEventListener('blur', () => finish(true));
      title.replaceWith(input);
      input.focus();
      input.select();
    } }, 'Rename'),
    app.names.has(app.chronicle!.keyOf(ref)) && h('button', { onclick: () => app.rename(ref, '') }, 'Restore its old name'));
  return bar;
}

function notesFor(ref: Ref): HTMLElement {
  const key = app.chronicle!.keyOf(ref);
  const text = app.notes.get(key) ?? '';
  const area = h('textarea', { rows: 5, placeholder: 'Anything you want to remember about this. Notes are kept with the world.', 'aria-label': 'Notes' });
  area.value = text;
  area.addEventListener('input', () => app.note(ref, area.value));
  area.addEventListener('keydown', (e) => e.stopPropagation());
  return h('details', { class: 'notes', open: Boolean(text) }, h('summary', null, 'Your notes'), area);
}

function drawHistories(): void {
  histories.hidden = app.timelines.length < 2;
  histories.replaceChildren(...app.timelines.map((t, i) => h('span', { class: i === app.active ? 'on' : '' },
    h('button', { role: 'tab', 'aria-selected': String(i === app.active), disabled: Boolean(app.busy), onclick: () => void app.switchTo(i) }, t.name),
    i > 0 && h('button', { class: 'drop', 'aria-label': `Discard “${t.name}”`, disabled: Boolean(app.busy), onclick: () => app.forget(i) }, icon('close')))),
    ...(app.active > 0 ? [h('button', { class: 'compare-link', disabled: Boolean(app.busy), onclick: () => app.go({ kind: 'compare' }) }, 'Compare the two')] : []));
}

function drawStatus(): void {
  const land = app.busy === 'land';
  status.hidden = !app.busy;
  if (land) status.replaceChildren('Raising the land');
  else if (app.busy) {
    if (!status.querySelector('button')) status.replaceChildren(h('span', null), h('button', { onclick: () => app.skip() }, 'Skip to the end'));
    status.querySelector('span')!.textContent = `Year ${app.world?.year ?? 0} of ${app.target}`;
  }
  playButton.replaceChildren(icon(app.playing ? 'pause' : 'play'));
  playButton.setAttribute('aria-label', app.playing ? 'Stop' : 'Let the years pass');
  for (const b of [playButton, skipBack, skipOn, onward]) b.disabled = Boolean(app.busy) || !app.world;
  root.classList.toggle('busy', Boolean(app.busy));
}

function drawLens(): void {
  for (const b of lensBar.children) b.setAttribute('aria-checked', String(b.getAttribute('data-lens') === app.lens));
  const c = app.chronicle;
  caption.textContent = c ? `${LENSES.find((l) => l.id === app.lens)!.hint}, year ${app.year}` : 'Not yet named';
  legend.hidden = !c || !['peoples', 'faiths', 'population'].includes(app.lens);
  legend.replaceChildren(...(c ? legendFor(c, app.lens, app.year) : []).map((e) => h('li', null, h('i', { style: `background:${e.color}` }), e.ref ? h('button', { onclick: () => app.look(e.ref!) }, e.label) : e.label)));
}

/** Tell the map where the title and lens list sit, so that it letters around them. */
const plate = map.querySelector('.plate')!;
new ResizeObserver(() => {
  const m = mapHost.getBoundingClientRect();
  atlas?.keepClear([worldName, caption, lensBar, legend].filter((e) => e.offsetHeight > 0).map((e) => {
    const r = e.getBoundingClientRect();
    return [r.left - m.left - 6, r.top - m.top - 4, r.right - m.left + 8, r.bottom - m.top + 4];
  }));
}).observe(plate);
new ResizeObserver(() => {
  if (!atlas) return;
  // On wide screens the sheet sits a little to the right, clear of the lens list.
  const { inset } = atlas.camera;
  const narrow = matchMedia('(max-width: 820px)').matches;
  inset.left = mapHost.clientWidth > 860 ? 90 : 0;
  inset.top = narrow ? 48 : 0;
  atlas.resize();
}).observe(mapHost);

let saveTimer = 0;
let warned = false;
function saveSoon(): void {
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    if (!app.world || app.busy) return;
    const save = app.save();
    history.replaceState(null, '', toHash(save));
    if (!keep(save) && !warned) {
      warned = true;
      say('This browser will not store worlds. Use “Save a world file” in the menu to keep your work.');
    }
  }, 900);
}

let world: unknown = null;
app.listen((parts: Set<Part>) => {
  if (atlas) app.drawTime = atlas.frameTime;
  const c = app.chronicle;
  const now = app.world;
  if (parts.has('world') || now !== world) {
    world = now;
    shownPage = null;
    worldName.textContent = now ? now.name : 'WorldForge';
    document.title = now ? `${now.name} · WorldForge` : 'WorldForge';
    if (c && app.geo) atlas?.setWorld(app.geo, c, c.w.key);
    drawHistories();
  }
  if (parts.has('names')) {
    atlas?.reletter();
    histomap.relabel();
  }
  if (c) {
    c.now = app.year;
    const picked = selection();
    if (parts.has('year') || parts.has('page') || parts.has('lens') || parts.has('world') || parts.has('names') || parts.has('plate')) {
      // Nobody can see the map under a plan, so leave it until the plan is put away.
      if (!app.plate) atlas?.show(app.year, app.lens, picked, questOf(app)?.route?.paths);
      plan.draw();
      map.classList.toggle('planned', Boolean(app.plate));
      histomap.update(c, app.year, picked?.kind === 'realm' ? picked.id : -1, app.target, app.branch);
    }
  }
  if (parts.has('year') || parts.has('world')) {
    yearText.textContent = String(app.year);
    ageText.textContent = c ? links.ages(app.year) : '';
  }
  if (parts.has('year') || parts.has('page') || parts.has('world') || parts.has('names') || parts.has('plate')) drawPage();
  if (parts.has('year') || parts.has('lens') || parts.has('world') || parts.has('names')) drawLens();
  if (parts.has('run')) {
    drawStatus();
    drawHistories();
  }
  if (parts.has('page') && !picking && c && atlas && !app.busy) {
    // Following a link brings its subject into view, but never yanks the map if it is already there.
    const ref = selection();
    const stops = questOf(app)?.route?.stops;
    if (stops && stops.length > 1) atlas.focusProvinces(stops);
    const p = ref ? c.whereIs(ref, app.year) : -1;
    if (p >= 0) {
      const q = c.w.land[p];
      const [x, y] = atlas.camera.toScreen(q.x, q.y);
      if (x < 60 || y < 60 || x > atlas.camera.width - 60 || y > atlas.camera.height - 40) atlas.focusProvince(p, atlas.camera.scale);
    }
  }
  if (parts.has('page')) picking = false;
  if (!app.busy && !app.playing) saveSoon();
});

// --- Keys --------------------------------------------------------------------------------------------

document.addEventListener('keydown', (e) => {
  const t = e.target as HTMLElement;
  if (e.metaKey || e.ctrlKey || e.altKey || t.closest('input, textarea, select, dialog')) return;
  const n = Number(e.key);
  if (e.key === '/') search.focus();
  else if (e.key === ' ' && !t.closest('button, summary, a')) app.play();
  else if (e.key === '[') app.setYear(app.year - 10);
  else if (e.key === ']') app.setYear(app.year + 10);
  else if (e.key === 'Backspace') app.back();
  else if (n >= 1 && n <= LENSES.length) app.setLens(LENSES[n - 1].id);
  else if (e.key === 'Escape' && app.plate) app.setPlate(null);
  else if (e.key === 'Escape' && strip.classList.contains('tall')) setTall(false);
  else return;
  e.preventDefault();
});

// --- Begin -------------------------------------------------------------------------------------------

function start(): void {
  const link = fromHash(location.hash);
  const save = link ? recall(link) : shelf()[0];
  if (save) void app.forge(save.options, save.years, save);
  else void app.forge(DEFAULTS, 500);
}
addEventListener('hashchange', () => {
  const link = fromHash(location.hash);
  if (!link || (app.world && toHash(link) === toHash(app.save()))) return;
  const save = recall(link);
  void app.forge(save.options, save.years, save);
});
drawStatus();
drawPage();
drawLens();
void document.fonts.load("600 20px 'Archivo Variable'").then(() => {
  atlas?.reletter();
  histomap.relabel();
});
void document.fonts.load("italic 500 20px 'Brygada 1918 Variable'").then(() => atlas?.reletter());
start();

// Handles for the browser tests, and for the curious.
Object.assign(window, { worldforge: { app, forge: () => openForge(app, say), home: (tab: Tab) => app.home(tab), get atlas() { return atlas; } } });
