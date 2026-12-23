import { mix, Rng } from '../util/rng.ts';

/**
 * Invented languages.
 *
 * Each language has a sound palette and a small dictionary. Places are named by compounding
 * dictionary words that suit the site, so a name can always be translated. A daughter
 * language inherits its parent's dictionary through regular sound changes, so related
 * peoples end up with recognisably related words.
 */

interface Palette {
  onsets: string;
  vowels: string;
  codas: string;
  /** Vowel(s) used to ease two words together. */
  link: string;
  male: string;
  female: string;
  land: string;
  people: string;
}

// Repeats are weights.
const PALETTES: Palette[] = [
  { onsets: 'b br d dr f g gr h hr k l m n r s sk st sv t th tr v v h', vowels: 'a a e e i o o u ei au', codas: 'l n n r r nd ld rg rn st m lf k', link: 'e a', male: 'ar in ulf ir or', female: 'a a hild run is', land: 'mark land ria', people: 'ing ish er' },
  { onsets: 'b d f h j k k l m n q r r s s sh t t z z', vowels: 'a a a a i i u aa', codas: 'l m n r r d b sh h', link: 'a i', male: 'ir im an ad ur', female: 'a a ah ira ani', land: 'an istan at', people: 'i i ite' },
  { onsets: 'c c d f g l l m m n p r r s t t v v b', vowels: 'a a e e i i o o u ia', codas: 'n r l s', link: 'i o', male: 'o us io e ano', female: 'a a ia ina essa', land: 'ia ia ona', people: 'an ian ese' },
  { onsets: 'c cr d dr f g gl gw h l l ll m n p r rh t tr w', vowels: 'a a e e i o y aw ae', codas: 'n n r l th dd ch s', link: 'e y', male: 'an yn ec or wyn', female: 'wen a eth is an', land: 'ydd wy ia', people: 'ish ic' },
  { onsets: 'ch d g h j k k m m n n p r s sh sh t ts y y z', vowels: 'a a e i i o o u u ai', codas: 'n n n', link: 'a u', male: 'ro ki o shi to', female: 'ko mi e na ka', land: 'ara oma en', people: 'an ese' },
  { onsets: 'b b d g gr k kr l m n p r s sl st t v v z zh d', vowels: 'a a e e i o o u ya', codas: 'n r l k v st sk d m', link: 'o o', male: 'mir slav an ek or', female: 'a a ka ina ena', land: 'ovia inia ava', people: 'ian ic ov' },
  { onsets: 'th ph k kl d l l m m n n p r s t t x ', vowels: 'a a e e i i o o eo', codas: 's s n n r l', link: 'o o', male: 'os on es as eus', female: 'e a ia is ene', land: 'ia is eia', people: 'ian ene ite' },
  { onsets: 'b d g gh k kh kh m n n q s sh t t ts u y z r l', vowels: 'a a o o u u i e', codas: 'n n r g l kh sh t', link: 'a u', male: 'ai ur gan un tai', female: 'a ei una gul ma', land: 'gar stan ur', people: 'ar i id' },
  { onsets: 'h h k k l l m m n n p p t v w', vowels: 'a a a e i i o o u ua oa ai', codas: '', link: 'a i', male: 'o oa i ku anu', female: 'a ani ea lei ina', land: 'ea ua ani', people: 'an ani' },
  { onsets: 'c ch h m n p q t t tl tz x y y z c', vowels: 'a a e i i o o u', codas: 'c l n n tl x z', link: 'a i', male: 'tli ac oc an iz', female: 'atl xi il a itl', land: 'an tlan co', people: 'ec an' },
  { onsets: 'f l l m n r r s s th v v h n el', vowels: 'a a e e i i ae ie ui', codas: 'l l n n r s th', link: 'a e', male: 'ion or ael ir as', female: 'iel a eth wen ie', land: 'ion orë aen', people: 'in ar' },
  { onsets: 'b d f g gb k k l m m n n nd ng s t w y z mb', vowels: 'a a e i o o u u', codas: 'n m', link: 'a u', male: 'e u o ari i', female: 'a ia ede isa a', land: 'ola awe anda', people: 'an i' },
];

export const CONCEPTS = [
  'river', 'lake', 'sea', 'harbour', 'shore', 'mountain', 'hill', 'valley', 'forest', 'marsh', 'field', 'sand', 'snow', 'island',
  'rock', 'red', 'white', 'black', 'green', 'golden', 'old', 'new', 'high', 'deep', 'long', 'silver', 'iron', 'salt', 'horse', 'wolf',
  'eagle', 'stag', 'boar', 'serpent', 'sun', 'moon', 'star', 'fort', 'town', 'gate', 'bridge', 'ford', 'market', 'temple', 'king',
  'god', 'battle', 'grave', 'garden', 'wind', 'fire', 'winter', 'stone', 'oak', 'vine', 'honey', 'ship', 'spear', 'hearth', 'people', 'light', 'law',
] as const;
export type Concept = (typeof CONCEPTS)[number];

/** A name together with its literal meaning, when it has one. */
export interface Named {
  text: string;
  gloss?: string;
}

const SHIFTS: [RegExp, string][] = [
  [/p/g, 'f'],
  [/k(?!h)/g, 'g'],
  [/t(?![hlsz])/g, 'd'],
  [/b/g, 'v'],
  [/d(?!d)/g, 't'],
  [/s(?!h)/g, 'z'],
  [/a/g, 'e'],
  [/o/g, 'u'],
  [/e/g, 'i'],
  [/u/g, 'o'],
  [/v/g, 'w'],
  [/ei|ai/g, 'e'],
  [/au|aw/g, 'o'],
  [/([aeiou])n$/g, '$1'],
  [/([^aeiouy])$/g, '$1a'],
  [/g(?![hlrwb])/g, 'gh'],
  [/r$/g, 'l'],
  [/l$/g, 'r'],
  [/h(?=[aeiou])/g, ''],
  [/c(?!h)/g, 'k'],
];

const AWKWARD = /(fuck|shit|cunt|nig|fag|rape|dick|cum|tit|anal|sex|porn|slut|nazi|kike|coon|poo|pee|arse|^ass|penis|homo|spic|hitl|jew|islam|jesu|allah|zhop|(.)\2\2)/;
/** Coinages that would read as ordinary English in a sentence. */
const ORDINARY = new Set('the was has had his her him she they them then than this that not and are can did does for from get got how its let may men man new now off old one our out own put ran run say see set sit ten too two use war way who why win won yes you your with will wide were what when here sun son sea red bed dead land lord king over under into onto near far main mane none noon soon seen been began begin mine line fine rise arise lose nose home some come more less least most'.split(' '));

const VOWEL = /[aeiouyáéíóúâêîôûäëïöüø]/;

const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

export class Language {
  readonly key: number;
  readonly words = new Map<Concept, string>();
  readonly male: string[] = [];
  readonly female: string[] = [];
  readonly family: number;
  private readonly palette: Palette;
  private readonly used: Set<string>;

  /** `used` is shared between all of a world's languages so that no two places share a name. */
  constructor(key: number, family: number, used: Set<string>, parent?: Language) {
    this.key = key;
    this.used = used;
    this.family = family;
    this.palette = PALETTES[family];
    const rng = new Rng(key, 1);
    if (parent) {
      const shifts = rng.shuffle([...SHIFTS]).slice(0, 3);
      const shift = (s: string): string => {
        const out = shifts.reduce((w, [from, to]) => w.replace(from, to), s);
        return out.length < 2 || AWKWARD.test(out) || !VOWEL.test(out) ? s : out;
      };
      for (const [c, w] of parent.words) this.words.set(c, rng.chance(0.12) ? this.root(rng) : shift(w));
      this.male = parent.male.map((n) => (rng.chance(0.3) ? this.given(rng, true) : capital(shift(n.toLowerCase()))));
      this.female = parent.female.map((n) => (rng.chance(0.3) ? this.given(rng, false) : capital(shift(n.toLowerCase()))));
      return;
    }
    const taken = new Set<string>();
    for (const c of CONCEPTS) {
      let w = this.root(rng);
      for (let i = 0; i < 20 && taken.has(w); i++) w = this.root(rng);
      taken.add(w);
      this.words.set(c, w);
    }
    const names = new Set<string>();
    while (this.male.length < 26 || this.female.length < 26) {
      const man = this.male.length < 26;
      const n = this.given(rng, man);
      if (names.has(n)) continue;
      names.add(n);
      (man ? this.male : this.female).push(n);
    }
  }

  private from(list: string, rng: Rng): string {
    return rng.pick(list.trim().split(/\s+/));
  }

  private syllable(rng: Rng, closed: number): string {
    const { onsets, vowels, codas } = this.palette;
    const coda = codas && rng.chance(closed) ? this.from(codas, rng) : '';
    return this.from(onsets, rng) + this.from(vowels, rng) + coda;
  }

  private root(rng: Rng): string {
    for (;;) {
      const w = rng.chance(this.palette.codas ? 0.68 : 0.2) ? this.syllable(rng, 0.8) : this.syllable(rng, 0.12) + this.syllable(rng, 0.45);
      if (w.length >= 2 && w.length <= 7 && !AWKWARD.test(w)) return w;
    }
  }

  private given(rng: Rng, man: boolean): string {
    for (;;) {
      const stem = rng.chance(0.72) ? this.syllable(rng, 0.7) : this.syllable(rng, 0.1) + this.syllable(rng, 0.5);
      const w = this.join(stem, this.from(man ? this.palette.male : this.palette.female, rng));
      if (w.length >= 3 && w.length <= 9 && !AWKWARD.test(w) && !ORDINARY.has(w)) return capital(w);
    }
  }

  /** Put two pieces together, easing clusters that no one could say. */
  private join(a: string, b: string): string {
    if (/tl$/.test(a) && !VOWEL.test(b[0])) a = a.slice(0, -2);
    if (!a) return b;
    const endV = VOWEL.test(a[a.length - 1]);
    const startV = VOWEL.test(b[0]);
    if (endV && startV) return a.replace(/[aeiouy]+$/, '') + b;
    if (!endV && !startV) {
      if (a[a.length - 1] === b[0]) return a + b.slice(1);
      const tail = a.match(/[^aeiouy]+$/)?.[0].length ?? 0;
      const head = b.match(/^[^aeiouy]+/)?.[0].length ?? 0;
      if (tail + head > 2) return a + this.from(this.palette.link, new Rng(this.key, a.length, b.length)) + b;
    }
    return a + b;
  }

  private claim(make: (rng: Rng) => Named, ...key: number[]): Named {
    let n: Named = { text: '' };
    for (let i = 0; i < 40; i++) {
      n = make(new Rng(this.key, ...key, i));
      const flat = n.text.toLowerCase();
      if (n.text.length >= 3 && n.text.length <= 11 && !this.used.has(flat) && !AWKWARD.test(flat) && !ORDINARY.has(flat)) break;
    }
    this.used.add(n.text.toLowerCase());
    return n;
  }

  /** A place name from words that describe it. */
  place(key: number, traits: Concept[], kinds: Concept[]): Named {
    return this.claim((rng) => {
      const kind = rng.pick(kinds);
      if (rng.chance(0.2)) {
        const w = this.words.get(kind)!;
        const end = this.from(this.palette.land, rng);
        return { text: capital(this.join(w, end)), gloss: `${kind} country` };
      }
      const trait = rng.pick(traits.filter((t) => t !== kind));
      const text = capital(this.join(this.words.get(trait)!, this.words.get(kind)!));
      return { text, gloss: `${trait} ${kind}` };
    }, 11, key);
  }

  /**
   * A place name that is not reserved. Anything named while reading history rather than
   * making it must use this: reserving a name would change what the simulation picks next.
   */
  name(key: number, traits: Concept[], kinds: Concept[]): Named {
    let text = '';
    let gloss = '';
    for (let i = 0; i < 12; i++) {
      const rng = new Rng(this.key, 21, key, i);
      const kind = rng.pick(kinds);
      const trait = rng.pick(traits.filter((t) => t !== kind));
      text = capital(this.join(this.words.get(trait)!, this.words.get(kind)!));
      gloss = `${trait} ${kind}`;
      const flat = text.toLowerCase();
      if (text.length >= 3 && text.length <= 11 && !AWKWARD.test(flat) && !ORDINARY.has(flat)) break;
    }
    return { text, gloss };
  }

  /** Whether some town or feature already goes by a name. */
  taken(text: string): boolean {
    return this.used.has(text.toLowerCase());
  }

  /** A name for a natural feature: one evocative word. */
  nature(key: number, traits: Concept[]): Named {
    return this.claim((rng) => {
      const a = rng.pick(traits);
      const w = this.words.get(a)!;
      if (rng.chance(0.45)) {
        const b = rng.pick(traits.filter((t) => t !== a));
        return { text: capital(this.join(w, this.words.get(b)!)), gloss: `${a} ${b}` };
      }
      return { text: capital(this.join(w, this.from(`${this.palette.land} ${this.palette.female}`, rng))), gloss: a };
    }, 12, key);
  }

  /** The people's name for themselves, used for the language, the culture and its adjective. */
  people(key: number): { stem: string; adjective: string } {
    const { text: stem } = this.claim((rng) => ({ text: capital(rng.chance(0.5) ? this.syllable(rng, 0.9) + this.syllable(rng, 0.2) : this.root(rng) + this.syllable(rng, 0.3)) }), 13, key);
    return { stem, adjective: this.adjective(stem, key) };
  }

  adjective(stem: string, key: number): string {
    const end = this.from(this.palette.people, new Rng(key, 14));
    const base = stem.replace(/[aeiouy]+$/, '');
    return (base.length < 2 ? stem : base) + end;
  }

  land(stem: string, key: number): string {
    const base = stem.replace(/[aeiouy]+$/, '');
    const end = this.from(this.palette.land, new Rng(key, 15));
    if (stem.toLowerCase().endsWith(end)) return stem;
    return capital(this.join(base.length < 3 ? stem : base, end));
  }

  house(key: number): string {
    return this.claim((rng) => ({ text: capital(rng.chance(0.6) ? this.root(rng) : this.join(this.root(rng), this.from(this.palette.male, rng))) }), 16, key).text;
  }

  god(key: number): string {
    return this.claim((rng) => ({ text: capital(this.join(this.root(rng), this.from(rng.chance(0.5) ? this.palette.male : this.palette.female, rng))) }), 17, key).text;
  }

  person(key: number, female: boolean): string {
    return new Rng(this.key, 18, key).pick(female ? this.female : this.male);
  }

  /** Any coined word, for works and treasures. */
  coin(key: number): string {
    return this.claim((rng) => ({ text: capital(this.join(this.root(rng), this.syllable(rng, 0.5))) }), 19, key).text;
  }
}

/** Families for a world, without repeats until they run out. */
export function pickFamilies(key: number, n: number): number[] {
  const order = new Rng(key, 41).shuffle(PALETTES.map((_, i) => i));
  return Array.from({ length: n }, (_, i) => order[i % order.length]);
}

export const languageKey = (world: number, culture: number): number => mix(world, 42, culture);
