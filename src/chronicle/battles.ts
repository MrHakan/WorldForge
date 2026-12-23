import type { Battle, HistoryEvent, War } from '../sim/types.ts';
import { mix, Rng } from '../util/rng.ts';
import { tell, type Chronicle, type Rich } from './chronicle.ts';
import { count, describe, number, sentences } from './prose.ts';

export interface Side {
  realm: number;
  commander: number;
  men: number;
  dead: number;
}

export interface Account {
  battle: Battle;
  war: War;
  attacker: Side;
  defender: Side;
  /** What the ground offers. */
  ground: 'river' | 'hill' | 'forest' | 'marsh' | 'open' | 'walls' | 'shore';
  weather: 'clear' | 'rain' | 'snow' | 'fog' | 'dust' | 'heat';
  /** How it was decided. */
  turn: 'flank' | 'centre' | 'ambush' | 'crossing' | 'breach' | 'hunger' | 'stand' | 'charge';
  text: Rich[];
}

export function battleOf(c: Chronicle, e: HistoryEvent): { battle: Battle; war: War } | null {
  if ((e.kind !== 'battle' && e.kind !== 'siege') || e.war === undefined) return null;
  const war = c.w.wars[e.war];
  const battle = war.battles.find((b) => b.event === e.id);
  return battle ? { battle, war } : null;
}

const upper = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** What the chroniclers say happened, worked out from who fought whom, where, and at what cost. */
export function accountOf(c: Chronicle, e: HistoryEvent): Account | null {
  const found = battleOf(c, e);
  if (!found) return null;
  const { battle: b, war } = found;
  const { w } = c;
  const q = w.land[b.province];
  const rng = new Rng(w.key, 600, mix(b.province, b.year, w.realms[b.attacker].key));
  const strength = (id: number) => Math.max(400, c.realmStat(w.realms[id], w.realms[id].strengthSamples, b.year));
  const [sa, sd] = [strength(b.attacker), strength(b.defender)];
  // Losses run between a tenth and a quarter of those present.
  const present = b.dead / rng.range(0.11, 0.24);
  const lean = Math.max(0.3, Math.min(0.7, (sa / (sa + sd)) * 0.6 + 0.2 + (b.attackerWon ? 0.05 : -0.05)));
  const shareA = b.attackerWon ? rng.range(0.32, 0.44) : rng.range(0.56, 0.68);
  const round = (n: number) => (n > 10000 ? Math.round(n / 1000) * 1000 : Math.max(50, Math.round(n / 100) * 100));
  const attacker: Side = { realm: b.attacker, commander: b.attackerCommander, men: round(present * lean), dead: Math.round(b.dead * shareA) };
  const defender: Side = { realm: b.defender, commander: b.defenderCommander, men: round(present * (1 - lean)), dead: Math.round(b.dead * (1 - shareA)) };
  const ground: Account['ground'] = b.siege ? 'walls' : q.biome === 'wetland' ? 'marsh' : q.river >= 0 && rng.chance(0.7) ? 'river' : q.rugged > 0.4 ? 'hill' : q.biome === 'temperate forest' || q.biome === 'taiga' || q.biome === 'rainforest' ? 'forest' : q.coastal && rng.chance(0.3) ? 'shore' : 'open';
  const weather: Account['weather'] = q.temp < 4 && rng.chance(0.5) ? 'snow' : q.biome === 'desert' && rng.chance(0.6) ? 'dust' : q.temp > 21 && rng.chance(0.45) ? 'heat' : rng.weighted<[Account['weather'], number]>([['clear', 4], ['rain', q.rain / 500], ['fog', 1]], (x) => x[1])![0];
  const turn: Account['turn'] = b.siege ? (rng.chance(0.55) ? 'breach' : 'hunger') : ground === 'river' && rng.chance(0.55) ? 'crossing' : (ground === 'forest' || weather === 'fog') && rng.chance(0.55) ? 'ambush' : !b.attackerWon && rng.chance(0.5) ? 'stand' : rng.pick(['flank', 'centre', 'charge'] as const);

  const place = c.place(b.province, b.year);
  const [A, D] = [c.land(b.attacker), c.land(b.defender)];
  const [ca, cd] = [c.person(b.attackerCommander), c.person(b.defenderCommander)];
  const [victor, loser, vic, los] = b.attackerWon ? [ca, cd, A, D] : [cd, ca, D, A];
  const temper = (id: number) => w.people[id].temper;
  const near = w.geo.features.filter((f) => f.provinces.slice(0, 6).includes(b.province));
  const water = near.find((f) => f.kind === 'river');
  const height = near.find((f) => f.kind === 'range');
  const river = water ? `the ${c.featureName(water.id)}` : 'the river';

  const sky = { clear: ['The morning was clear, and each side could count the other.', 'It was a fine day, which several people mention as if it mattered.'], rain: ['It had rained for a week. Nothing on wheels could be moved.', 'Rain had got into the bowstrings.'], snow: ['Snow lay to the knee, and the wind was in the faces of those who had to climb.', 'It was so cold that the trumpets would not sound.'], fog: ['There was fog until noon. The first either side knew of the other was the noise.', 'Nobody could see the far end of their own line.'], dust: ['Dust hung over the field all day and got into everything.', 'The wind was off the desert and could not be faced for long.'], heat: ['By the third hour men were falling down who had not been touched.', 'The wells had been fouled, and it was very hot.'] }[weather];
  const lay = {
    river: tell`The defenders had drawn up behind ${river}, where there are two fords, and had men on only one of them.`,
    hill: tell`${D} held the high ground${height ? tell` below the ${c.featureName(height.id)}` : ''}, and there was one road up.`,
    forest: tell`The road to ${place} runs through trees for half a day, and the armies met in the middle of them.`,
    marsh: tell`There is a single dry causeway into ${place}. Both sides wanted the end the other one had.`,
    open: tell`The ground outside ${place} is flat, with nothing on it to hide behind.`,
    shore: tell`They met on the beach below ${place}, with the tide going out.`,
    walls: tell`${upper(ca.text)} sat down in front of ${place} and began to dig.`,
  }[ground];
  const plan = temper(b.attackerCommander) === 'warlike' ? tell`${ca} had never waited for anything and did not wait now.` : temper(b.attackerCommander) === 'shrewd' ? tell`${ca} spent two days letting ${cd} believe the attack would come at night.` : temper(b.attackerCommander) === 'timid' ? tell`${ca} called three councils, and attacked in the end because the food was running out.` : temper(b.attackerCommander) === 'careless' ? tell`${ca} had not sent anyone to look at the ground.` : rng.pick([tell`${ca} put the best troops on the left and hoped nobody would notice.`, tell`${ca} walked along the line before dawn and spoke to nearly everyone in it.`, tell`${ca} had fought here before, on the other side.`]);
  const turning = {
    flank: tell`For most of the day the lines only leaned on each other. Then ${victor} sent the horse round behind a fold in the ground, and the ${rng.pick(['left', 'right'])} of ${los} came apart like wet paper.`,
    centre: tell`The middle of ${los} bent, and held, and bent again, and then there was no middle. ${victor} went through the gap on foot.`,
    ambush: tell`${victor} had put a third of the army out of sight the night before, with orders to eat cold food and keep quiet. They came in from behind when ${los} was already sure it had won.`,
    crossing: b.attackerWon ? tell`At dusk a shepherd showed ${victor} a third crossing that was on nobody’s map. By first light ${los} had the enemy on both banks.` : tell`They were caught halfway over, in the water, with the far bank full of archers. ${victor} let the first thousand land before giving the word.`,
    breach: b.attackerWon ? tell`The wall by the tanneries came down in the ${number(rng.int(3, 9))}th week. It was taken and lost four times in one night, and the fifth time it was kept.` : tell`They brought the wall down and found another one behind it, built that week out of paving stones and doors.`,
    hunger: b.attackerWon ? tell`Nobody broke in. After ${number(rng.int(4, 11))} months somebody opened a gate, and there was a boy standing in it holding a key.` : tell`It was the besiegers who starved. They had eaten the country bare for two days’ ride, and one morning the trenches were empty.`,
    stand: tell`${los} came up the slope five times. ${victor} had told the line to sit down between attacks, and it is said that some of them slept.`,
    charge: tell`${victor} asked for one charge and got it. It should not have worked. It was so plainly a mistake that ${los} moved to meet the attack that must be hidden behind it.`,
  }[turn];
  const fallen = [b.attackerCommander, b.defenderCommander].filter((x) => w.people[x].died === b.year && /fell at/.test(w.people[x].death ?? ''));
  const next = war.battles[war.battles.indexOf(b) + 1];
  const cost = tell`${upper(count(b.dead))} were dead by the end of it: about ${count(attacker.dead)} of ${A} and ${count(defender.dead)} of ${D}.${fallen.length ? tell` ${fallen.length > 1 ? tell`Both commanders were among them.` : tell`${c.person(fallen[0])} was among them.`}` : ''} ${b.attackerWon ? tell`${loser} ${fallen.length && loser.ref.id === fallen[0] ? 'was carried home in a cart' : 'got away with whoever could still walk'}, and ${place} was in the hands of ${vic}.` : tell`${place} stayed with ${vic}.`}${next ? tell` The armies met again ${next.year === b.year ? 'that same year' : `in ${next.year}`}, at ${c.place(next.province, next.year)}.` : war.end >= 0 ? tell` There was no more fighting in ${c.war(war.id)} after this.` : ''}`;
  const text = b.siege ? [tell`${lay} ${rng.pick(sky)} ${plan}`, turning, cost] : [tell`${rng.pick(sky)} ${lay} ${plan}`, turning, cost];
  return { battle: b, war, attacker, defender, ground, weather, turn, text: text.map(sentences) };
}

export interface Chapter {
  title: string;
  year: number;
  /** Event to open, if one stands for the chapter. */
  event: number;
  province: number;
  text: Rich;
}

/** A war told in order, one chapter to each year that mattered. */
export function chaptersOf(c: Chronicle, x: War, year: number): Chapter[] {
  const { w } = c;
  const out: Chapter[] = [];
  const add = (title: string, y: number, event: number, province: number, text: Rich) => {
    if (y <= year) out.push({ title, year: y, event, province, text: sentences(text) });
  };
  const [A, D] = [x.attackers[0], x.defenders[0]];
  if (x.cause >= 0) add(x.kind === 'civil' ? 'Two claims' : x.kind === 'independence' ? 'The rising' : 'The cause', x.start, x.cause, w.events[x.cause].province ?? x.goal, describe(c, w.events[x.cause]));
  const years = [...new Set(x.battles.map((b) => b.year))];
  let lead = 0;
  years.forEach((y, i) => {
    const fights = x.battles.filter((b) => b.year === y);
    const before = lead;
    for (const b of fights) lead += (x.attackers.includes(b.attacker) === b.attackerWon ? 1 : -1) * (6 + Math.min(12, b.dead / 2000));
    const great = [...fights].sort((a, b) => b.dead - a.dead)[0];
    const at = c.place(great.province, y);
    const winner = great.attackerWon ? great.attacker : great.defender;
    const turned = i > 0 && Math.sign(before) !== Math.sign(lead) && Math.abs(before) > 4;
    const title = great.siege ? `The siege of ${at.text}` : turned ? 'The tide turns' : i === years.length - 1 && years.length > 1 && x.end >= 0 ? 'The last campaign' : i === 0 ? 'First blood' : `The road through ${at.text}`;
    const others = fights.filter((b, k) => b.province !== great.province && fights.findIndex((o) => o.province === b.province) === k);
    const joined = w.events.filter((e) => e.kind === 'joins war' && e.war === x.id && e.year === y);
    const sacked = w.events.find((e) => e.kind === 'sack' && e.war === x.id && e.year === y);
    const ahead = lead > 8 ? tell`${c.land(A)} had the better of it.` : lead < -8 ? tell`${c.land(D)} had the better of it.` : tell`Nobody was winning.`;
    add(title, y, great.event, great.province, tell`${great.siege ? tell`${at} ${great.attackerWon ? tell`fell to ${c.land(winner)}` : tell`held out against ${c.land(great.attacker)}`}` : tell`${c.land(winner)} won at ${at}`}, at a cost of ${count(great.dead)} lives.${others.length ? tell` There was fighting at ${others.flatMap((b, k): Rich => [k ? ' and ' : '', c.place(b.province, y)])} too.` : ''}${sacked ? tell` The army of ${c.land(sacked.realm!)} sacked ${c.place(sacked.province!, y)}.` : ''}${joined.length ? tell` ${joined.flatMap((e, k): Rich => [k ? ' and ' : '', c.land(e.realm!)])} came into the war.` : ''} ${ahead}`);
  });
  if (x.peace >= 0 && x.end <= year) add(x.outcome === 'stalemate' ? 'Exhaustion' : 'Terms', x.end, x.peace, w.events[x.peace].province ?? x.goal, describe(c, w.events[x.peace]));
  return out;
}
