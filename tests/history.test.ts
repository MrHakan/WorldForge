import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { World } from '../src/sim/world.ts';
import { history } from './helpers.ts';

/** Things that must be true of any world in any year. */
function check(w: World): void {
  const at = `year ${w.year}`;
  for (let p = 0; p < w.n; p++) {
    const o = w.owner[p];
    assert.ok(Number.isFinite(w.pop[p]) && w.pop[p] > 0, `${at}: population of ${p}`);
    assert.ok(Number.isFinite(w.city[p]) && w.city[p] >= 0 && Number.isFinite(w.trade[p]), `${at}: city of ${p}`);
    assert.equal(w.ownerLog.at(p, w.year), o, `${at}: the record of who owns ${p}`);
    assert.equal(w.occupierLog.at(p, w.year), w.occupier[p], `${at}: the record of who occupies ${p}`);
    if (o >= 0) assert.ok(w.realms[o].provinces.has(p) && w.realms[o].ended < 0, `${at}: ${p} belongs to a living realm`);
    if (w.occupier[p] >= 0) {
      assert.notEqual(w.occupier[p], o, `${at}: nobody occupies their own land`);
      assert.ok(w.atWar(w.occupier[p], o), `${at}: ${p} is occupied without a war`);
    }
  }
  for (const r of w.realms) {
    assert.equal(w.activeRealms.has(r.id), r.ended < 0, `${at}: ${r.name}`);
    if (r.ended >= 0) assert.equal(r.provinces.size, 0, `${at}: ${r.name} ended but kept land`);
    else {
      for (const p of r.provinces) assert.equal(w.owner[p], r.id);
      if (r.provinces.size) assert.ok(r.ruler >= 0 && w.people[r.ruler].died < 0, `${at}: ${r.name} has a living ruler`);
      assert.ok(r.stability >= -60 && r.stability <= 120 && r.levy > 0 && Number.isFinite(r.strength), `${at}: ${r.name}`);
      if (r.claimantOf >= 0) assert.ok(w.warsOf(r.id).some((x) => x.kind === 'civil') || r.founded === w.year, `${at}: a claimant without a war`);
    }
  }
  for (const i of w.activeWars) assert.ok(w.wars[i].end < 0);
}

for (const [seed, shape, climate] of [['h-1', 'continent', 'temperate'], ['h-2', 'inland', 'warm'], ['h-3', 'archipelago', 'cold']] as const) {
  test(`${shape}: four hundred years without contradiction`, () => {
    const w = history(400, [], { seed, shape, climate }, (x) => x.year % 4 === 0 && check(x));

    w.events.forEach((e, i) => {
      assert.equal(e.id, i);
      for (const c of e.causes) assert.ok(c < i && w.events[c].year <= e.year, `${e.kind} in ${e.year} is caused by something later`);
      assert.ok(e.weight >= 1 && e.weight <= 5);
    });
    for (const p of w.people) {
      if (p.died >= 0) assert.ok(p.died >= p.born, p.name);
      for (const parent of [p.father, p.mother]) if (parent >= 0) assert.ok(p.born - w.people[parent].born >= 14, `${p.name} is too close in age to a parent`);
    }
    for (const r of w.realms) {
      for (let i = 1; i < r.reigns.length; i++) assert.equal(r.reigns[i].from, r.reigns[i - 1].to, `${r.name}: one reign follows another`);
      assert.equal(r.popSamples.length, r.sizeSamples.length);
    }
    for (const x of w.wars) if (x.end >= 0) assert.ok(x.outcome !== null, x.name);
  });
}

test('history moves: realms rise, fall and never freeze', () => {
  const w = history(700, [], { seed: 'h-4' });
  const fallen = w.realms.filter((r) => r.claimantOf < 0 && r.ended >= 0 && r.ended - r.founded > 40);
  assert.ok(fallen.length >= 5, `${fallen.length} lasting realms fell`);
  const largest = Math.max(...[...w.activeRealms].map((r) => w.realms[r].provinces.size));
  assert.ok(largest < w.n * 0.8, 'nobody owns the whole world for good');
  assert.ok(w.activeRealms.size >= 3);
  assert.ok(w.invented.filter((x) => x !== undefined).length > 10, 'crafts are learned');
  assert.ok(w.faiths.some((f) => f.kind !== 'folk'), 'faiths are founded');
  assert.ok(w.owner.filter((o) => o >= 0).length > w.n * 0.8, 'most land is settled');
  const kinds = new Set(w.events.map((e) => e.kind));
  for (const k of ['realm founded', 'annexation', 'succession crisis', 'battle', 'peace', 'marriage', 'book written', 'wonder built'] as const) assert.ok(kinds.has(k), `there was never a ${k}`);
});
