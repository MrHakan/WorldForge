import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import * as dmath from '../src/util/dmath.ts';
import { course, fingerprint, geography, history, SMALL } from './helpers.ts';
import { generateGeography } from '../src/world/generate.ts';

test('the same seed gives the same land', () => {
  const a = geography();
  const b = generateGeography(SMALL);
  assert.deepEqual(a.provinces, b.provinces);
  assert.deepEqual(a.height, b.height);
  assert.deepEqual(a.features, b.features);
});

test('the same seed gives the same history', () => {
  assert.equal(fingerprint(history(260)), fingerprint(history(260)));
});

test('different seeds give different worlds', () => {
  assert.notDeepEqual(geography().height, geography({ seed: 'test-road-2' }).height);
});

// Links and saves hold only a seed and rebuild the world from it. If this fails, the change
// just made means that worlds people have saved will come back different. That can be the
// right call, but it should be a deliberate one: update the value and say so in the changelog.
test('worlds already shared still come back the same', () => {
  assert.equal(course(history(200)), '244e8b6e');
});

// The record may gain detail without the course of history changing, but not by accident either.
test('what is written down stays the same too', () => {
  assert.equal(fingerprint(history(200)), 'f2d1cd3a');
});

test('the engine uses only arithmetic that every browser rounds alike', () => {
  const inexact = /\bMath\.(sin|cos|tan|asin|acos|atan2?|exp|expm1|log|log2|log10|log1p|pow|hypot|cbrt|sinh|cosh|tanh|random)\b|\*\*|\bDate\b/;
  const files = ['src/world', 'src/sim', 'src/lang', 'src/chronicle', 'src/plans'].flatMap((d) => readdirSync(d).map((f) => join(d, f)))
    // Writes Markdown, which is full of asterisks, and does no sums.
    .filter((f) => !f.endsWith('handout.ts'));
  files.push('src/util/dmath.ts', 'src/util/rng.ts', 'src/util/inks.ts', 'src/util/heap.ts');
  for (const file of files) {
    readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
      const code = line.replace(/\/\/.*$/, '').replace(/^\s*\/?\*.*$/, '');
      assert.doesNotMatch(code, inexact, `${file}:${i + 1}`);
    });
  }
});

test('the exact maths is also accurate', () => {
  for (let x = -20; x < 20; x += 0.173) {
    assert.ok(Math.abs(dmath.sin(x) - Math.sin(x)) < 1e-11, `sin ${x}`);
    assert.ok(Math.abs(dmath.cos(x) - Math.cos(x)) < 1e-11, `cos ${x}`);
    assert.ok(Math.abs(dmath.exp(x) / Math.exp(x) - 1) < 1e-12, `exp ${x}`);
    const y = Math.exp(x);
    assert.ok(Math.abs(dmath.log(y) - x) < 1e-11, `log ${y}`);
    assert.ok(Math.abs(dmath.pow(y, 0.37) / y ** 0.37 - 1) < 1e-11, `pow ${y}`);
  }
});
