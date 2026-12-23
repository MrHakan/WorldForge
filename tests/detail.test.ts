import assert from 'node:assert/strict';
import { test } from 'node:test';
import { accountOf, battleOf, chaptersOf } from '../src/chronicle/battles.ts';
import { plain, type Rich } from '../src/chronicle/chronicle.ts';
import { lifeOf } from '../src/chronicle/lives.ts';
import { Countryside, marchesAt } from '../src/chronicle/places.ts';
import { townLife } from '../src/chronicle/town-life.ts';
import { drawBattle } from '../src/plans/battle.ts';
import { genesOf, portrait } from '../src/plans/portrait.ts';
import { drawTown } from '../src/plans/town.ts';
import { drawTree, rootOf } from '../src/plans/tree.ts';
import { chronicle, course, fingerprint, history } from './helpers.ts';

const w = history(420, [], { seed: 'd-1', size: 'medium' });
const c = chronicle(w);
const BAD = /undefined|NaN|Infinity|\[object| {2}|\.\.| ,|“”|\(\)| \.(?!\d)/;

function sound(text: Rich, what: string): void {
  const s = plain(text);
  // Two letters are enough for a name.
  assert.ok(s.length > 1, `${what} is empty`);
  assert.doesNotMatch(s, BAD, `${what}: ${s}`);
  assert.doesNotMatch(s, /^\p{Ll}/u, `${what} begins small: ${s}`);
  for (const part of text) if (typeof part !== 'string') assert.ok(c.exists(part.ref), `${what} links to nothing: ${JSON.stringify(part)}`);
}

test('every life can be told, at any point in it', () => {
  for (const p of w.people) {
    for (const year of [Math.max(0, p.born), p.born + 20, p.died, w.year]) {
      if (year < 0 || year > w.year) continue;
      lifeOf(c, p.id, year).forEach((x) => sound(x, `life of ${p.id} in ${year}`));
    }
    assert.ok(lifeOf(c, p.id, w.year).length > 0 || p.born > w.year, `nothing to say about ${p.id}`);
  }
});

test('nobody’s life is told before it happens', () => {
  const p = w.people.find((x) => x.born > 50 && x.father >= 0 && x.roles.some((r) => r.kind === 'ruler') && x.died > x.born + 50)!;
  const young = lifeOf(c, p.id, p.born + 5).map(plain).join(' ');
  for (const [, y] of young.matchAll(/\b(?:in|In) (\d{1,4})\b/g)) assert.ok(Number(y) <= p.born + 5, young);
  assert.deepEqual(lifeOf(c, p.id, p.born - 1), []);
});

test('accounts of battles agree with the record', () => {
  let seen = 0;
  for (const e of w.events) {
    const a = accountOf(c, e);
    assert.equal(a !== null, battleOf(c, e) !== null);
    if (!a) continue;
    seen++;
    a.text.forEach((x) => sound(x, `battle ${e.id}`));
    assert.ok(Math.abs(a.attacker.dead + a.defender.dead - a.battle.dead) <= 1);
    // The smallest skirmishes are rounded up to fifty a side.
    if (a.battle.dead > 100) for (const s of [a.attacker, a.defender]) assert.ok(s.dead < s.men, `${s.dead} of ${s.men} died in ${e.id}`);
    assert.doesNotMatch(drawBattle(c, a).svg, /NaN|undefined|Infinity/);
  }
  assert.ok(seen > 50, `${seen} battles`);
});

test('wars are told in order and only as far as they have gone', () => {
  for (const x of w.wars) {
    for (const year of [x.start, x.start + 2, w.year]) {
      const list = chaptersOf(c, x, year);
      list.forEach((k, i) => {
        sound(k.text, `war ${x.id}`);
        assert.ok(k.year <= year && (i === 0 || k.year >= list[i - 1].year));
      });
    }
  }
});

test('children take after their parents', () => {
  const kin = w.people.filter((p) => p.father >= 0 && p.mother >= 0);
  let [near, far] = [0, 0];
  kin.forEach((p, i) => {
    const mine = genesOf(c, p);
    const gap = (o: typeof p) => (['jaw', 'width', 'noseLong', 'eyes', 'brow'] as const).reduce((s, g) => s + Math.abs(mine[g] - genesOf(c, o)[g]), 0);
    near += gap(w.people[p.father]);
    far += gap(w.people[kin[(i * 37 + 11) % kin.length].father]);
  });
  assert.ok(near < far * 0.75, `${near} against ${far}`);
  for (const p of w.people.slice(0, 200)) for (const age of [1, 12, 30, 75]) assert.doesNotMatch(portrait(c, p.id, p.born + age, 60), /NaN|undefined|Infinity/);
});

test('a family tree shows its people once, with room between them', () => {
  let drawn = 0;
  for (const p of w.people.filter((x) => x.father >= 0).filter((_, i) => i % 9 === 0)) {
    const t = drawTree(c, rootOf(c, p.id), p.id, w.year);
    assert.ok(t.people.has(p.id), `${p.id} is missing from their own tree`);
    const shown = [...t.svg.matchAll(/data-person="(\d+)"/g)].map((m) => m[1]);
    assert.equal(new Set(shown).size, shown.length, `someone appears twice in the tree of ${p.id}`);
    assert.doesNotMatch(t.svg, /NaN|undefined|Infinity/);
    drawn++;
  }
  assert.ok(drawn > 20);
});

test('towns are full of people and never of nonsense', () => {
  for (const q of w.land) for (const year of [30, 230, 420]) {
    const what = `town ${q.id} in ${year}`;
    const t = townLife(c, q.id, year);
    for (const x of [...t.story, ...t.talk, ...[...t.buildings, ...t.quarters, ...t.lanes, ...t.guilds, ...t.folk].map((b) => b.text)]) sound(x, what);
    for (const f of t.folk) {
      sound(f.name, what);
      const p = f.person >= 0 ? w.people[f.person] : null;
      assert.ok(!p || (p.born <= year && (p.died < 0 || p.died > year)), `${plain(f.name)} is not alive in ${year}`);
    }
    const names = [...t.buildings, ...t.quarters, ...t.lanes].map((b) => b.name);
    for (const n of names) assert.doesNotMatch(n, BAD, what);
    assert.equal(new Set(t.quarters.map((x) => x.name)).size, t.quarters.length, `${what}: ${t.quarters.map((x) => x.name)}`);
    assert.equal(new Set(t.buildings.map((x) => x.key)).size, t.buildings.length, what);
    assert.equal(new Set(t.market.map((x) => x.name)).size, t.market.length, what);
  }
});

test('numbers on a town plan match the list beside it', () => {
  const p = w.land.map((q) => q.id).sort((a, b) => w.city[b] - w.city[a])[0];
  const t = townLife(c, p, 420);
  const marks = [...drawTown(c, p, 420).svg.matchAll(/class="mark" data-room="(\d+)"/g)].map((m) => Number(m[1]));
  assert.equal(new Set(marks).size, marks.length);
  assert.ok(marks.every((m) => m < t.buildings.length));
  assert.ok(marks.length > t.buildings.length * 0.8, `only ${marks.length} of ${t.buildings.length} buildings are on the plan`);
});

test('the countryside stands on its own ground', () => {
  const land = new Countryside(c);
  for (const year of [0, 150, 420]) {
    const list = land.at(c, year);
    assert.ok(list.length > w.n, `${list.length} things in ${year}`);
    for (const s of list) {
      const cell = Math.floor(s.y) * w.geo.w + Math.floor(s.x);
      assert.ok(s.x >= 0 && s.y >= 0 && s.x < w.geo.w && s.y < w.geo.h, `${s.kind} off the map`);
      if (s.kind === 'village') assert.ok(w.geo.province[cell] < w.n, `village ${s.name} in the sea`);
      assert.doesNotMatch(`${s.name} ${s.note}`, /undefined|NaN|\[object/);
      if (s.ref) assert.ok(c.exists(s.ref));
    }
  }
  // Villages stay put. More people means more of them.
  const at = (year: number) => new Set(land.at(c, year).filter((s) => s.kind === 'village').map((s) => `${s.x},${s.y}`));
  assert.ok(at(420).size > at(20).size);
});

test('armies march from land their side held', () => {
  let n = 0;
  for (let year = 60; year <= 420; year += 20) for (const m of marchesAt(c, year)) {
    n++;
    assert.notEqual(m.from, m.to);
    assert.ok(w.land[m.from].links.some((l) => l.to === m.to));
  }
  assert.ok(n > 10);
});

test('looking closely does not disturb history', () => {
  const o = { seed: 'd-2' };
  const calm = history(300, [], o);
  const watched = history(150, [], o);
  const eye = chronicle(watched);
  for (const q of watched.land) townLife(eye, q.id, 150);
  new Countryside(eye).at(eye, 150);
  for (const p of watched.people) lifeOf(eye, p.id, 150);
  for (const e of watched.events) accountOf(eye, e);
  const after = history(300, [], o, (now) => {
    if (now.year % 50) return;
    const see = chronicle(now);
    for (const q of now.land) townLife(see, q.id, now.year);
    new Countryside(see).at(see, now.year);
    for (const p of now.people) portrait(see, p.id, now.year, 60);
  });
  assert.equal(course(after), course(calm));
  assert.equal(fingerprint(after), fingerprint(calm));
});

test('names typed by the player are escaped wherever they are drawn', () => {
  const mine = chronicle(w);
  const nasty = '<img src=x onerror=alert(1)>"\'&';
  const e = w.events.find((x) => accountOf(c, x))!;
  const { battle } = battleOf(c, e)!;
  for (const id of [battle.attacker, battle.defender]) mine.aliases.set(mine.keyOf({ kind: 'realm', id }), nasty);
  const p = w.people.find((x) => x.father >= 0 && x.children.length > 0)!;
  for (const x of [battle.attackerCommander, battle.defenderCommander, p.id, p.father]) mine.aliases.set(mine.keyOf({ kind: 'person', id: x }), nasty);
  const town = w.land.map((q) => q.id).sort((a, b) => w.city[b] - w.city[a])[0];
  for (const x of w.works) mine.aliases.set(mine.keyOf({ kind: 'work', id: x.id }), nasty);
  for (const q of w.land) if (q.id !== town) mine.aliases.set(`province:${q.id}`, nasty);
  for (const svg of [drawBattle(mine, accountOf(mine, e)!).svg, drawTree(mine, rootOf(mine, p.id), p.id, 420).svg, portrait(mine, p.id, 420, 60), drawTown(mine, town, 420).svg]) {
    assert.doesNotMatch(svg, /<img|"'/);
  }
});
