import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import type { SaveFile } from '../src/ui/app.ts';
import { discard, fromHash, keep, parseSave, recall, shelf, toHash } from '../src/ui/storage.ts';

const store = new Map<string, string>();
globalThis.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) } as unknown as Storage;
beforeEach(() => store.clear());

const save = (over: Partial<SaveFile> = {}): SaveFile => ({
  format: 'worldforge', version: 6, name: 'Somewhere', options: { seed: 'salt & sea', shape: 'twins', size: 'small', climate: 'warm' }, years: 640, at: 312, active: 1,
  timelines: [{ name: 'As it was', changes: [] }, { name: 'Plague in Kar, 200', changes: [{ kind: 'plague', year: 200, province: 14 }, { kind: 'war', year: 250, province: 3, target: 9 }] }],
  names: { 'realm:123': 'Elsewhere' }, notes: { 'province:4': 'A door here.' }, ...over,
});

test('a file comes back as it was saved', () => {
  assert.deepEqual(parseSave(JSON.stringify(save())), save());
});

test('a link carries the world, the year and the changes', () => {
  const s = fromHash(toHash(save()))!;
  assert.deepEqual(s.options, save().options);
  assert.equal(s.years, 640);
  assert.equal(s.at, 312);
  assert.deepEqual(s.timelines[s.active], save().timelines[1]);
  assert.equal(fromHash('#'), null);
});

test('files from outside are not trusted', () => {
  assert.throws(() => parseSave('not json'), /not a WorldForge world/);
  assert.throws(() => parseSave('{"a":1}'), /not a WorldForge 6 world/);
  assert.throws(() => parseSave('null'), /not a WorldForge 6 world/);
  assert.throws(() => parseSave(JSON.stringify({ schemaVersion: 1, settings: { seed: 'EMBER-CROWN-01' } })), /older WorldForge.*EMBER-CROWN-01/);
  const odd = parseSave(JSON.stringify({ format: 'worldforge', version: 6, options: { seed: 7, shape: 'cube' }, years: 1e9, at: -4, active: 50, timelines: [{ changes: [{ kind: 'nonsense' }, { kind: 'death', year: 'x', province: 2 }, null].filter(Boolean) }], names: { a: 5, b: 'ok' }, notes: [] }));
  assert.equal(odd.options.shape, 'continent');
  assert.equal(odd.years, 5000);
  assert.equal(odd.at, 0);
  assert.equal(odd.active, 0);
  assert.equal(odd.timelines[0].changes.length, 1);
  assert.deepEqual(odd.names, { b: 'ok' });
  assert.equal(fromHash('#seed=x&years=-5&change=boom.1.2~death.9')!.timelines.length, 2);
});

test('opening a link to a known world brings back its names and notes', () => {
  keep(save());
  const s = recall(fromHash(toHash(save({ at: 100 })))!);
  assert.equal(s.at, 100);
  assert.equal(s.active, 1);
  assert.deepEqual(s.notes, save().notes);
  const other = recall(fromHash(toHash(save({ timelines: [{ name: 'As it was', changes: [] }, { name: 'New', changes: [{ kind: 'death', year: 9, province: 1 }] }] })))!);
  assert.equal(other.timelines.length, 3);
  assert.equal(other.timelines[other.active].name, 'New');
});

test('the shelf keeps worked-on worlds when it runs out of room', () => {
  keep(save());
  for (let i = 0; i < 40; i++) keep(save({ options: { ...save().options, seed: `glance-${i}` }, timelines: [{ name: 'As it was', changes: [] }], active: 0, names: {}, notes: {} }));
  const list = shelf();
  assert.equal(list.length, 24);
  assert.ok(list.some((s) => s.options.seed === 'salt & sea'));
  discard(save());
  assert.ok(!shelf().some((s) => s.options.seed === 'salt & sea'));
});
