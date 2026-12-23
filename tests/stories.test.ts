import assert from 'node:assert/strict';
import { test } from 'node:test';
import { plain, type Rich } from '../src/chronicle/chronicle.ts';
import { questText, siteText } from '../src/chronicle/handout.ts';
import { layoutOf } from '../src/chronicle/layout.ts';
import { questFor, routeBetween } from '../src/chronicle/quests.ts';
import { depthOf, hoard, roomsOf, type SiteKind } from '../src/chronicle/sites.ts';
import { threadsAt, type ThreadKind } from '../src/chronicle/threads.ts';
import { drawDungeon } from '../src/plans/dungeon.ts';
import { wallsOf } from '../src/chronicle/town-life.ts';
import { drawTown } from '../src/plans/town.ts';
import { chronicle, fingerprint, history } from './helpers.ts';

const w = history(480, [], { seed: 's-1', size: 'medium' });
const c = chronicle(w);
const clean = (text: string, where: string) => assert.doesNotMatch(text, /undefined|NaN|null|\[object| {2}|(?<!\.)\.\.(?!\.)|[a-z][.?!] [a-z]/, `${where}: ${text}`);

test('telling stories does not disturb history', () => {
  const before = fingerprint(w);
  for (const t of threadsAt(c, 300)) questFor(c, t.key, 300);
  for (const s of c.sites) roomsOf(c, s, 480, 0);
  assert.equal(fingerprint(w), before);
});

test('every loose end can be followed to more than one ending', () => {
  const kinds = new Set<ThreadKind>();
  const changes = new Set<string>();
  for (let y = 90; y <= 480; y += 15) {
    c.now = y;
    for (const t of threadsAt(c, y)) {
      kinds.add(t.kind);
      const q = questFor(c, t.key, y)!;
      const where = `${t.kind} in ${y}`;
      const say = (r: Rich) => {
        clean(plain(r), where);
        for (const part of r) if (typeof part !== 'string') assert.ok(c.exists(part.ref), where);
      };
      const scenes = new Map(q.scenes.map((s) => [s.id, s]));
      assert.equal(scenes.size, q.scenes.length, `${where}: scene ids are unique`);
      assert.ok(q.scenes.filter((s) => s.end).length >= 2, `${where}: at least two endings`);
      for (const s of q.scenes) {
        say(s.text);
        s.if?.forEach((k) => say(k.text));
        assert.equal(Boolean(s.end), s.choices.length === 0, `${where}: ${s.id} either goes on or ends`);
        for (const k of s.choices) assert.ok(scenes.has(k.to), `${where}: ${s.id} leads to ${k.to}, which does not exist`);
        if (s.end?.change) {
          assert.ok(s.end.name, `${where}: ${s.id} needs a name to become history`);
          assert.ok(s.end.change.province >= 0 && s.end.change.province < w.n);
          changes.add(s.end.change.kind);
        }
      }
      // No loops: any run of choices finishes.
      const depth = (id: string, seen: string[]): number => {
        assert.ok(!seen.includes(id), `${where}: ${[...seen, id].join(' > ')} goes round in a circle`);
        return Math.max(0, ...scenes.get(id)!.choices.map((k) => 1 + depth(k.to, [...seen, id])));
      };
      assert.ok(depth('start', []) >= 4, where);
      if (q.patron.person >= 0) {
        const p = w.people[q.patron.person];
        assert.ok(p.born <= y && (p.died < 0 || p.died > y), `${where}: ${p.name} is alive to ask`);
      }
      q.talk.forEach((k) => say(k.answer));
      clean(questText(c, q, y).replace(/\n+/g, '\n'), where);
      assert.deepEqual(questFor(c, t.key, y), q, 'the same quest is told the same way twice');
    }
  }
  assert.ok(kinds.size >= 9, `only ${[...kinds].join(', ')}`);
  assert.ok(changes.size >= 4);
});

test('a journey follows real roads', () => {
  const r = routeBetween(c, 0, w.n - 1)!;
  assert.equal(r.stops[0], 0);
  assert.equal(r.stops[r.stops.length - 1], w.n - 1);
  r.paths.forEach((p, i) => assert.ok(w.land[r.stops[i]].links.some((l) => l.to === r.stops[i + 1] && l.path === p)));
  assert.equal(routeBetween(c, 3, 3)!.days, 0);
});

test('every room underground can be reached, and none overlap', () => {
  for (const kind of ['undercity', 'crypt', 'barrow', 'ruin', 'shrine', 'buried'] as SiteKind[]) {
    for (let key = 1; key < 90; key++) {
      const plan = layoutOf(key * 7919, kind, key % 3);
      const n = plan.rooms.length;
      assert.ok(n >= 4, `${kind} ${key} has ${n} rooms`);
      const taken = new Map<string, number>();
      plan.rooms.forEach((r, i) => {
        for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
          assert.ok(!taken.has(`${x},${y}`), `${kind} ${key}: rooms ${taken.get(`${x},${y}`)} and ${i} overlap`);
          taken.set(`${x},${y}`, i);
        }
      });
      const seen = new Set([0]);
      for (const i of seen) for (const p of plan.passages) {
        if (p.a === i) seen.add(p.b);
        if (p.b === i) seen.add(p.a);
      }
      assert.equal(seen.size, n, `${kind} ${key}: some rooms cannot be reached`);
      assert.deepEqual(plan.rooms.map((r) => r.n).sort((a, b) => a - b), plan.rooms.map((_, i) => i));
      assert.equal(plan.rooms[0].n, 0, 'the way in is number one');
    }
  }
});

test('ruins hold what history left in them', () => {
  const kinds = new Set(c.sites.map((s) => s.kind));
  assert.ok(kinds.size >= 4, [...kinds].join());
  for (const s of c.sites) {
    for (let level = 0; level < depthOf(c, s, w.year); level++) {
      const { plan, chambers } = roomsOf(c, s, w.year, level);
      assert.equal(chambers.length, plan.rooms.length);
      for (const x of chambers) clean(plain(x.text), `${s.kind} ${x.name}`);
      const { svg } = drawDungeon(c, s, w.year, level);
      assert.doesNotMatch(svg, /NaN|undefined|Infinity/);
    }
    clean(siteText(c, s, w.year).replace(/\n+/g, '\n').replace(/^\d+\. /gm, ''), s.kind);
  }
  const crypt = c.sites.find((s) => s.kind === 'crypt')!;
  const buried = roomsOf(c, crypt, w.year, 0).chambers.flatMap((x) => x.text).filter((p) => typeof p !== 'string' && p.ref.kind === 'person');
  const rulers = new Set(w.realms[crypt.of].reigns.map((r) => r.person));
  assert.ok(buried.length >= 3);
  for (const p of buried) if (typeof p !== 'string') assert.ok(rulers.has(p.ref.id), `${p.text} ruled there`);
});

test('a lost treasure lies in one place until it is found', () => {
  let checked = 0;
  for (const x of w.works) {
    if (x.kind !== 'treasure') continue;
    x.holders.forEach((k, i) => {
      if (k.realm >= 0) return;
      const until = x.holders[i + 1]?.from ?? w.year + 1;
      const at = (y: number) => c.sites.filter((s) => s.year <= y && hoard(c, s, y).includes(x));
      const spots = at(Math.min(until - 1, w.year));
      assert.ok(spots.length <= 1, `${x.name} is in ${spots.length} places`);
      if (until <= w.year) assert.equal(at(until).length, 0, `${x.name} was found in ${until} and is still there`);
      checked += spots.length;
    });
  }
  assert.ok(checked > 0, 'no treasure is hidden anywhere in this world');
});

test('new history adds ruins without renumbering old ones', () => {
  const early = chronicle(history(300, [], { seed: 's-1', size: 'medium' })).sites;
  assert.ok(early.length > 3);
  early.forEach((s, i) => assert.equal(c.sites[i].key, s.key));
});

test('a town grows where it stands', () => {
  const p = w.land.map((q) => q.id).sort((a, b) => w.city[b] - w.city[a])[0];
  const houses = (y: number) => new Set(drawTown(c, p, y).svg.match(/<path d="([^"]*)" class="house"/)![1].split('Z').filter(Boolean));
  const [young, old] = [houses(120), houses(480)];
  assert.ok(old.size > young.size * 1.5, `${young.size} houses became ${old.size}`);
  const kept = [...young].filter((x) => old.has(x)).length;
  assert.ok(kept / young.size > 0.7, `only ${kept} of ${young.size} old lots are still there`);
  assert.ok(wallsOf(c, p, 480).length > 0);
  assert.deepEqual(drawTown(c, p, 480), drawTown(c, p, 480));
  for (const q of w.land.slice(0, 60)) assert.doesNotMatch(drawTown(c, q.id, 400).svg, /NaN|undefined|Infinity/);
});

test('a name the player typed cannot become markup', () => {
  const mine = chronicle(w);
  const p = w.land.map((q) => q.id).sort((a, b) => w.city[b] - w.city[a])[0];
  for (const l of w.land[p].links) mine.aliases.set(`province:${l.to}`, '<img src=x onerror=alert(1)>"\'&');
  const { svg } = drawTown(mine, p, 480);
  assert.doesNotMatch(svg, /<img/);
  assert.match(svg, /&#60;img/);
});
