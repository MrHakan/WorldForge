import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agesOf } from '../src/chronicle/ages.ts';
import { plain } from '../src/chronicle/chronicle.ts';
import { houseArms, realmArms } from '../src/chronicle/heraldry.ts';
import { count, describe, subject } from '../src/chronicle/prose.ts';
import { threadsAt } from '../src/chronicle/threads.ts';
import type { EventKind } from '../src/sim/types.ts';
import { chronicle, history } from './helpers.ts';

const worlds = [history(600, [], { seed: 'c-1' }), history(450, [{ kind: 'plague', year: 200, province: 5 }], { seed: 'c-2', shape: 'twins' })];

test('every event can be told', () => {
  const kinds = new Set<EventKind>();
  for (const w of worlds) {
    const c = chronicle(w);
    for (const e of w.events) {
      kinds.add(e.kind);
      const told = describe(c, e);
      for (const text of [plain(told), plain(subject(c, e))]) {
        assert.doesNotMatch(text, /undefined|NaN|null|\[object| {2}|\.\.|^[a-z]{0}$/, `${e.kind}: ${text}`);
      }
      assert.match(plain(told), /^[\p{Lu}\d].*[.]$/su, `${e.kind}: ${plain(told)}`);
      for (const part of told) if (typeof part !== 'string') assert.ok(c.exists(part.ref), `${e.kind} links to ${part.ref.kind} ${part.ref.id}`);
    }
  }
  assert.ok(kinds.size > 38, `only ${kinds.size} kinds of event were seen`);
});

test('events are filed under everyone they concern', () => {
  const c = chronicle(worlds[0]);
  const e = c.w.events.find((x) => x.kind === 'annexation')!;
  assert.ok(c.eventsOf({ kind: 'realm', id: e.realm! }).includes(e));
  assert.ok(c.eventsOf({ kind: 'realm', id: e.foe! }).includes(e));
  assert.ok(c.effectsOf(c.w.events[e.causes[0]]).includes(e));
});

test('ages cover the whole of history, once, under different names', () => {
  for (const w of worlds) {
    const ages = agesOf(chronicle(w));
    assert.equal(ages[0].from, 0);
    assert.equal(ages[ages.length - 1].to, w.year);
    for (let i = 1; i < ages.length; i++) assert.equal(ages[i].from, ages[i - 1].to);
    assert.equal(new Set(ages.map((a) => a.name)).size, ages.length);
  }
});

test('there are loose ends to pick up in most years', () => {
  const c = chronicle(worlds[0]);
  let found = 0;
  for (let y = 150; y <= 600; y += 30) {
    const list = threadsAt(c, y);
    found += list.length ? 1 : 0;
    for (const t of list) assert.doesNotMatch(plain(t.body), /undefined|NaN/);
  }
  assert.ok(found > 12);
});

test('nobody is called “the Great” while still alive', () => {
  const c = chronicle(worlds[0]);
  const p = c.w.people.find((x) => x.epithet && x.died > 0)!;
  c.now = p.died - 1;
  assert.doesNotMatch(c.person(p.id, true).text, new RegExp(p.epithet!));
  c.now = p.died;
  assert.match(c.person(p.id, true).text, new RegExp(p.epithet!));
});

test('names given by the player replace the old ones everywhere', () => {
  const w = worlds[0];
  const c = chronicle(w);
  const r = w.realms.find((x) => x.claimantOf < 0 && x.reigns.length > 3)!;
  c.aliases.set(c.keyOf({ kind: 'realm', id: r.id }), 'Elsewhere');
  assert.equal(c.land(r.id).text, 'Elsewhere');
  assert.match(c.realm(r.id).text, /Elsewhere/);
});

test('arms never set metal on metal or colour on colour', () => {
  const metals = ['Or', 'Argent'];
  for (const w of worlds) {
    for (const a of [...w.realms.map((r) => realmArms(w, r)), ...w.houses.map((x) => houseArms(w, x))]) {
      const used = [...a.blazon.matchAll(/\b(Or|Argent|Gules|Azure|Vert|Sable|Purpure)\b/g)].map((m) => m[1]);
      assert.ok(used.length >= 2, a.blazon);
      assert.notEqual(metals.includes(used[0]), metals.includes(used[1]), a.blazon);
    }
  }
});

test('numbers are rounded for reading', () => {
  assert.equal(count(1234), '1,200');
  assert.equal(count(45678), '46,000');
  assert.equal(count(2_340_000), '2.3 million');
});
