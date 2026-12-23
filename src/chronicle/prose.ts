import { CRAFTS } from '../sim/crafts.ts';
import type { ChangeKind, HistoryEvent, WarKind } from '../sim/types.ts';
import { tell, type Chronicle, type Link, type Rich } from './chronicle.ts';

export function count(n: number): string {
  if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)} million`;
  if (n >= 1e4) return `${Math.round(n / 1000).toLocaleString('en')},000`;
  if (n >= 995) return (Math.round(n / 100) * 100).toLocaleString('en');
  return String(Math.max(1, Math.round(n / 10) * 10));
}

const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
export const number = (n: number): string => WORDS[n] ?? String(n);
export const withArticle = (noun: string): string => `${/^[aeiou]/i.test(noun) ? 'an' : 'a'} ${noun}`;
export const provinces = (n: number): string => (n === 1 ? 'one province' : `${number(n)} provinces`);
export const sentence = (rich: Rich): Rich => {
  const out = [...rich];
  const first = out[0];
  if (typeof first === 'string') out[0] = first.charAt(0).toUpperCase() + first.slice(1);
  else if (first) out[0] = { ...first, text: first.text.charAt(0).toUpperCase() + first.text.slice(1) };
  return out;
};

/** Capitals wherever a sentence begins, even when it begins with a name that carries its own “the”. */
export function sentences(rich: Rich): Rich {
  let fresh = true;
  return rich.map((part) => {
    const raw = typeof part === 'string' ? part : part.text;
    let text = fresh ? raw.replace(/^(\s*[“]?)(\p{Ll})/u, (_, a: string, b: string) => a + b.toUpperCase()) : raw;
    if (typeof part === 'string') text = text.replace(/([.?!]”? +“?)(\p{Ll})/gu, (_, a: string, b: string) => a + b.toUpperCase());
    if (text) fresh = /[.?!]”?\s+“?$/.test(text);
    return typeof part === 'string' ? text : { ...part, text };
  });
}

const PRETEXT: Record<WarKind, string> = {
  border: 'over', reconquest: 'to win back', claim: 'to press a claim to the throne in', holy: 'in the name of the faith, for', independence: 'over',
  civil: 'over', rivalry: 'out of old hatred, for', coalition: 'to break its power, beginning at', conquest: 'and meant to have it all, beginning with',
};

export const CHANGE_TEXT: Record<ChangeKind, string> = {
  death: 'A ruler was marked for death',
  plague: 'A sickness was let loose',
  earthquake: 'The ground was made to open',
  bounty: 'The soil was blessed',
  prophet: 'A voice was given to a prophet',
  revolt: 'The people were stirred to revolt',
  war: 'Two courts were set against each other',
  peace: 'A realm was granted calm',
  conqueror: 'A conqueror was sent into the world',
  found: 'A free people was given a crown',
};

/** One or two sentences for an event, with links to everyone involved. */
export const describe = (c: Chronicle, e: HistoryEvent): Rich => sentence(write(c, e));

function write(c: Chronicle, e: HistoryEvent): Rich {
  const { w } = c;
  const y = e.year;
  const vary = <T>(...options: T[]): T => options[(e.id * 7 + e.year) % options.length];
  const at = (): Link => c.place(e.province!, y);
  const realm = (): Link => c.land(e.realm!);
  const foe = (): Link => c.land(e.foe!);
  const who = (): Link => c.person(e.person!);
  const other = (): Link => c.person(e.rival!);
  const owned = e.realm !== undefined && e.realm >= 0;
  const inRealm = (): Rich => (owned ? tell` in ${realm()}` : []);

  switch (e.kind) {
    case 'realm founded': {
      const from = e.foe !== undefined && e.foe >= 0;
      return from
        ? tell`${who()} took power in ${at()} and founded ${c.realm(e.realm!, y)} on land that had been ${c.land(e.foe!)}’s.`
        : vary(
            tell`${who()} gathered ${c.culture(e.culture!)} around ${at()} and founded ${c.realm(e.realm!, y)}.`,
            tell`${c.realm(e.realm!, y)} was founded at ${at()} by ${who()}.`,
          );
    }
    case 'realm expands':
      if (e.foe !== undefined) return tell`${foe()} gave up its distant outpost of ${at()} to ${realm()}.`;
      return vary(tell`${realm()} brought ${at()} under its rule.`, tell`Settlers from ${realm()} took possession of ${at()}.`, tell`${at()} accepted the rule of ${realm()}.`);
    case 'realm falls':
      return tell`After ${e.amount!} years, ${realm()} was no more. What remained around ${at()} became ${foe()}.`;
    case 'empire proclaimed':
      return vary(tell`${who()} was hailed as emperor at ${at()}, and ${realm()} became an empire.`, tell`No longer content with a crown, ${who()} proclaimed ${c.realm(e.realm!, y)} at ${at()}.`);
    case 'capital moved':
      return tell`The court of ${realm()} moved to ${at()}.`;
    case 'ruler dies': {
      const p = w.people[e.person!];
      return tell`${c.sovereign(e.person!, e.realm!, y - 1)} of ${realm()} ${p.death ?? 'died'} at ${Math.max(0, y - p.born)}, after ${e.amount! < 1 ? 'less than a year' : e.amount === 1 ? 'one year' : `${e.amount} years`} in power.`;
    }
    case 'ruler crowned':
      return e.note === 'election' ? tell`${who()} was chosen to lead ${realm()}.` : e.note === 'inheritance' ? tell`${who()} inherited ${realm()}.` : tell`${who()} took the throne of ${realm()}.`;
    case 'new house':
      return tell`${other()} left no heir, and the lords of ${realm()} raised ${who()} of ${c.house(e.house!)} to the throne.`;
    case 'royal union':
      return tell`The crown of ${foe()} passed by blood to ${who()}, and ${foe()} was joined to ${realm()}.`;
    case 'regency':
      return tell`${who()} came to the throne of ${realm()} aged ${number(Math.max(1, e.amount!))}, and others governed in the child’s name.`;
    case 'marriage':
      return tell`${who()} of ${realm()} married ${other()} of ${foe()}.`;
    case 'succession crisis':
      return e.foe !== undefined
        ? tell`${other()} of ${foe()} had the better claim to ${realm()}, but its lords crowned ${who()} instead.`
        : vary(tell`${other()} disputed ${who()}’s right to ${realm()} and raised an army at ${at()}.`, tell`Two claimants, one throne: ${other()} rose against ${who()} at ${at()}, and ${realm()} split.`);
    case 'civil war ends':
      return e.won ? tell`${who()} won ${c.war(e.war!)} and took the throne of ${realm()}.` : tell`${who()} put down ${other()}’s rising and kept the throne of ${realm()}.`;
    case 'partition':
      return tell`Neither side could win ${c.war(e.war!)}. ${realm()} was divided, and ${other()} kept the rest as ${foe()}.`;
    case 'survival':
      return e.foe !== undefined
        ? tell`With the rest of ${realm()} lost to ${foe()}, ${who()} was the only claimant left standing, and the realm lived on at ${at()}.`
        : tell`${who()} was the only claimant left standing, and ${realm()} lived on at ${at()}.`;
    case 'coup':
      return tell`General ${who()} deposed ${other()} and seized power in ${realm()}.`;
    case 'revolt':
      return vary(tell`${at()} rose against ${foe()} under ${who()} and declared itself ${c.realm(e.realm!, y)}.`, tell`${who()} led ${at()} out of ${foe()}, calling the new state ${realm()}.`);
    case 'restoration':
      return tell`${at()} threw off ${foe()}, and ${who()} raised the old banner of ${realm()} again.`;
    case 'collapse':
      return vary(tell`${c.realm(e.realm!, y - 1)} came apart. ${cap(number(e.amount!))} new states rose from its provinces.`, tell`The governors stopped answering ${at()}, and ${realm()} broke into pieces.`);
    case 'submission':
      return vary(tell`Too small to stand alone, ${foe()} accepted the rule of ${realm()}.`, tell`${foe()} laid down its crown and became part of ${realm()}.`);
    case 'alliance':
      return tell`${realm()} and ${foe()} swore an alliance.`;
    case 'war begins': {
      const war = w.wars[e.war!];
      if (war.kind === 'coalition') return tell`Fearing ${foe()}, its neighbours made common cause under ${realm()} and began ${c.war(war.id)}.`;
      if (war.kind === 'holy') return tell`${realm()} called a holy war in the name of ${c.faith(war.faith)} and marched on ${at()}, in ${foe()}.`;
      const why = tell`${PRETEXT[war.kind]} ${at()}`;
      return e.person !== undefined && e.person >= 0
        ? vary(
            tell`${who()} of ${realm()} went to war with ${foe()} ${why}.`,
            tell`${realm()} attacked ${foe()} ${why}.`,
            tell`${who()} led ${realm()} against ${foe()} ${why}.`,
          )
        : tell`${realm()} attacked ${foe()} ${why}.`;
    }
    case 'joins war':
      return tell`${realm()} entered ${c.war(e.war!)} against ${foe()}.`;
    case 'battle': {
      const [victor, loser] = e.won ? [who(), other()] : [other(), who()];
      return e.won
        ? vary(tell`${victor} of ${realm()} beat ${loser} of ${foe()} at ${at()}. ${cap(count(e.amount!))} died.`, tell`At ${at()}, ${realm()} broke the army of ${foe()}, at a cost of ${count(e.amount!)} lives.`)
        : vary(tell`${foe()} threw ${realm()} back from ${at()}. ${cap(count(e.amount!))} died.`, tell`${victor} held ${at()} for ${foe()} against ${loser}. ${cap(count(e.amount!))} died.`);
    }
    case 'siege':
      return e.won ? tell`${at()} fell to ${who()} of ${realm()} after a siege that killed ${count(e.amount!)}.` : tell`${at()} withstood a siege by ${realm()} that killed ${count(e.amount!)}.`;
    case 'sack':
      return tell`The army of ${realm()} sacked ${at()}, the capital of ${foe()}. ${cap(count(e.amount!))} of its people were killed.`;
    case 'peace': {
      const war = w.wars[e.war!];
      if (war.kind === 'independence') {
        return war.outcome === 'attackers' ? tell`${realm()} crushed ${c.war(e.war!)}.` : war.outcome === 'defenders' ? tell`${foe()} gave up the fight, and ${realm()} was free.` : tell`${c.war(e.war!)} ended with ${foe()} still standing.`;
      }
      return e.amount
        ? tell`${c.war(e.war!)} ended. ${foe()} gave up ${provinces(e.amount)} to ${realm()}${e.amount === 1 ? tell`: ${at()}` : ''}.`
        : e.realm === war.attackers[0] && war.outcome === 'stalemate'
          ? tell`${c.war(e.war!)} ended with nothing gained by either side.`
          : tell`${c.war(e.war!)} ended in favour of ${realm()}, though no land changed hands.`;
    }
    case 'annexation':
      return vary(tell`${realm()} swallowed the last of ${foe()} at the end of ${c.war(e.war!)}.`, tell`${foe()} ceased to exist. ${realm()} took all it had left.`);
    case 'faith founded':
      return tell`In ${at()}, ${who()} began to preach ${c.faith(e.faith!)}.`;
    case 'schism':
      return tell`${who()} broke with ${c.faith(w.faiths[e.faith!].parent)} at ${at()}, and those who followed kept ${c.faith(e.faith!)}.`;
    case 'conversion':
      return tell`${who()} of ${realm()} took up ${c.faith(e.faith!)}, and the court followed.`;
    case 'persecution':
      return tell`${realm()} turned on its own ${w.faiths[e.faith!].followers}.`;
    case 'people born':
      return tell`Long apart from ${w.cultures[e.culture!].parent >= 0 ? c.culture(w.cultures[e.culture!].parent) : 'their kin'}, the people of ${realm()} began to call themselves ${c.culture(e.culture!)}.`;
    case 'place renamed':
      return tell`${e.note!} came to be called ${at()}, in the tongue of ${c.culture(e.culture!)}.`;
    case 'invention':
      return tell`${who()} of ${at()} taught ${owned ? realm() : 'the world'} ${CRAFTS[e.craft!].gerund}.`;
    case 'wonder built':
      return tell`${who()} finished ${c.work(e.work!)}.`;
    case 'wonder lost':
      return tell`${c.work(e.work!)} was destroyed, ${y - w.works[e.work!].made} years after it was built.`;
    case 'book written': {
      const x = w.works[e.work!];
      const about = w.events[x.about];
      return tell`${who()} of ${at()} wrote ${c.work(x.id)}, ${withArticle(x.form)} of ${subject(c, about)}.`;
    }
    case 'treasure made':
      return tell`${c.work(e.work!)} was made for ${who()} at ${at()}.`;
    case 'treasure taken':
      return tell`${c.work(e.work!)} was carried off from ${foe()} to ${realm()}.`;
    case 'treasure lost':
      return tell`${c.work(e.work!)} vanished in the fall of ${at()}.`;
    case 'treasure found':
      return tell`${c.work(e.work!)}, long thought lost, came to light near ${at()} and was brought to the court of ${realm()}.`;
    case 'plague':
      return tell`${c.plague(e.plague!)} broke out in ${at()}.`;
    case 'plague ends': {
      const x = w.plagues[e.plague!];
      return tell`${c.plague(e.plague!)} burned itself out after ${number(Math.max(1, x.end - x.start))} ${x.end - x.start > 1 ? 'years' : 'year'}. It had killed ${count(e.amount!)}.`;
    }
    case 'famine':
      return vary(tell`The harvest failed around ${at()}, and ${realm()} starved.`, tell`Drought came to ${at()}. ${realm()} went hungry for years.`);
    case 'earthquake':
      return tell`An earthquake struck ${at()}${inRealm()} and killed ${count(e.amount!)}.`;
    case 'eruption':
      return tell`The mountain above ${at()} exploded. Ash dimmed the sun, and for years harvests failed everywhere.`;
    case 'flood':
      return tell`The river rose over ${at()} and drowned ${count(e.amount!)}.`;
    case 'city rises':
      return e.amount === 100000 ? tell`${at()}${inRealm()} became a city of a hundred thousand.` : tell`${at()}${inRealm()} had grown into a great city.`;
    case 'castle built':
      return tell`${realm()} built the castle of ${e.note!} above ${at()}, to watch the road to ${c.place(e.amount!, y)}.`;
    case 'monastery founded':
      return tell`Followers of ${c.faith(e.faith!)} founded the monastery of ${e.note!}, outside ${at()}.`;
    case 'school founded':
      return tell`${at()} opened a school of ${['law', 'medicine', 'grammar', 'music', 'numbers', 'painting'][e.amount!]}, the first in that part of ${realm()}.`;
    case 'bridge built':
      return tell`A stone bridge was finished at ${at()}. The ferrymen petitioned ${who()} against it, and lost.`;
    case 'charter':
      return tell`${who()} of ${realm()} granted ${at()} a charter: ${['its own court', 'its own walls and the keeping of them', 'a fair of nine days', 'freedom from the salt tax'][e.amount!]}, in return for a loan.`;
    case 'law code':
      return tell`${who()} had the laws of ${realm()} written down and read aloud in every market.`;
    case 'voyage':
      return tell`Captain ${who()} of ${realm()} came home from ${at()} with ${['a chart nobody believed', 'half the crew and a hold full of dyes', 'a bird that could swear', 'seeds, sickness and a map', 'two ships fewer and a great deal to say'][e.amount!]}.`;
    case 'tournament':
      return tell`${who()} held a tournament at ${at()}. ${e.rival !== undefined ? tell`${other()} took the prize${['', ' with a broken wrist', ', to general surprise', ' and gave it away', ' for the third time'][e.amount!]}` : 'A stranger took the prize and would not give a name'}.`;
    case 'pilgrimage':
      return tell`${who()} of ${realm()} went on pilgrimage to ${at()}${e.foe !== undefined ? tell`, through ${foe()}, unarmed` : ''}.`;
    case 'embassy':
      return tell`Envoys from ${realm()} reached the court of ${foe()} with ${['forty bolts of cloth', 'a clock', 'a pair of cranes', 'a proposal nobody had expected', 'a physician', 'a letter that took three days to translate'][e.amount!]}.`;
    case 'attempt':
      return tell`Someone tried to kill ${who()} of ${realm()}${[', with poison meant for wine', ' at prayer', '. The dog died instead', ', from a window that had been bricked up the week before', ', and was found to be in the pay of nobody at all', '. The guard who stopped it was promoted, and then dismissed'][e.amount!]}.`;
    case 'scandal':
      return tell`All of ${at()} was talking about ${who()} and ${['the portrait', 'the dancing master', 'a letter read out by mistake', 'the second set of rooms', 'the missing necklace', 'the child at the farm'][e.amount!]}.`;
    case 'jubilee':
      return tell`${realm()} marked ${who()}’s ${e.amount === 25 ? 'twenty-fifth' : e.amount === 40 ? 'fortieth' : 'fiftieth'} year in power${e.amount === 25 ? ' with three days of free bread' : '. Few could remember anyone else'}.`;
    case 'comet':
      return e.amount === 0
        ? tell`A comet hung over ${at()} for a month. It was the first anyone had written down.`
        : tell`The comet came back, as it had in ${w.events[e.causes[0]]?.year ?? y}. In ${at()} people paid to stand on roofs.`;
    case 'feud':
      return tell`${who()} and ${other()} stopped speaking. ${realm()} had two courts for a while, at opposite ends of the same palace.`;
    case 'trial':
      return tell`In ${at()}, ${number([1, 3, 7, 12][e.amount!])} ${e.amount === 0 ? 'person was' : 'people were'} tried for keeping ${c.faith(e.faith!)}. ${['The judge was one of them', 'All were fined, and all paid', 'They were sent over the border', 'The crowd would not let the sentence be read'][e.amount!]}.`;
    case 'bandits':
      return tell`The road past ${at()} was not safe that year. ${['The bandits wore uniforms', 'The bandits kept accounts', 'Two tax collectors were sent home without their trousers', 'Everyone knew where the bandits lived, and nobody said', 'The bandits were led by a priest'][e.amount!]}.`;
    case 'frost fair':
      return tell`The river froze at ${at()}, and stalls were set up on the ice.`;
    case 'intervention':
      return tell`${CHANGE_TEXT[e.note as ChangeKind]}, at ${at()}.`;
    default:
      return [];
  }
}

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** A noun phrase for an event, for use inside another sentence. */
export function subject(c: Chronicle, e: HistoryEvent): Rich {
  const y = e.year;
  switch (e.kind) {
    case 'war begins': case 'peace': case 'annexation': case 'civil war ends': case 'partition': return tell`${c.war(e.war!)}`;
    case 'battle': case 'siege': return tell`the ${e.kind} of ${c.place(e.province!, y)}`;
    case 'sack': return tell`the sack of ${c.place(e.province!, y)}`;
    case 'collapse': case 'realm falls': return tell`the fall of ${c.land(e.realm!)}`;
    case 'empire proclaimed': return tell`the rise of ${c.land(e.realm!)}`;
    case 'realm founded': case 'restoration': case 'revolt': return tell`the founding of ${c.land(e.realm!)}`;
    case 'faith founded': case 'schism': return tell`the teachings of ${c.person(e.person!)}`;
    case 'conversion': return tell`the conversion of ${c.land(e.realm!)}`;
    case 'plague': case 'plague ends': return tell`${c.plague(e.plague!)}`;
    case 'eruption': return tell`the year without a sun`;
    case 'earthquake': return tell`the shaking of ${c.place(e.province!, y)}`;
    case 'famine': return tell`the hungry years in ${c.land(e.realm!)}`;
    case 'invention': return tell`${CRAFTS[e.craft!].name}`;
    case 'succession crisis': return tell`the quarrel over ${c.land(e.realm!)}`;
    case 'royal union': return tell`the union of ${c.land(e.foe!)} and ${c.land(e.realm!)}`;
    case 'wonder built': case 'wonder lost': return tell`${c.work(e.work!)}`;
    case 'people born': return tell`the beginnings of ${c.culture(e.culture!)}`;
    case 'new house': return tell`the rise of ${c.house(e.house!)}`;
    case 'coup': return tell`${c.person(e.person!)}’s seizure of ${c.land(e.realm!)}`;
    case 'city rises': return tell`the splendour of ${c.place(e.province!, y)}`;
    case 'comet': return tell`the comet`;
    case 'law code': return tell`the laws of ${c.person(e.person!)}`;
    case 'voyage': return tell`the voyage of ${c.person(e.person!)}`;
    case 'intervention': return tell`a strange providence at ${c.place(e.province!, y)}`;
    default: return e.realm !== undefined && e.realm >= 0 ? tell`the deeds of ${c.land(e.realm)}` : tell`those times`;
  }
}
