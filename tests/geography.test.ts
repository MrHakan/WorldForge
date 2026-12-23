import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Climate, Shape } from '../src/world/types.ts';
import { NO_PROVINCE } from '../src/world/types.ts';
import { geography } from './helpers.ts';

const cases: [string, Shape, Climate][] = [
  ['g-1', 'continent', 'temperate'],
  ['g-2', 'twins', 'cold'],
  ['g-3', 'inland', 'warm'],
  ['g-4', 'archipelago', 'temperate'],
];

for (const [seed, shape, climate] of cases) {
  test(`${shape}, ${climate}: the land hangs together`, () => {
    const g = geography({ seed, shape, climate });
    const n = g.provinces.length;
    assert.ok(n > 60 && n < 400, `${n} provinces`);
    for (const field of [g.height, g.water, g.coast, g.temp, g.rain]) assert.ok(field.every(Number.isFinite));

    let land = 0;
    let homeless = 0;
    const claimed = new Set<number>();
    for (let i = 0; i < g.height.length; i++) {
      if (g.coast[i] >= 0) continue;
      land++;
      if (g.province[i] === NO_PROVINCE) homeless++;
      else claimed.add(g.province[i]);
    }
    const share = land / g.height.length;
    assert.ok(share > 0.1 && share < 0.5, `land covers ${share}`);
    assert.ok(homeless / land < 0.02, `${homeless} of ${land} land cells belong nowhere`);
    assert.equal(claimed.size, n);
    for (let x = 0; x < g.w; x++) assert.ok(g.coast[x] >= 0 && g.coast[(g.h - 1) * g.w + x] >= 0, 'the edge of the sheet is sea');

    for (const p of g.provinces) {
      const cell = Math.floor(p.y) * g.w + Math.floor(p.x);
      assert.equal(g.province[cell], p.id, 'a seat lies in its own province');
      assert.ok(p.fertility >= 0 && p.fertility <= 1 && p.area > 0);
      for (const l of p.links) {
        const back = g.provinces[l.to].links.filter((k) => k.to === p.id);
        assert.equal(back.length, 1, 'every road runs both ways, once');
        assert.equal(back[0].path, l.path);
        const path = g.paths[l.path];
        assert.ok(path.length >= 4);
      }
    }
    // Everyone can be reached by land or water.
    const seen = new Set([0]);
    const queue = [0];
    while (queue.length) for (const l of g.provinces[queue.pop()!].links) if (!seen.has(l.to)) {
      seen.add(l.to);
      queue.push(l.to);
    }
    assert.ok(seen.size / n > 0.9, `${seen.size} of ${n} provinces are connected`);

    for (const r of g.rivers) for (let k = 1; k < r.flow.length; k++) assert.ok(r.flow[k] >= r.flow[k - 1], 'rivers only grow');
    assert.ok(g.features.some((f) => f.kind === 'sea') && g.features.some((f) => f.kind === 'river'));
  });
}
