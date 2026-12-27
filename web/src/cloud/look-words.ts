import { type Avatar, readAvatar, surprise } from './avatar';

/** A look in the player's own words: "copper with a wide visor, blue light and number 23". No AI and no wait. */
type Part = keyof Avatar;
/** Which part a word is about. */
const PARTS: Record<string, Part> = {
  shell: 'shell', armor: 'shell', armour: 'shell', metal: 'shell', suit: 'shell', robot: 'shell',
  base: 'base', joints: 'base', joint: 'base', neck: 'base', gloves: 'base',
  light: 'light', lights: 'light', glow: 'light', line: 'light', eyes: 'light', visor: 'light',
  accent: 'accent', accents: 'accent', trim: 'accent', stripe: 'accent', stripes: 'accent', laces: 'accent', details: 'accent',
  jersey: 'jersey', shirt: 'jersey', top: 'jersey', kit: 'jersey', skin: 'skin', hair: 'hairColor',
};
/** What a colour is called on each part. The first part that fits the body is meant when no part is named. */
const COLORS: Record<string, Partial<Avatar>> = {
  titanium: { shell: 'titanium' }, silver: { shell: 'titanium' }, gold: { shell: 'titanium', jersey: 'sand', hairColor: 'blond' }, golden: { shell: 'titanium', jersey: 'sand', hairColor: 'blond' }, champagne: { shell: 'titanium' },
  graphite: { shell: 'graphite', jersey: 'graphite', base: 'slate' }, grey: { shell: 'graphite', jersey: 'graphite', base: 'slate' }, gray: { shell: 'graphite', jersey: 'graphite', base: 'slate' }, slate: { base: 'slate', shell: 'graphite' },
  black: { shell: 'graphite', jersey: 'graphite', base: 'black', hairColor: 'black' }, dark: { shell: 'graphite', jersey: 'graphite', base: 'black', skin: 'deep', hairColor: 'black' },
  white: { shell: 'pearl', jersey: 'pearl', base: 'bone', light: 'white', accent: 'white' }, pearl: { shell: 'pearl', jersey: 'pearl', base: 'bone' }, bone: { base: 'bone', shell: 'pearl' },
  blue: { shell: 'cobalt', jersey: 'dusk', base: 'navy', light: 'ice', accent: 'sky' }, cobalt: { shell: 'cobalt' }, navy: { base: 'navy', shell: 'cobalt' }, sky: { accent: 'sky', light: 'ice' }, ice: { light: 'ice', accent: 'sky' },
  copper: { shell: 'copper', jersey: 'rust', hairColor: 'copper' }, bronze: { shell: 'copper', jersey: 'rust' }, rust: { jersey: 'rust', shell: 'copper' }, red: { accent: 'red', jersey: 'rust', shell: 'copper', light: 'rose', hairColor: 'copper' },
  green: { shell: 'moss', jersey: 'moss', light: 'mint', accent: 'volt' }, moss: { shell: 'moss', jersey: 'moss' }, mint: { light: 'mint' }, volt: { accent: 'volt' }, yellow: { accent: 'volt', hairColor: 'blond' },
  pink: { light: 'rose' }, rose: { light: 'rose' }, orange: { accent: 'orange', shell: 'copper', jersey: 'rust' }, sand: { jersey: 'sand', shell: 'titanium' }, dusk: { jersey: 'dusk' },
  fair: { skin: 'fair' }, tan: { skin: 'tan' }, brown: { hairColor: 'brown', skin: 'brown', shell: 'copper', jersey: 'rust' }, deep: { skin: 'deep' }, medium: { skin: 'medium' },
  blond: { hairColor: 'blond' }, blonde: { hairColor: 'blond' }, chestnut: { hairColor: 'chestnut' },
};
const FIRST: Record<Avatar['body'], Part[]> = { machine: ['shell', 'accent', 'light', 'base'], human: ['jersey', 'accent', 'hairColor', 'skin'] };
/** Words that mean one thing wherever they stand. */
const THINGS: [RegExp, Partial<Avatar>][] = [
  [/\b(human|person|real (?:man|woman|body))\b/, { body: 'human' }], [/\b(machine|robot|android)\b/, { body: 'machine' }],
  [/\bwide\b/, { visor: 'wide' }], [/\b(full visor|full face|full[- ]face visor)\b/, { visor: 'full' }], [/\boval\b/, { visor: 'oval' }],
  [/\b(headphones?|earphones?)\b/, { head: 'phones' }], [/\b(headband|sweatband)\b/, { head: 'band' }], [/\b(cap|hat)\b/, { head: 'cap' }], [/\b(bare head|nothing on (?:my|the|his|her|their) head|no (?:cap|hat|headband|headphones))\b/, { head: 'none' }],
  [/\bhigh[- ]?tops?\b/, { shoes: 'high' }], [/\b(runners?|running shoes)\b/, { shoes: 'runner' }], [/\bslim shoes\b/, { shoes: 'slip' }],
  [/\b(strong|stronger|muscular|buff|big|bigger)\b/, { build: 'strong' }], [/\b(lean|leaner|thin|thinner|slimmer|skinny)\b/, { build: 'lean' }], [/\b(even|normal|average) (?:build|body)\b/, { build: 'even' }],
  [/\b(shaved|bald|buzz ?cut)\b/, { hair: 'shaved' }], [/\bshort hair\b/, { hair: 'short' }],
];
const TENS = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const SMALL = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
function count(words: string): number | null {
  if (/^\d{1,2}\b/.test(words)) return Number(words.match(/^\d{1,2}/)![0]);
  const [a, b] = words.split(/[\s-]+/), ten = TENS.indexOf(a);
  if (ten >= 0) { const one = SMALL.indexOf(b ?? ''); return (ten + 2) * 10 + (one > 0 && one < 10 ? one : 0); }
  return SMALL.includes(a) ? SMALL.indexOf(a) : null;
}

/** The new look, or null when nothing in the words is about it. */
export function wear(text: string, now: Avatar): Avatar | null {
  const said = text.toLowerCase().slice(0, 300).replace(/[^a-z0-9\s-]/g, ' , ').replace(/\s+/g, ' ').trim();
  if (/\b(surprise|random|anything)\b/.test(said)) return surprise(now.body);
  const next: Record<string, unknown> = { ...now };
  let heard = false;
  const set = (o: Partial<Avatar>) => { Object.assign(next, o); heard = true; };
  for (const [words, o] of THINGS) if (words.test(said)) set(o);

  const number = /\b(?:number|no|jersey number)\s+(\S+(?:[\s-]\S+)?)/.exec(said);
  if (/\b(?:no|without a|remove the) number\b/.test(said)) set({ number: null });
  else if (number) { const n = count(number[1]); if (n !== null) set({ number: n }); }

  const words = said.split(' '), body = next.body as Avatar['body'], taken = new Set<Part>();
  words.forEach((w, i) => {
    const color = Object.hasOwn(COLORS, w) ? COLORS[w] : null;
    if (!color) return;
    // "a copper shell" before "the shell in copper", and never past a comma, an "and" or another colour.
    const near = (step: number, far: number) => {
      for (let j = i + step, n = 0; n < far && words[j] && words[j] !== ',' && !Object.hasOwn(COLORS, words[j]) && !(words[j] === 'and'); j += step, n++) {
        const p = Object.hasOwn(PARTS, words[j]) ? PARTS[words[j]] : undefined;
        if (p && color[p] && !taken.has(p)) return p;
      }
      return undefined;
    };
    const part = near(1, 3) ?? near(-1, 4) ?? FIRST[body].find((p) => color[p] && !taken.has(p)) ?? (Object.keys(color) as Part[]).find((p) => !taken.has(p));
    if (part) { taken.add(part); set({ [part]: color[part] }); }
  });
  return heard ? readAvatar(next) : null;
}
