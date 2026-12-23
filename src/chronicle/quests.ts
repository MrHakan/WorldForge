import type { Change, Person, Realm } from '../sim/types.ts';
import { MinHeap } from '../util/heap.ts';
import { mix, Rng } from '../util/rng.ts';
import { tell, type Chronicle, type Link, type Rich } from './chronicle.ts';
import { number, sentences } from './prose.ts';
import { originOf, roomsOf, type Site } from './sites.ts';
import { threadByKey, type Thread } from './threads.ts';

export interface Choice {
  text: string;
  to: string;
  /** Something the party will carry with them, for later scenes to notice. */
  mark?: string;
}

export interface Scene {
  id: string;
  title: string;
  text: Rich;
  /** Added when an earlier choice left its mark. */
  if?: { mark: string; text: Rich }[];
  choices: Choice[];
  /** Set on endings. `change` is what it would do to history. */
  end?: { change?: Omit<Change, 'year'>; name?: string };
}

export interface Route {
  /** Provinces from start to finish. */
  stops: number[];
  /** Indices into the map's roads and sea lanes. */
  paths: number[];
  days: number;
  bySea: boolean;
}

export interface Quest {
  key: string;
  title: string;
  hook: Rich;
  /** Who is asking. Always someone alive that year, if there is anyone. */
  patron: { who: Rich; place: number; person: number };
  talk: { ask: string; answer: Rich }[];
  route: Route | null;
  /** A ruin or tomb to go into. */
  site: number;
  cast: { who: Rich; what: string }[];
  scenes: Scene[];
}

/** The quickest way between two places in a year, by road and by ship. */
export function routeBetween(c: Chronicle, from: number, to: number): Route | null {
  const { land, n } = c.w;
  if (from === to) return { stops: [from], paths: [], days: 0, bySea: false };
  const dist = new Float64Array(n).fill(Infinity);
  const via = new Int32Array(n).fill(-1);
  const heap = new MinHeap(n * 2);
  dist[from] = 0;
  heap.push(from, 0);
  while (heap.size) {
    const p = heap.pop();
    if (p === to) break;
    if (heap.key > dist[p]) continue;
    for (const l of land[p].links) {
      const d = dist[p] + (l.sea ? l.cost * 0.045 + 1.2 : l.cost * 0.17);
      if (d < dist[l.to]) {
        dist[l.to] = d;
        via[l.to] = p;
        heap.push(l.to, d);
      }
    }
  }
  if (via[to] < 0) return null;
  const stops = [to];
  const paths: number[] = [];
  let bySea = false;
  for (let p = to; p !== from; p = via[p]) {
    const l = land[p].links.find((x) => x.to === via[p])!;
    paths.unshift(l.path);
    bySea ||= l.sea;
    stops.unshift(via[p]);
  }
  return { stops, paths, days: Math.max(1, Math.round(dist[to])), bySea };
}

/** What the road itself throws up, taken from what is really happening along it. */
function roadTrouble(c: Chronicle, route: Route | null, year: number, rng: Rng): { title: string; text: Rich; hard: string; soft: string } {
  const { w } = c;
  for (const p of route ? route.stops.slice(1, -1).concat(route.stops[route.stops.length - 1]) : []) {
    const place = c.place(p, year);
    for (const x of w.plagues) {
      const hit = x.struck.get(p);
      if (hit !== undefined && hit <= year && year - hit <= 2) return { title: 'A marked door', text: tell`${c.plague(x.id)} is in ${place}. The gate is shut and the road goes through it. A man on the wall will lower a basket for coin.`, hard: 'Go through the town, quickly, with your faces covered', soft: 'Go round by the hill farms' };
    }
    for (const x of c.warsAt(year)) {
      const fight = x.battles.find((b) => b.province === p && b.year <= year && year - b.year <= 3);
      if (fight) return { title: 'The army’s road', text: tell`${c.war(x.id)} has been over ${place} and left it flat. Soldiers of ${c.land(fight.attackerWon ? fight.attacker : fight.defender)} stop everyone at the bridge and want to know whose side they are on.`, hard: 'Talk your way across the bridge', soft: 'Wait for dark and wade' };
    }
    const holder = w.occupierLog.at(p, year);
    if (holder >= 0) return { title: 'Under occupation', text: tell`${place} is held by ${c.land(holder)}. There is a curfew, a list of names, and a reward.`, hard: 'Go in by daylight with a good story', soft: 'Pay a carter to hide you' };
  }
  if (route?.bySea && rng.chance(0.75)) {
    const port = route.stops.find((p, i) => i > 0 && w.land[p].coastal) ?? route.stops[0];
    return { title: 'The crossing', text: tell`The only ship leaving for ${c.place(port, year)} this week is overloaded, and the captain knows it. He will sail tonight or not at all.`, hard: 'Sail tonight', soft: 'Wait for a better ship' };
  }
  const stop = route && route.stops.length > 2 ? route.stops[1 + Math.floor(rng.next() * (route.stops.length - 2))] : (route?.stops[route.stops.length - 1] ?? 0);
  const q = w.land[stop];
  const place = c.place(stop, year);
  if (q.rugged > 0.5) return { title: 'The pass', text: tell`Above ${place} the pass has come down, or been brought down. There is a path round it that goats use.`, hard: 'Take the goat path', soft: 'Go back and round by the valley' };
  if (q.biome === 'desert') return { title: 'Dry wells', text: tell`Two days short of ${place}, the well is dry, and so is the next one on the map.`, hard: 'Push on through the night', soft: 'Follow the birds' };
  if (q.biome === 'wetland' || q.biome === 'rainforest') return { title: 'The wrong track', text: tell`The road into ${place} is under water. Someone has moved the marker posts.`, hard: 'Trust the road', soft: 'Find who moved the posts' };
  if (q.temp < 2) return { title: 'Snow', text: tell`Snow has shut the road at ${place}. The inn is full, and everyone in it is lying about where they are going.`, hard: 'Go on through the snow', soft: 'Sit it out and listen' };
  return { title: 'Company', text: tell`From ${place} onwards the same two riders are always just behind you. When you stop, they stop.`, hard: 'Wait for them round a bend', soft: 'Lose them in the town' };
}

const upper = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

const MANNER: Record<string, { why: string; pay: string }> = {
  warlike: { why: 'Because soldiers would start a war, and I would enjoy that more than I should.', pay: 'Do it well and ask me for anything. Do it badly and stay where you are.' },
  timid: { why: 'I would rather nobody knew I had asked. Please keep your voice down.', pay: 'Whatever you want. Only do not send it back to me with a receipt.' },
  shrewd: { why: 'You have no lord, no land and no reason to lie to me. Do you know how rare that is?', pay: 'A third now, a third on proof, a third when I have checked the proof.' },
  careless: { why: 'Somebody told me you were good. I forget who. Was it you?', pay: 'Oh, plenty. Remind me.' },
  beloved: { why: 'I could ask any of my people, and they would go. That is why I am not asking them.', pay: 'What I can spare, and my thanks, which I am told is worth something.' },
  cold: { why: 'If you die, I lose nothing.', pay: 'The amount is written down. It will not change.' },
};
const PLAIN = { why: 'I asked two others before you. One said no and one did not come back.', pay: 'Fair pay, and fairly counted.' };

const alive = (p: Person, year: number): boolean => p.born <= year && (p.died < 0 || p.died > year);

/** Someone at court who could be asking, or failing that the ruler. */
function askerIn(c: Chronicle, r: Realm, year: number, rng: Rng, not: number[] = []): Person | undefined {
  const court = c.w.people.filter((p) => alive(p, year) && !not.includes(p.id) && year - p.born >= 16 && p.roles.some((x) => x.realm === r.id && x.from <= year && (x.to < 0 || x.to > year)));
  if (court.length) return rng.pick(court);
  const reign = c.reignAt(r, year);
  return reign && !not.includes(reign.person) ? c.w.people[reign.person] : undefined;
}

interface Script {
  title: string;
  /** Where it is headed. */
  goal: number;
  realm?: Realm;
  not?: number[];
  site?: number;
  secret: Rich;
  cast: Quest['cast'];
  arrive: Omit<Scene, 'id' | 'choices'> & { ways: [string, string][] };
  /** Scenes between arriving and the endings. */
  middle: Scene[];
}

const end = (id: string, title: string, text: Rich, change?: Omit<Change, 'year'>, name?: string): Scene => ({ id, title, text, choices: [], end: { change, name: name && upper(name) } });

/** Turn a loose end into something to play. Null if the year holds no such thing. */
export function questFor(c: Chronicle, key: string, year: number): Quest | null {
  const thread = threadByKey(c, year, key);
  if (!thread) return null;
  const { w } = c;
  const rng = new Rng(w.key, 300, mix(...[...key].map((ch) => ch.charCodeAt(0))));
  const s = scriptFor(c, thread, year, rng);
  const goal = s.goal;

  // Whoever asks lives somewhere else, if there is anyone to ask and anywhere else to live.
  let asker = s.realm ? askerIn(c, s.realm, year, rng, s.not) : undefined;
  let home = s.realm ? c.capitalAt(s.realm, year) : -1;
  if (home < 0 || home === goal) {
    const near = w.land[goal].links.map((l) => l.to).sort((a, b) => c.cityAt(b, year) - c.cityAt(a, year));
    home = near[0] ?? goal;
    if (asker && s.realm && c.ownerAt(home, year) !== s.realm.id) asker = undefined;
  }
  const route = routeBetween(c, home, goal);
  const trouble = roadTrouble(c, route, year, rng);
  const manner = asker ? (MANNER[asker.temper] ?? PLAIN) : PLAIN;
  const role = asker?.roles.find((x) => x.from <= year && (x.to < 0 || x.to > year));
  const office = asker && role ? { ruler: 'who rules it', consort: 'who is married to the throne', commander: 'who commands its army', prophet: 'who has followers there', scholar: 'who writes for the court', claimant: 'who wants the throne', inventor: 'who makes things for the court', explorer: 'who has seen the far coast' }[role.kind] : '';
  const who: Rich = asker ? tell`${c.person(asker.id, true)} of ${s.realm ? c.land(s.realm.id) : c.place(home, year)}, ${office || 'who has the ear of the court'}` : [rng.pick(['An innkeeper', 'A notary', 'A ferryman', 'A widow with three shops', 'A schoolteacher', 'A retired sergeant']), ' in ', c.place(home, year)];
  const land = s.realm ?? (c.ownerAt(goal, year) >= 0 ? w.realms[c.ownerAt(goal, year)] : undefined);
  const goods = w.land[home].resource;
  const way: Rich = route && route.stops.length > 1 ? tell`${upper(number(route.days))} ${route.days === 1 ? 'day' : 'days'} ${route.bySea ? 'by road and ship' : 'by road'}${route.stops.length > 2 ? tell`, through ${route.stops.slice(1, -1).slice(0, 3).flatMap((p, i): Rich => [i ? ', ' : '', c.place(p, year)])}` : ''}.` : tell`It is not far.`;

  const scenes: Scene[] = [
    { id: 'start', title: 'The asking', text: tell`${who}${asker ? ',' : ''} wants a word somewhere quiet. ${way}`, choices: [
      { text: 'Set out at once', to: 'road' }, { text: 'Ask around first', to: 'rumour' },
    ] },
    { id: 'rumour', title: 'What people say', text: tell`It costs an evening and a round of drinks. ${s.secret}`, choices: [{ text: 'Set out, knowing that', to: 'road', mark: 'knowing' }] },
    { id: 'road', title: trouble.title, text: trouble.text, choices: [{ text: trouble.hard, to: 'arrive', mark: 'bold' }, { text: trouble.soft, to: 'arrive', mark: 'late' }] },
    { id: 'arrive', title: s.arrive.title, text: s.arrive.text, if: s.arrive.if, choices: s.arrive.ways.map(([text, to]) => ({ text, to })) },
    ...s.middle,
  ];
  // Drop scenes this telling never reaches.
  const reached = new Set(['start']);
  for (const id of reached) for (const x of scenes.find((k) => k.id === id)?.choices ?? []) reached.add(x.to);
  return {
    key, title: upper(s.title), hook: sentences(thread.body), patron: { who, place: home, person: asker?.id ?? -1 }, route, site: s.site ?? -1,
    scenes: scenes.filter((x) => reached.has(x.id)).map((x) => ({ ...x, text: sentences(x.text), if: x.if?.map((k) => ({ mark: k.mark, text: sentences(k.text) })) })),
    cast: [...(asker ? [{ who: tell`${c.person(asker.id, true)}`, what: `${upper(asker.temper)}. ${year - asker.born} years old.` }] : []), ...s.cast],
    talk: [
      { ask: 'Why us?', answer: [manner.why] },
      { ask: 'What are you not telling us?', answer: sentences(s.secret) },
      { ask: 'What does it pay?', answer: tell`${manner.pay} ${land && goods !== 'grain' ? `It can be had in ${goods}, if you would rather not be seen with coin.` : ''}` },
    ],
  };
}

/** Marks other scenes can pick up from the road. */
const late = (text: Rich) => ({ mark: 'late', text });
const bold = (text: Rich) => ({ mark: 'bold', text });
const knowing = (text: Rich) => ({ mark: 'knowing', text });

function scriptFor(c: Chronicle, t: Thread, year: number, rng: Rng): Script {
  const { w } = c;
  const place = (p: number): Link => c.place(p, year);
  const goal = t.province;
  const holder = c.ownerAt(goal, year);
  const lord = holder >= 0 ? w.realms[holder] : undefined;
  const calm = (r: Realm): Omit<Change, 'year'> => ({ kind: 'peace', province: c.capitalAt(r, year) });
  const rise = (r: Realm): Omit<Change, 'year'> => ({ kind: 'revolt', province: c.capitalAt(r, year) });
  const fall = (r: Realm): Omit<Change, 'year'> => ({ kind: 'death', province: c.capitalAt(r, year) });
  const name = (r: Realm) => c.realmName(r);
  const guardOf = (r: Realm | undefined) => (r ? tell`men in the pay of ${c.land(r.id)}` : tell`men nobody will name`);

  switch (t.kind) {
    case 'claimant': {
      const r = w.realms[t.realm!];
      const p = c.person(t.person!, true);
      const ruler = c.reignAt(r, year);
      const king = ruler ? c.sovereign(ruler.person, r.id, year) : c.land(r.id);
      return {
        title: `The other claim to ${name(r)}`, goal, realm: r, not: [t.person!],
        secret: tell`${p} was seen last month near ${place(goal)}, buying boots. Forty pairs.`,
        cast: [{ who: tell`${p}`, what: 'Lost a war for the throne and has not stopped thinking about it.' }, { who: tell`${king}`, what: 'Won it.' }],
        arrive: { title: 'Forty pairs of boots', text: tell`A farm outside ${place(goal)}, with too many people on it for the harvest and nobody singing. ${p} is mending a gate, badly, and looks up before you have made a sound.`, if: [late(tell`The camp is half struck. They were leaving tonight, and somebody warned them.`), knowing(tell`You count the boots. They have found more than forty.`)], ways: [['Say who sent you', 'talk'], ['Say nothing, and offer to join', 'join'], ['Take the claimant now, at night', 'take']] },
        middle: [
          { id: 'talk', title: 'A fair hearing', text: tell`${p} pours you something and tells it from the other side: who was promised what, and whose seal was forged. Some of it is even true. “You may as well hear the price,” says ${p}. “It is higher than theirs, and I do not have it yet.”`, choices: [{ text: 'Carry an offer back to court', to: 'mercy' }, { text: 'Change sides', to: 'rising' }] },
          { id: 'join', title: 'Drill', text: tell`They drill at dawn with rakes. By the third day you know the plan, the gate they mean to use, and that the man who will open it is already dead.`, if: [bold(tell`One of them recognises you from the road.`)], choices: [{ text: 'Tell them about the gate', to: 'rising' }, { text: 'Tell the court about the gate', to: 'taken' }] },
          { id: 'take', title: 'By the well', text: tell`It goes wrong at the dog. After that it goes quickly, and you are on the road by first light with ${p} tied to a saddle, talking.`, choices: [{ text: 'Do not listen', to: 'taken' }, { text: 'Listen', to: 'mercy' }] },
          end('mercy', 'A pension and a view', tell`${king} reads the terms twice and signs. ${p} gets a house by the sea, a pension, and a man at the gate who writes everything down. ${c.land(r.id)} sleeps better for it.`, calm(r), `${name(r)} makes its peace`),
          end('rising', 'The gate', tell`The gate opens. By noon there are two courts in ${c.land(r.id)}, and every town has to decide which one to be loyal to.`, rise(r), `A rising in ${name(r)}`),
          end('taken', 'Delivered', tell`You hand over ${p} at a side door. Nobody asks how. The money is exactly right, and you find you do not want to count it twice.`),
        ],
      };
    }
    case 'treasure': {
      const x = w.works[t.work!];
      const site = c.sites.find((s) => s.province === goal && s.year <= year && s.kind !== 'shrine') ?? c.sites.find((s) => s.province === goal && s.year <= year);
      const old = w.realms[x.holders[0].realm];
      return {
        title: upper(c.work(x.id).text), goal, realm: lord, site: site?.id,
        secret: tell`Everyone who has gone looking for ${c.work(x.id)} started from the same map. The map was drawn by the family that stole it.`,
        cast: [{ who: tell`${c.work(x.id)}`, what: `Made in ${x.made} for the rulers of ${name(old)}. ${heldBy(new Set(x.holders.filter((k) => k.realm >= 0 && k.from <= year).map((k) => k.realm)).size)}` }],
        arrive: siteArrival(c, site, year, place(goal), tell`Under ${place(goal)} there is a door that is on nobody’s plan.`),
        middle: [
          { id: 'in', title: 'Below', text: site ? siteText(c, site, year) : tell`A flooded cellar, a second one under it, and a wall that rings hollow.`, if: [knowing(tell`The map is wrong from the third room on, on purpose. You go left where it says right.`)], choices: [{ text: 'Go on to the end', to: 'found' }, { text: 'Turn back with what you have seen', to: 'left' }] },
          { id: 'parley', title: 'Shares', text: tell`They are cold and nearly out of oil, and they have found the first half of the way. You know the second.`, choices: [{ text: 'Go in together', to: 'found', mark: 'shared' }, { text: 'Let them go first', to: 'in' }] },
          { id: 'found', title: 'Smaller than you thought', text: tell`${c.work(x.id)} is wrapped in a soldier’s cloak. It is smaller than in the paintings, and there is a dent in it that no painting shows.`, if: [{ mark: 'shared', text: tell`Your new friends have gone very quiet.` }], choices: [...(lord ? [{ text: `Take it to the court of ${name(lord)}`, to: 'court' }] : []), { text: 'Sell it, a long way from here', to: 'sold' }, { text: 'Put it back', to: 'left' }] },
          ...(lord ? [end('court', 'On a cushion', tell`It is carried in on a cushion, and the whole court stands. For a year or two people in ${c.land(lord.id)} are prouder than they have any reason to be, and it does them good.`, calm(lord), `${upper(c.work(x.id).text)} comes to ${name(lord)}`)] : []),
          end('sold', 'A quiet buyer', tell`The buyer does not haggle, which worries you for years. ${upper(c.work(x.id).text)} is lost again, but this time somebody knows where.`),
          end('left', 'Let it lie', tell`You brick up the wall. The map goes on the fire. It will be somebody else’s turn in a hundred years.`),
        ],
      };
    }
    case 'holy': {
      const f = t.faith!;
      const r = w.realms[t.realm!];
      const keeper = c.realmsAt(year).find((x) => c.faithAt(x, year) === f && x.id !== r.id);
      return {
        title: `The road to ${place(goal).text}`, goal, realm: keeper ?? r,
        secret: tell`The gatekeepers at ${place(goal)} take money from pilgrims and pass on the names. Three groups have gone in this spring. Two came out.`,
        cast: [{ who: tell`${c.faith(f)}`, what: `Its followers are ${w.faiths[f].followers}. “${w.faiths[f].tenet}”` }, { who: tell`${c.land(r.id)}`, what: 'Holds the city, keeps another faith, and is tired of being hated for it.' }],
        arrive: { title: 'The holy city', text: tell`Two hundred pilgrims of ${c.faith(f)} are camped outside ${place(goal)}, where it all began. The gate is shut until they are fewer. Someone has started a hymn.`, if: [late(tell`You are late. There has been one stone thrown already, and nobody will say from which side.`), bold(tell`Word of how you came here has got here first, and the pilgrims make room for you at the front.`)], ways: [['Talk to the garrison', 'garrison'], ['Go in at night by the water gate', 'inside'], ['Stand with the pilgrims', 'stand']] },
          middle: [
          { id: 'garrison', title: 'The captain', text: tell`The captain is twenty-three and has not slept. “If I open it they will take the temple. If I do not they will take the wall. Which would you like to explain to ${c.land(r.id)}?”`, choices: [{ text: 'Open it to ten at a time, unarmed', to: 'open' }, { text: 'Offer the captain a reason to be elsewhere', to: 'riot' }] },
          { id: 'inside', title: 'The first house', text: tell`The house where the prophet lived is a storeroom now. Behind the sacks somebody has kept a lamp lit, every night, for longer than anyone has been alive. She asks if it is over.`, choices: [{ text: 'Bring her out to the pilgrims', to: 'voice' }, { text: 'Tell her not yet, and ask what she needs', to: 'open' }] },
          { id: 'stand', title: 'At the front', text: tell`The hymn has a great many verses. Somewhere in the ninth, the gate moves.`, choices: [{ text: 'Keep them singing', to: 'open' }, { text: 'Go through it', to: 'riot' }] },
          end('open', 'Ten at a time', tell`It takes six days. Nobody gets what they wanted, and nobody dies. In ${place(goal)} it becomes a custom, and then a festival, and people forget there was ever a wall.`, calm(r), `Pilgrims let into ${place(goal).text}`),
          end('riot', 'Through the gate', tell`They have the temple by dark and the granary by morning. ${c.land(r.id)} will have to take its own city back street by street.`, { kind: 'revolt', province: goal }, `${place(goal).text} rises`),
          end('voice', 'The lamp', tell`She says eleven words to them. By winter there are three versions of what the words were, and people willing to die for each.`, { kind: 'prophet', province: goal }, `A new voice in ${place(goal).text}`),
        ],
      };
    }
    case 'child': {
      const r = w.realms[t.realm!];
      const child = c.person(t.person!);
      const mother = w.people[w.people[t.person!].mother];
      const kin = mother && alive(mother, year) ? c.person(mother.id, true) : undefined;
      return {
        title: `A small hand on the seal`, goal, realm: r, not: [t.person!],
        secret: tell`Four orders went out last month with the child’s seal on them. The child was ill in bed for two of them.`,
        cast: [{ who: tell`${child}`, what: `${upper(number(Math.max(1, year - w.people[t.person!].born)))} years old. Notices everything.` }, ...(kin ? [{ who: tell`${kin}`, what: 'The child’s mother. Has not been let in to see them since spring.' }] : [])],
        arrive: { title: 'The palace', text: tell`In ${place(goal)} the regents hold court standing beside an empty chair. ${child} is at lessons, they say. ${child} is always at lessons.`, if: [knowing(tell`The secretary who seals the orders has ink on the wrong hand.`), late(tell`A coach stood ready in the yard all week. It left this morning.`)], ways: [['Get a place in the schoolroom', 'school'], ['Find who holds the seal', 'seal'], ...(kin ? [['Go to the mother', 'mother'] as [string, string]] : [])] },
        middle: [
          { id: 'school', title: 'Lessons', text: tell`${child} waits until the tutor turns round, and says without moving their lips: “They argue about which of them I should be allowed to outlive.”`, choices: [{ text: 'Take the child out tonight', to: 'flight' }, { text: 'Teach the child what to say in council', to: 'speaks' }] },
          { id: 'seal', title: 'The seal', text: tell`There are two seals. The second was cut in ${place(w.land[goal].links[0]?.to ?? goal)}, by a man who was paid well and has since fallen down a well.`, choices: [{ text: 'Show both seals to the whole council', to: 'speaks' }, { text: 'Show them to the army', to: 'coup' }] },
          ...(kin ? [{ id: 'mother', title: 'The mother', text: tell`${kin} has two hundred people who would die for her and has been trying not to use them. “Give me a reason,” she says. “Or give me my child.”`, choices: [{ text: 'Give her the child', to: 'flight' }, { text: 'Give her the reason', to: 'coup' }] } satisfies Scene] : []),
          end('speaks', 'The child speaks', tell`${child} stands on the chair instead of sitting in it, and reads out the four orders, and asks who wrote them. It is very quiet. ${c.land(r.id)} has a ruler after that, whatever the calendar says.`, calm(r), `${child.text} rules ${name(r)}`),
          end('flight', 'The coach', tell`You are over the border by dawn. Behind you the regents give out that ${child} is dead, because it is simpler, and then have to act as if it were so.`, fall(r), `${child.text} is lost to ${name(r)}`),
          end('coup', 'Soldiers on the stairs', tell`It is over in an hour, and it goes on for years. Nobody in ${c.land(r.id)} can agree on who is supposed to have saved whom.`, rise(r), `The regents of ${name(r)} are overthrown`),
        ],
      };
    }
    case 'heirless': {
      const r = w.realms[t.realm!];
      const ruler = c.sovereign(t.person!, r.id, year);
      return {
        title: `The next ruler of ${name(r)}`, goal, realm: r,
        secret: tell`There was a child, thirty years ago, sent to ${place(goal)} with a nurse and a purse. The court has always known. The court has never said so to ${ruler}.`,
        cast: [{ who: tell`${ruler}`, what: 'Old, childless, and surrounded by helpful people.' }, { who: ['The one in question'], what: 'Keeps bees. Has the chin.' }],
        arrive: { title: 'The chin', text: tell`Outside ${place(goal)}, somebody is keeping bees who looks so much like the coins of ${c.land(r.id)} that you take one out to check.`, if: [late(tell`There is a second set of hoofprints at the gate, and they are newer than yours will be.`), knowing(tell`You recognise the nurse from the description. She recognises you from nothing, and reaches for the poker.`)], ways: [['Tell them the truth', 'truth'], ['Ask the nurse for proof', 'nurse'], ['Say nothing and watch who else comes', 'watch']] },
        middle: [
          { id: 'truth', title: 'The truth', text: tell`They laugh, and then they do not. “And if I say no?” The bees are very loud.`, choices: [{ text: 'Then we were never here', to: 'refused' }, { text: 'Then someone else will come, and they will not ask', to: 'heir' }] },
          { id: 'nurse', title: 'A ring in a flour jar', text: tell`She has a ring and a letter. The ring is real. The letter is in the hand of the present chancellor, and it does not say what he will say it says.`, choices: [{ text: 'Take both to the old ruler', to: 'heir' }, { text: 'Take the letter to the chancellor', to: 'warlord' }] },
          { id: 'watch', title: 'The other party', text: tell`They come at dusk, six of them, ${guardOf(lord)}. They have brought a shovel.`, choices: [{ text: 'Stop them', to: 'heir' }, { text: 'Make them an offer', to: 'warlord' }] },
          end('heir', 'In the long gallery', tell`${ruler} walks round them once, slowly, and says: “You have my father’s ears, poor thing.” It is announced that week. For the first time in years people in ${c.land(r.id)} start building things that take longer than a year.`, calm(r), `${name(r)} has an heir`),
          end('refused', 'Bees', tell`You ride back and say the trail was cold. ${ruler} looks at you for a while and thanks you. The question is still open when the old ruler dies, and it is not a long wait.`, fall(r), `${name(r)} is left without an heir`),
          end('warlord', 'A strong hand', tell`What ${c.land(r.id)} gets in the end is not an heir but a general, with a paper that says otherwise. The paper is excellent. So, unfortunately, is the general.`, { kind: 'conqueror', province: c.capitalAt(r, year) }, `A general takes ${name(r)}`),
        ],
      };
    }
    case 'stateless': {
      const k = t.culture!;
      const r = w.realms[t.realm!];
      const people = c.culture(k);
      const word = w.cultures[k].language.words.get('hearth') ?? '';
      return {
        title: `Speaking ${w.cultures[k].name}`, goal,
        secret: tell`The petition has been handed in eleven times. The clerks of ${c.land(r.id)} have a drawer for it.`,
        cast: [{ who: tell`${people}`, what: 'Pay taxes in one language and swear in another.' }, { who: tell`${c.land(r.id)}`, what: 'Rules most of them, and has never learned the word for it.' }],
        arrive: { title: 'The schoolroom after dark', text: tell`In ${place(goal)} the lesson after the lesson is held with the shutters closed. The first word on the slate is ${word}, which means hearth. The teacher does not put the chalk down when you come in.`, if: [bold(tell`They have heard how you got here. Someone moves up to make room.`), late(tell`Two desks are empty. They were not empty last week.`)], ways: [['Take the petition a twelfth time', 'petition'], ['Ask what else is under the floor', 'arms']] },
        middle: [
          { id: 'petition', title: 'The drawer', text: tell`The clerk opens the drawer. It is quite full. “I am from there,” he says, very quietly, in the wrong language for this building.`, choices: [{ text: 'Read all twelve aloud in the square', to: 'charter' }, { text: 'Ask him for the garrison’s duty roster', to: 'arms' }] },
          { id: 'arms', title: 'Under the floor', text: tell`Pikes, mostly, and one very old banner that everybody touches. They were waiting for someone from outside to tell them it was not hopeless. They are all looking at you.`, choices: [{ text: 'Tell them it is not hopeless', to: 'rising' }, { text: 'Tell them the truth', to: 'charter' }] },
          end('charter', 'A charter', tell`It is a small charter. A school, a court that hears cases in their own tongue, a day in autumn. It is astonishing how much quieter ${c.land(r.id)} becomes.`, calm(r), `A charter for ${people.text}`),
          end('rising', 'The banner', tell`The banner goes up over ${place(goal)} at first light. It has been folded so long that it hangs in squares.`, { kind: 'revolt', province: goal }, `${people.text} rise at ${place(goal).text}`),
        ],
      };
    }
    case 'memory': {
      const old = w.realms[t.realm!];
      const site = c.sites.find((s) => s.kind === 'crypt' && s.of === old.id && s.year <= year);
      return {
        title: `The last servant of ${name(old)}`, goal, realm: lord, site: site?.id,
        secret: tell`The old steward of ${c.land(old.id)} is alive. He is ${rng.int(78, 91)}, and he still has the keys.`,
        cast: [{ who: ['The steward'], what: `Served the last court of ${name(old)}. Still dusts.` }, ...(lord ? [{ who: tell`${c.land(lord.id)}`, what: 'Rules here now. Would like the keys.' }] : [])],
        arrive: { title: 'The keys', text: tell`He lives over a chandler’s in ${place(goal)} and lays a table for nineteen on the old feast days. “You will want to see them, I suppose,” he says, and reaches for his coat.`, if: [late(tell`He is worse than you were told. The doctor on the stairs shakes her head.`), knowing(tell`You ask for the keys by the right name, and he sits down suddenly.`)], ways: [...(site ? [['Go with him to the tombs', 'tombs'] as [string, string]] : []), ['Ask who else still comes to the table', 'table'], ['Ask him for the keys', 'keys']] },
        middle: [
          ...(site ? [{ id: 'tombs', title: 'The tombs', text: tell`${siteText(c, site, year)} He greets each of them by name.`, choices: [{ text: 'Bury him here, when it is time, as he asks', to: 'rest' }, { text: 'Take what would still raise an army', to: 'banner' }] } satisfies Scene] : []),
          { id: 'table', title: 'Nineteen places', text: tell`Seven of them, tonight. A judge, two sisters, a man who owns half the docks. They pass the salt with great care, and they are all watching to see what you will do.`, choices: [{ text: 'Drink to absent friends, and leave it there', to: 'rest' }, { text: 'Ask what they are waiting for', to: 'banner' }] },
          { id: 'keys', title: 'A fair price', text: tell`“They do not open anything,” he says. “They changed the locks the first week. That is not what they are for.”`, choices: [{ text: 'Leave them with him', to: 'rest' }, { text: 'Hold them up in the market square', to: 'banner' }] },
          end('rest', 'The last feast', tell`He dies in the spring. There are nineteen at the funeral, and then they go home, and ${c.land(old.id)} is properly over.`),
          end('banner', 'Unfolded', tell`It turns out that people had been waiting. By the end of the week ${place(goal)} has two flags and is not sure which of them is the new one.`, { kind: 'revolt', province: goal }, `${name(old)} is remembered at ${place(goal).text}`),
        ],
      };
    }
    case 'occupied': {
      const r = w.realms[t.realm!];
      const foe = w.realms[w.occupierLog.at(goal, year)];
      const reign = c.reignAt(r, year);
      const king = reign ? c.sovereign(reign.person, r.id, year) : c.land(r.id);
      return {
        title: `Out of ${place(goal).text}`, goal, realm: r, not: reign ? [reign.person] : [],
        secret: tell`${king} never left ${place(goal)}. The coach that went out by the north gate was empty.`,
        cast: [{ who: tell`${king}`, what: 'Hiding in their own capital, and not good at it.' }, { who: tell`${c.land(foe.id)}`, what: 'Holds the walls. Is going house to house.' }],
        arrive: { title: 'The occupied city', text: tell`Soldiers of ${c.land(foe.id)} are painting numbers on the doors in ${place(goal)}. They have reached the street before the one you want.`, if: [late(tell`They have reached the street you want.`), bold(tell`Your faces are on a sheet by the gate, drawn by someone who dislikes noses.`)], ways: [['Go in as a burial party', 'coffin'], ['Start something at the other end of the city', 'fire']] },
        middle: [
          { id: 'coffin', title: 'A heavy coffin', text: tell`${king} fits, just. At the gate the sergeant puts his hand flat on the lid, says a prayer in the accent of ${c.land(foe.id)}, and asks who it was.`, choices: [{ text: 'Say it was your father', to: 'escape' }, { text: 'Say nothing', to: 'caught' }] },
          { id: 'fire', title: 'The granary', text: tell`It was only meant to smoke. By midnight the whole city is out with buckets, theirs and ours together, and nobody is guarding anything.`, choices: [{ text: 'Get the court out now', to: 'escape' }, { text: 'Open the gates to the army outside', to: 'relief' }] },
          end('escape', 'The far bank', tell`From the far bank ${king} looks back for as long as it is safe to, and then a little longer. A court in a tent is still a court.`, calm(r), `The court of ${name(r)} escapes`),
          end('caught', 'The lid', tell`He opens it. He is very polite about it. ${upper(c.land(r.id).text)} will need a new ruler, and will have to choose one in a hurry.`, fall(r), `${name(r)} loses its ruler`),
          end('relief', 'Morning', tell`The army of ${c.land(r.id)} comes in through its own gate, over its own burnt bread. There is not much cheering. But they are in.`, calm(r), `${place(goal).text} is relieved`),
        ],
      };
    }
    case 'plague': {
      const x = w.plagues[t.plague!];
      const sick = c.plague(x.id);
      const next = w.land[goal].links.map((l) => l.to).filter((p) => !(x.struck.has(p) && x.struck.get(p)! <= year)).sort((a, b) => c.cityAt(b, year) - c.cityAt(a, year))[0];
      const safe = next ?? goal;
      return {
        title: `Ahead of ${sick.text}`, goal, realm: lord,
        secret: tell`The first to fall ill in ${place(goal)} was a carter. Nobody has asked what was in the cart, or where the rest of it went.`,
        cast: [{ who: tell`${sick}`, what: `Began in ${c.place(x.origin, year).text} in ${x.start}.` }, { who: ['The physician'], what: 'Has stopped writing down the names and started writing down the streets.' }],
        arrive: { title: 'The street plan', text: tell`The physician at ${place(goal)} has a plan of the town with pins in it. The pins make a line. The line goes to one warehouse, and from there down the road to ${place(safe)}.`, if: [bold(tell`One of you has started to cough. It is probably dust.`), knowing(tell`You tell her about the carter. She puts in one more pin and says a word you did not know physicians knew.`)], ways: [['Burn the warehouse', 'burn'], ['Go after the cart', 'cart']] },
        middle: [
          { id: 'burn', title: 'The warehouse', text: tell`It belongs to the man who feeds half the town. He is standing in front of it with his sons.`, choices: [{ text: 'Burn it anyway', to: 'stopped' }, { text: 'Leave it, and go after the cart', to: 'cart' }] },
          { id: 'cart', title: 'The cart', text: tell`You catch it a mile short of ${place(safe)}. The driver is a girl of fourteen who has been told to deliver it or not come home. She is not coughing yet.`, if: [late(tell`There is an empty space in the back, the size of one crate.`)], choices: [{ text: 'Burn the cart, and pay her for it', to: 'stopped' }, { text: 'Let her through', to: 'spread' }] },
          end('stopped', 'Ash', tell`It does not end ${sick}. It ends it here. ${place(safe)} never learns how close it came, and complains about the smell of smoke.`, { kind: 'bounty', province: safe }, `${place(safe).text} is spared`),
          end('spread', 'Delivered', tell`She waves from the gate. By the new moon they are painting doors in ${place(safe)}.`, { kind: 'plague', province: safe }, `Sickness carried to ${place(safe).text}`),
        ],
      };
    }
    case 'ruins': {
      const x = w.works[t.work!];
      const site = c.sites.find((s) => s.kind === 'ruin' && s.of === x.id && s.year <= year);
      return {
        title: `Under ${c.work(x.id).text}`, goal, realm: lord, site: site?.id,
        secret: tell`The builder’s accounts are still in the archive. They paid for nine rooms. There are eight on the plan.`,
        cast: [{ who: tell`${c.person(x.maker, true)}`, what: `Built it, and finished in ${x.made}. Had one room left off the plan.` }],
        arrive: siteArrival(c, site, year, place(goal), tell`Sheep graze where ${c.work(x.id)} stood. One of them went down a hole last week, and it is still calling.`),
        middle: [
          { id: 'in', title: 'Below', text: site ? siteText(c, site, year) : tell`Vaults, one after another, all sound.`, if: [knowing(tell`You count rooms as you go. One, two, three.`)], choices: [{ text: 'Find the room that is not on the plan', to: 'ninth' }, { text: 'Get the sheep out, and go home', to: 'home' }] },
          { id: 'parley', title: 'By lamplight', text: tell`They have been down here eleven days. They came for stone and stayed for something else, and they do not agree on what it is.`, choices: [{ text: 'Ask to be shown', to: 'ninth' }, { text: 'Advise them to leave, and do the same', to: 'home' }] },
          { id: 'ninth', title: 'The ninth room', text: tell`A bed, a desk and a window that looks onto bare rock, carved with great care to look like a view. ${c.person(x.maker)} lived here. On the desk is a book of questions, all in one hand, and in the margins, in another, the answers.`, choices: [{ text: 'Bring the book up into the light', to: 'book' }, { text: 'Leave it, and close the door', to: 'home' }] },
          end('book', 'The margins', tell`It is copied by hand, then by many hands. Nobody can say who wrote the answers. Before long there are people in ${place(goal)} who get up early to read them aloud.`, { kind: 'prophet', province: goal }, `The book from under ${place(goal).text}`),
          end('home', 'The sheep', tell`The shepherd is delighted. You tell the court it was empty. It is, in its way, the truth: there was nobody there.`),
        ],
      };
    }
    case 'war': {
      const x = w.wars[t.war!];
      const [a, d] = [w.realms[x.attackers[0]], w.realms[x.defenders[0]]];
      return {
        title: `A letter through the lines`, goal, realm: a.claimantOf >= 0 ? d : a,
        secret: tell`There have been three letters already. Somebody on this side has been opening them, and it is not the enemy who wants the war to go on.`,
        cast: [{ who: tell`${c.land(a.id)}`, what: `Began it in ${x.start}.` }, { who: tell`${c.land(d.id)}`, what: 'Did not begin it, and mentions this often.' }],
        arrive: { title: 'Between the camps', text: tell`At ${place(goal)} the two armies are so close that they have started to borrow each other’s cooking pots. The letter is for the other side’s commander. It is not sealed properly.`, if: [late(tell`There was a skirmish this morning. They are borrowing each other’s stretchers.`), bold(tell`Both sets of sentries have heard of you, and both think you are on their side.`)], ways: [['Deliver it as it is', 'deliver'], ['Read it first', 'read']] },
        middle: [
          { id: 'read', title: 'What it says', text: tell`It offers terms, and good ones. Underneath, in a different ink, someone has added a sentence that would make any commander alive tear it up.`, choices: [{ text: 'Cut off the last sentence', to: 'deliver', mark: 'mended' }, { text: 'Find who added it', to: 'traitor' }] },
          { id: 'deliver', title: 'The commander’s tent', text: tell`The commander reads it standing, then sitting. Outside, somebody on one side has a fiddle, and somebody on the other knows the words.`, if: [{ mark: 'mended', text: tell`A thumb runs along the cut edge. Nothing is said about it.` }], choices: [{ text: 'Wait for the answer', to: 'peace' }, { text: 'Use the moment for something else', to: 'knife' }] },
          { id: 'traitor', title: 'The other ink', text: tell`The ink is the quartermaster’s. He sells boots to both armies and has two daughters to marry off.`, choices: [{ text: 'Show his ledgers to both camps', to: 'peace' }, { text: 'Ask for a share', to: 'on' }] },
          end('peace', 'Terms', tell`They sign it on a drum. ${c.war(x.id)} has cost more than anyone will admit, and it is over, and the fiddler does not know what to play.`, calm(a.claimantOf >= 0 ? d : a), `Peace at ${place(goal).text}`),
          end('knife', 'A lamp goes out', tell`It is quick. It is also, you learn, the only person over there who wanted to stop. ${c.land(d.id)} will not forget it.`, fall(d.claimantOf >= 0 ? a : d), `Murder in the camp at ${place(goal).text}`),
          end('on', 'Boots', tell`Good boots, too. The war goes on in them.`),
        ],
      };
    }
  }
}

const heldBy = (courts: number): string => (courts > 1 ? `${upper(number(courts))} courts have had it since.` : 'It never belonged to anyone else.');

function siteText(c: Chronicle, site: Site, year: number): Rich {
  const two = roomsOf(c, site, year, 0).chambers.slice(2, 4);
  return tell`${upper(two[0].name)}. ${two[0].text} ${upper(two[1].name)}. ${two[1].text}`;
}

function siteArrival(c: Chronicle, site: Site | undefined, year: number, place: Link, fallback: Rich): Script['arrive'] {
  if (!site) return { title: 'The way in', text: fallback, if: [late(tell`There is fresh earth by the door.`)], ways: [['Go in', 'in'], ['Speak to whoever is already here', 'parley']] };
  const origin = originOf(c, site, year);
  return { title: 'The way in', text: tell`${fallback} It goes down into ${c.site(site.id)}. ${origin.human ? 'Somebody is there before you.' : 'You are not the first.'} ${origin.now}`, if: [late(origin.human ? tell`They have had time to post a watch.` : tell`It is nearly dark, and it will be darker inside.`), bold(tell`Somebody in ${place} has lit a lamp and put it out again, twice.`)], ways: origin.human ? [['Go in quietly', 'in'], ['Make yourselves known', 'parley']] : [['Go in quietly', 'in'], ['Go in making a great deal of noise', 'in']] };
}
