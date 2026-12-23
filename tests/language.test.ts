import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CONCEPTS, Language } from '../src/lang/language.ts';
import { history } from './helpers.ts';

test('places have names of their own, and names have meanings', () => {
  const w = history(1);
  const names = w.placeNames.map((n) => n[0]);
  assert.equal(new Set(names.map((n) => n.text)).size, names.length);
  for (const n of names) {
    assert.match(n.text, /^\p{Lu}[\p{Ll}]+$/u);
    assert.ok(n.gloss);
  }
});

test('a daughter language is recognisably related to its parent', () => {
  for (let family = 0; family < 12; family++) {
    const parent = new Language(500 + family, family, new Set());
    const child = new Language(900 + family, family, new Set(), parent);
    const stranger = new Language(1300 + family, (family + 5) % 12, new Set());
    const like = (a: Language, b: Language) => CONCEPTS.filter((c) => a.words.get(c)![0] === b.words.get(c)![0]).length;
    assert.ok(like(parent, child) > like(parent, stranger), `family ${family}`);
    assert.notDeepEqual([...parent.words.values()], [...child.words.values()]);
  }
});
