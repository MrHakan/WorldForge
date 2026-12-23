import { mix } from '../util/rng.ts';
import { foundFaith } from './belief.ts';
import { shakeEarth, startPlague } from './land.ts';
import { die, spawn } from './people.ts';
import { crown, foundRealm, muster, revolt } from './realms.ts';
import type { Change } from './types.ts';
import { startWar } from './war.ts';
import { NONE, type World } from './world.ts';

/**
 * Make the player's changes for this year. A change is anchored to a province rather than
 * to a realm or person, because provinces are the one thing every timeline has in common.
 */
export function applyChanges(w: World): void {
  for (const c of w.changes) if (c.year === w.year) apply(w, c);
}

function apply(w: World, c: Change): void {
  const p = c.province;
  if (p < 0 || p >= w.n) return;
  const o = w.owner[p];
  const r = o >= 0 ? w.realms[o] : undefined;
  const mark = w.record('intervention', 4, { province: p, realm: o, person: r?.ruler, note: c.kind });
  const causes = [mark.id];
  switch (c.kind) {
    case 'death':
      if (r && r.ruler >= 0) die(w, w.people[r.ruler], 'died of a sudden and unexplained illness', causes);
      break;
    case 'plague':
      if (!w.plagues.some((x) => x.end === NONE && x.struck.has(p))) startPlague(w, p, causes);
      break;
    case 'earthquake':
      shakeEarth(w, p, causes);
      break;
    case 'bounty':
      w.bounty[p] = w.year + 60;
      for (const l of w.land[p].links) if (!l.sea) w.bounty[l.to] = w.year + 40;
      break;
    case 'prophet':
      foundFaith(w, p, causes);
      break;
    case 'revolt':
      if (!r || r.provinces.size < 2) break;
      if (r.capital === p) {
        r.stability = 10;
        r.last.crisis = mark.id;
      } else revolt(w, r, p, causes);
      break;
    case 'war': {
      const t = c.target === undefined ? NONE : w.owner[c.target];
      if (r && t >= 0 && t !== r.id && !w.atWar(r.id, t)) startWar(w, { kind: 'border', attacker: r, defender: w.realms[t], goal: c.target!, causes });
      break;
    }
    case 'peace':
      if (!r) break;
      r.stability = 92;
      r.exhaustion = 0;
      for (const war of w.warsOf(r.id)) if (war.kind !== 'civil') war.score = war.attackers.includes(r.id) ? 30 : -30;
      break;
    case 'conqueror': {
      if (!r) break;
      const hero = spawn(w, { key: mix(r.key, w.year, 88), place: r.capital, age: 24, culture: r.culture, faith: r.faith, house: r.ruler >= 0 ? w.people[r.ruler].house : undefined });
      hero.war = 10;
      hero.rule = 7.5;
      hero.charm = 9;
      hero.conqueror = true;
      hero.temper = 'relentless';
      if (r.ruler >= 0) {
        const old = w.people[r.ruler];
        crown(w, r, hero, 'usurpation', causes);
        old.epithet ??= 'the Deposed';
      } else crown(w, r, hero, 'usurpation', causes);
      r.stability = Math.max(r.stability, 72);
      muster(w, r);
      break;
    }
    case 'found':
      if (o < 0) foundRealm(w, { capital: p, event: { kind: 'realm founded', weight: 3, causes } });
      break;
  }
}
