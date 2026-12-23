import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Change, ChangeKind } from '../src/sim/types.ts';
import { fingerprint, history } from './helpers.ts';

const YEAR = 150;
const END = 190;
const plain = history(END);
const at = history(YEAR - 1);
const big = [...at.activeRealms].map((r) => at.realms[r]).sort((a, b) => b.provinces.size - a.provinces.size);
const seat = big[0].capital;
const outlying = [...big[0].provinces].find((p) => p !== seat)!;
const free = at.owner.findIndex((o) => o < 0);

const changes: Record<ChangeKind, Partial<Change>> = {
  death: { province: seat }, plague: { province: seat }, earthquake: { province: seat }, bounty: { province: seat }, prophet: { province: seat },
  revolt: { province: outlying }, war: { province: seat, target: big[1].capital }, peace: { province: seat }, conqueror: { province: seat }, found: { province: free },
};

for (const [kind, where] of Object.entries(changes) as [ChangeKind, Partial<Change>][]) {
  test(`what if: ${kind}`, () => {
    const w = history(END, [{ kind, year: YEAR, province: 0, ...where }]);
    const before = (x: typeof w) => x.events.filter((e) => e.year < YEAR);
    assert.deepEqual(before(w), before(plain), 'nothing before the change is touched');
    const mark = w.events.find((e) => e.kind === 'intervention');
    assert.equal(mark?.year, YEAR);
    assert.notEqual(fingerprint(w), fingerprint(plain));
    const doing: Partial<Record<ChangeKind, string>> = { death: 'ruler dies', plague: 'plague', earthquake: 'earthquake', prophet: 'faith founded', revolt: 'revolt', war: 'war begins', conqueror: 'ruler crowned', found: 'realm founded' };
    if (doing[kind] && !(kind === 'found' && free < 0)) assert.ok(w.events.some((e) => e.year === YEAR && e.causes.includes(mark!.id)), `${kind} shows up in the record as a consequence`);
  });
}

test('a change reaches only what it could have affected', () => {
  const w = history(YEAR + 3, [{ kind: 'earthquake', year: YEAR, province: seat }]);
  const same = history(YEAR + 3);
  const far = at.land.filter((q) => at.distance(q.id, seat) > 200).map((q) => q.id);
  assert.ok(far.length > 10);
  for (const p of far) assert.equal(w.owner[p], same.owner[p], `${w.cityName(p)} is far away and should not have noticed yet`);
});

test('changes that no longer make sense are harmless', () => {
  const odd: Change[] = [
    { kind: 'war', year: 5, province: 3, target: 4 }, { kind: 'death', year: 1, province: 2 }, { kind: 'found', year: 60, province: 9999 },
    { kind: 'revolt', year: 2, province: 0 }, { kind: 'peace', year: 3, province: 1 }, { kind: 'conqueror', year: 1, province: 1 },
  ];
  assert.equal(history(70, odd).year, 70);
});
