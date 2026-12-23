// Drives the built site in Chromium, under the same sub-path GitHub Pages serves it from.
// Run `npm run build` first. Name part of a case to run only that one.
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { chromium, devices } from 'playwright';
import { preview } from 'vite';

const server = await preview({ base: '/WorldForge/', preview: { port: Number(process.env.PORT) || 4187, host: '127.0.0.1' }, logLevel: 'error' });
const HOME = new URL('/WorldForge/', server.resolvedUrls.local[0]).href;
const WORLD = '#seed=browser-1&size=small&years=160';
const OUT = 'test-results';
await mkdir(OUT, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

/** Leaves the page without WebGL. Also spares tests that do not look at the map from drawing it in software. */
const noWebGL = () => {
  const real = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (kind, ...rest) {
    return kind === 'webgl2' ? null : real.call(this, kind, ...rest);
  };
};
const ready = (page) => page.waitForFunction(() => window.worldforge?.app.world && !window.worldforge.app.busy, null, { timeout: 60000 });
const app = (page, f, arg) => page.evaluate(`(${f})(window.worldforge.app, ${JSON.stringify(arg ?? null)})`);

async function open(options, url = HOME + WORLD, before) {
  const context = await browser.newContext({ acceptDownloads: true, ...options });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  if (before) await page.addInitScript(before);
  await page.goto(url);
  await ready(page);
  return { page, errors, context };
}

const cases = {
  async 'explore, name, change and keep a world'() {
    // A small window: this browser draws the map in software, and time goes with area.
    const { page, errors, context } = await open({ viewport: { width: 1000, height: 620 } });
    assert.match(await page.title(), /^\S.* · WorldForge$/);
    assert.equal(await page.locator('.clock-year').textContent(), '160');

    // The map shows land and sea, not one flat colour.
    await page.waitForTimeout(500);
    const colours = await page.evaluate(() => {
      const { atlas } = window.worldforge;
      return atlas.toImage(400).then(createImageBitmap).then((img) => {
        const c = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }).getContext('2d');
        c.drawImage(img, 0, 0);
        const d = c.getImageData(0, 0, img.width, img.height).data;
        const seen = new Set();
        for (let i = 0; i < d.length; i += 4 * 37) seen.add((d[i] >> 4) * 256 + (d[i + 1] >> 4) * 16 + (d[i + 2] >> 4));
        return seen.size;
      });
    });
    assert.ok(colours > 40, `the map uses ${colours} colours`);

    // Clicking a capital opens its page.
    const seat = await page.evaluate(() => {
      const { app: a, atlas } = window.worldforge;
      const p = a.world.land[a.chronicle.realmsAt(160)[0].capital];
      const [x, y] = atlas.camera.toScreen(p.x, p.y, a.geo.height[Math.floor(p.y) * a.geo.w + Math.floor(p.x)]);
      return { x, y, name: a.chronicle.place(p.id).text };
    });
    await page.mouse.click(seat.x, seat.y);
    await page.waitForFunction((n) => document.querySelector('.page h2')?.textContent === n, seat.name);

    // Give it a name and a note.
    await page.getByRole('button', { name: 'Rename' }).click();
    await page.keyboard.type('Newhaven');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('.page h2')?.textContent === 'Newhaven');
    await page.locator('.notes summary').click();
    await page.locator('.notes textarea').fill('The bell under the harbour.');

    // Move through time from the keyboard.
    await page.locator('.strip-host canvas').last().focus();
    await page.keyboard.press('PageDown');
    await page.keyboard.press('ArrowLeft');
    await page.waitForFunction(() => document.querySelector('.clock-year').textContent === '109');
    await page.keyboard.press('End');
    await page.locator('.lettering').focus();
    await page.keyboard.press('4');
    await page.waitForFunction(() => document.querySelector('[data-lens=faiths]').getAttribute('aria-checked') === 'true');
    await page.keyboard.press('1');

    // Search finds the new name.
    await page.keyboard.press('/');
    await page.keyboard.type('newhav');
    await page.locator('.found li').first().waitFor();
    assert.match(await page.locator('.found li').first().textContent(), /Newhaven/);
    await page.keyboard.press('Enter');

    // Everything survives a reload of the same address.
    await page.waitForTimeout(1300);
    await page.reload();
    await ready(page);
    assert.equal(await app(page, (a) => [...a.names.values()].join()), 'Newhaven');
    assert.equal(await app(page, (a) => [...a.notes.values()].join()), 'The bell under the harbour.');

    // Change history, compare, and go back.
    await app(page, (a) => {
      a.setYear(100);
      a.look({ kind: 'realm', id: a.chronicle.realmsAt(100)[0].id });
    });
    await page.locator('.what-if summary').click();
    await page.locator('.what-if button', { hasText: 'conqueror' }).click();
    await page.waitForFunction(() => window.worldforge.app.timelines.length === 2);
    await ready(page);
    await page.locator('.compare').waitFor();
    assert.equal(await page.locator('.histories [role=tab]').count(), 2);
    await page.screenshot({ path: `${OUT}/what-if.png` });
    await page.getByRole('tab', { name: 'As it was' }).click();
    await ready(page);
    assert.equal(await app(page, (a) => a.active), 0);

    // Save to a file, and open that file in a browser that has never seen the world.
    await page.getByRole('button', { name: /^Menu/ }).click();
    const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Save a world file/ }).click()]);
    const path = `${OUT}/world.json`;
    await file.saveAs(path);
    assert.equal(JSON.parse(await readFile(path, 'utf8')).timelines.length, 2);
    const print = (p) => app(p, (a) => a.world.events.map((e) => `${e.year}${e.kind}${e.province}`).join('|'));
    const original = await print(page);
    const other = await open({ viewport: { width: 1280, height: 800 } }, `${HOME}#seed=elsewhere&size=small&years=20`, noWebGL);
    await other.page.evaluate(() => window.worldforge.forge());
    await other.page.locator('dialog input[type=file]').setInputFiles(path);
    await other.page.waitForFunction(() => window.worldforge.app.options.seed === 'browser-1');
    await ready(other.page);
    assert.equal(await print(other.page), original);
    assert.equal(await app(other.page, (a) => [...a.names.values()].join()), 'Newhaven');
    assert.deepEqual([...errors, ...other.errors], []);
    await other.context.close();
    await context.close();
  },

  async 'every page of the reader opens'() {
    const { page, errors, context } = await open({ viewport: { width: 1280, height: 800 } }, `${HOME}#seed=browser-2&size=small&years=320`, noWebGL);
    const blank = await page.evaluate(async () => {
      const { app: a } = window.worldforge;
      const w = a.world;
      const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const bad = [];
      const check = async (what) => {
        await frame();
        const text = document.querySelector('.page').innerText;
        if (text.length < 25 || /undefined|NaN|\[object/.test(text)) bad.push(`${what}: ${text.slice(0, 200)}`);
      };
      const sizes = { realm: w.realms.length, province: w.n, person: w.people.length, house: w.houses.length, culture: w.cultures.length, faith: w.faiths.length, war: w.wars.length, work: w.works.length, plague: w.plagues.length, event: w.events.length, site: a.chronicle.sites.length };
      for (const [kind, n] of Object.entries(sizes)) for (const at of [0, 0.37, 0.71, 0.999]) if (n) {
        a.look({ kind, id: Math.floor(n * at) });
        await check(`${kind} ${Math.floor(n * at)}`);
      }
      for (const tab of ['now', 'chronicle', 'threads', 'index']) for (const year of [0, 60, 320]) {
        a.setYear(year);
        a.home(tab);
        await check(`${tab} in ${year}`);
      }
      return bad;
    });
    assert.deepEqual(blank, []);
    assert.deepEqual(errors, []);
    await context.close();
  },

  async 'follow a quest, go underground, see a town'() {
    const { page, errors, context } = await open({ viewport: { width: 1100, height: 760 } }, `${HOME}#seed=browser-3&size=small&years=260`, noWebGL);
    // Walk a quest to an ending that changes something, and let it.
    await page.getByRole('button', { name: 'Loose ends' }).click();
    await page.locator('.threads button').first().waitFor();
    const quests = await page.locator('.threads button').count();
    assert.ok(quests > 0, 'there is something to follow');
    let changed = false;
    for (let q = 0; q < quests && !changed; q++) {
      await page.locator('.threads button').nth(q).click();
      await page.locator('.choices button').first().waitFor();
      for (let i = 0; i < 12 && (await page.locator('.choices button').count()); i++) {
        const told = await page.locator('.tale h4').count();
        await page.locator('.choices button').first().click();
        await page.waitForFunction((n) => document.querySelectorAll('.tale h4').length > n, told);
      }
      await page.locator('.ending').waitFor();
      changed = (await page.getByRole('button', { name: 'Make it history' }).count()) > 0;
      if (!changed) {
        await page.getByRole('button', { name: 'Previous page' }).click();
        await page.locator('.threads').waitFor();
      }
    }
    assert.ok(changed, 'some quest can change history');
    const [text] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save the whole quest as text' }).click()]);
    await text.saveAs(`${OUT}/quest.md`);
    assert.match(await readFile(`${OUT}/quest.md`, 'utf8'), /^# .+[\s\S]*## Scenes[\s\S]*An ending/);
    await page.getByRole('button', { name: 'Make it history' }).click();
    await page.waitForFunction(() => window.worldforge.app.timelines.length === 2);
    await ready(page);
    assert.equal(await app(page, (a) => a.world.events.filter((e) => e.kind === 'intervention').length), 1);
    assert.deepEqual(await app(page, (a) => a.timelines.map((t) => t.world.year)), [320, 320], 'both histories run on far enough to compare');

    // A ruin shows its plan, and the plan and the key point at each other.
    await app(page, (a) => a.look({ kind: 'site', id: a.chronicle.sites.length - 1 }));
    await page.locator('.plan svg .mark').first().waitFor();
    const rooms = await page.locator('.rooms li').count();
    assert.equal(await page.locator('.plan svg .mark').count(), rooms);
    await page.locator('.plan svg .mark').nth(1).click();
    await page.locator('.rooms li.lit').waitFor();
    await page.screenshot({ path: `${OUT}/ruin.png` });
    await page.getByRole('button', { name: 'Back to the map' }).click();
    await page.locator('.plan').waitFor({ state: 'hidden' });

    // A town plan follows the timeline.
    await app(page, (a) => a.look({ kind: 'province', id: a.world.realms[[...a.world.activeRealms][0]].capital }));
    await page.getByRole('button', { name: 'See the town' }).click();
    const lots = () => page.evaluate(() => document.querySelector('.plan .house').getAttribute('d').length);
    await page.locator('.plan .house').waitFor({ state: 'attached' });
    const grown = await lots();
    await app(page, (a) => a.setYear(40));
    await page.waitForFunction(() => /year 40$/.test(document.querySelector('.plan .caption').textContent));
    assert.ok((await lots()) < grown, 'the town was smaller once');

    // Its numbers and the list beside it point at each other, and its page is about life there.
    await app(page, (a) => a.setYear(260));
    await page.waitForFunction(() => /year 260$/.test(document.querySelector('.plan .caption').textContent));
    await page.locator('.plan svg .mark').first().click();
    await page.locator('.rooms li.lit').waitFor();
    assert.ok((await page.locator('.market tr').count()) >= 2, 'there is something to buy');
    assert.ok((await page.locator('.folk li').count()) >= 4, 'somebody lives here');
    await page.screenshot({ path: `${OUT}/town.png` });
    await page.keyboard.press('Escape');
    await page.locator('.plan').waitFor({ state: 'hidden' });
    assert.deepEqual(errors, []);
    await context.close();
  },

  async 'meet a family and follow a war'() {
    const { page, errors, context } = await open({ viewport: { width: 1200, height: 800 } }, `${HOME}#seed=browser-4&size=small&years=300`, noWebGL);
    // A ruler has a face, a life and a family that can be walked through.
    await app(page, (a) => a.look({ kind: 'person', id: a.world.people.find((p) => p.father >= 0 && p.children.length > 1 && p.died > 0 && p.roles.some((r) => r.kind === 'ruler')).id }));
    await page.locator('.page-head .portrait').waitFor();
    await page.getByRole('button', { name: 'Family tree' }).click();
    await page.locator('.plan .kin').first().waitFor();
    const shown = () => app(page, (a) => a.page.ref.id);
    const before = await shown();
    const other = await page.evaluate((id) => [...document.querySelectorAll('.plan .kin')].map((k) => Number(k.dataset.person)).find((k) => k !== id), before);
    await page.locator(`.plan .kin[data-person="${other}"]`).click();
    await page.waitForFunction((id) => window.worldforge.app.page.ref.id === id, other);
    await page.locator('.plan .kin').first().waitFor();
    await page.screenshot({ path: `${OUT}/family.png` });
    await page.getByRole('button', { name: 'Back to the map' }).click();

    // A war is told year by year, and each year leads to the field.
    await app(page, (a) => a.look({ kind: 'war', id: a.world.wars.filter((x) => x.end > 0).sort((x, y) => y.battles.length - x.battles.length)[0].id }));
    await page.locator('.chapters li').nth(1).waitFor();
    const year = Number(await page.locator('.chapters h4 button').nth(1).textContent());
    await page.locator('.chapters h4 button').nth(1).click();
    await page.waitForFunction((y) => document.querySelector('.clock-year').textContent === String(y), year);
    await page.getByRole('button', { name: /^Plan of the/ }).first().click();
    await page.locator('.plan:not([hidden]) .side-name').first().waitFor();
    assert.equal(await page.locator('.plan .side-name').count(), 2);
    assert.equal(await page.locator('.page .face').count(), 2);
    await page.screenshot({ path: `${OUT}/battle.png` });
    assert.deepEqual(errors, []);
    await context.close();
  },

  async 'lean in to the map'() {
    const { page, errors, context } = await open({ viewport: { width: 900, height: 600 } });
    assert.match(await page.locator('.scale').textContent(), /^\d+ km$/);
    const far = await page.evaluate(() => window.worldforge.atlas.overlay.spots.length);
    const spot = await page.evaluate(async () => {
      const { app: a, atlas } = window.worldforge;
      const e = a.world.events.find((x) => x.kind === 'castle built');
      const p = a.world.land[e.province];
      atlas.camera.go(p.x, p.y, atlas.camera.fit * 8, 0);
      atlas.touch();
      await new Promise((r) => setTimeout(r, 1500));
      const at = atlas.overlay.spots.find((s) => s.spot.ref?.kind === 'event' && s.y > 40 && s.y < atlas.camera.height - 40 && s.x > 300 && s.x < atlas.camera.width - 70);
      const kinds = [...new Set(atlas.overlay.spots.map((s) => s.spot.kind))];
      return { kinds, at: at && { x: at.x, y: at.y, id: at.spot.ref.id, name: at.spot.name || at.spot.note } };
    });
    assert.equal(far, 0, 'from afar the map stays plain');
    assert.ok(spot.kinds.includes('village') && spot.kinds.length >= 3, spot.kinds.join());
    assert.ok(spot.at, 'something to click');
    await page.mouse.move(spot.at.x, spot.at.y);
    await page.waitForFunction((n) => document.querySelector('.map-tip b')?.textContent === n, spot.at.name);
    await page.mouse.click(spot.at.x, spot.at.y);
    await page.waitForFunction((id) => window.worldforge.app.page.ref?.kind === 'event' && window.worldforge.app.page.ref.id === id, spot.at.id);
    await page.screenshot({ path: `${OUT}/close.png` });
    assert.deepEqual(errors, []);
    await context.close();
  },

  async 'fits a phone'() {
    const { page, errors, context } = await open(devices['iPhone 13']);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(wide <= 0, `the page is ${wide}px too wide`);
    for (const s of ['.map', '.strip', '.folio', '.lenses']) assert.ok(await page.locator(s).isVisible(), s);
    await page.locator('.play').tap();
    await page.waitForFunction(() => window.worldforge.app.world.year > 162);
    await page.locator('.play').tap();
    await page.screenshot({ path: `${OUT}/phone.png` });
    assert.deepEqual(errors, []);
    await context.close();
  },

  async 'still reads without WebGL'() {
    const { page, context } = await open({ viewport: { width: 1280, height: 800 } }, HOME + WORLD, noWebGL);
    assert.match(await page.locator('.no-map').textContent(), /needs WebGL 2/);
    await page.getByRole('button', { name: 'Chronicle' }).click();
    assert.ok((await page.locator('.annals li').count()) > 0);
    await context.close();
  },
};

let failed = 0;
const wanted = process.argv[2] ?? '';
for (const [name, run] of Object.entries(cases)) {
  if (!name.includes(wanted)) continue;
  const start = performance.now();
  try {
    await run();
    console.log(`ok   ${name} (${((performance.now() - start) / 1000).toFixed(1)}s)`);
  } catch (error) {
    failed++;
    console.error(`FAIL ${name}\n${error.stack}`);
  }
}
await browser.close();
await server.close();
process.exit(failed ? 1 : 0);
