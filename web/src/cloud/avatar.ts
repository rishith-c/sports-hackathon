import { z } from 'zod';

/** Everything a player can change on their athlete. The names are what the player reads. */
export const BODIES = { machine: { name: 'Machine' }, human: { name: 'Human' } } as const;
export const SHELLS = {
  titanium: { name: 'Titanium', color: '#cebfad' }, graphite: { name: 'Graphite', color: '#4b4e55' }, pearl: { name: 'Pearl', color: '#efece6' },
  cobalt: { name: 'Cobalt', color: '#2f5fd0' }, copper: { name: 'Copper', color: '#c9744a' }, moss: { name: 'Moss', color: '#747d63' },
  onyx: { name: 'Onyx', color: '#272c32' }, glacier: { name: 'Glacier', color: '#a6c5d2' },
  garnet: { name: 'Garnet', color: '#993f51' }, jade: { name: 'Jade', color: '#247f77' },
} as const;
export const BASES = {
  black: { name: 'Black', color: '#16171a' }, slate: { name: 'Slate', color: '#4a505a' }, bone: { name: 'Bone', color: '#d9d4ca' }, navy: { name: 'Navy', color: '#1b2547' },
  forest: { name: 'Forest', color: '#203e35' }, wine: { name: 'Wine', color: '#532c3a' }, sand: { name: 'Sand', color: '#a89278' }, steel: { name: 'Steel', color: '#536b81' },
} as const;
/** The line of light on the visor. Orange is not here: it means a mistake. */
export const LIGHTS = {
  white: { name: 'White', color: '#ffffff' }, ice: { name: 'Ice', color: '#8fdcff' }, mint: { name: 'Mint', color: '#8dffc4' }, rose: { name: 'Rose', color: '#ff9fc0' },
  blue: { name: 'Blue', color: '#729fff' }, aqua: { name: 'Aqua', color: '#65e2df' },
} as const;
export const ACCENTS = {
  orange: { name: 'Orange', color: '#ff7a1f' }, volt: { name: 'Volt', color: '#d6ff3d' }, sky: { name: 'Sky', color: '#3db4ff' },
  red: { name: 'Red', color: '#ff3b41' }, white: { name: 'White', color: '#f4f4f2' }, gold: { name: 'Gold', color: '#e7bd65' },
  seafoam: { name: 'Seafoam', color: '#75d4bd' }, blush: { name: 'Blush', color: '#efa4a1' }, ink: { name: 'Ink', color: '#202a35' },
} as const;
export const BUILDS = { lean: { name: 'Lean' }, even: { name: 'Even' }, strong: { name: 'Strong' } } as const;
export const VISORS = { oval: { name: 'Oval' }, wide: { name: 'Wide' }, full: { name: 'Full' } } as const;
export const HEADS = { none: { name: 'Nothing' }, band: { name: 'Headband' }, phones: { name: 'Headphones' }, cap: { name: 'Cap' } } as const;
export const SHOES = { slip: { name: 'Slim' }, runner: { name: 'Runner' }, high: { name: 'High-top' } } as const;
/** Only for the human. The accent is the trim of the jersey, the base the shoes. No colours of a real team. */
export const JERSEYS = {
  graphite: { name: 'Graphite', color: '#4b4e55' }, sand: { name: 'Sand', color: '#b8a488' }, pearl: { name: 'Pearl', color: '#efece6' },
  rust: { name: 'Rust', color: '#9c5438' }, moss: { name: 'Moss', color: '#747d63' }, dusk: { name: 'Dusk', color: '#5f5b78' },
  tide: { name: 'Tide', color: '#24635f' }, clay: { name: 'Clay', color: '#ca7c61' },
  midnight: { name: 'Midnight', color: '#202f45' }, mist: { name: 'Mist', color: '#9bbacc' },
} as const;
export const SKINS = {
  light: { name: 'Light', color: '#efb692' }, fair: { name: 'Fair', color: '#dca378' }, medium: { name: 'Medium', color: '#c9925f' },
  tan: { name: 'Tan', color: '#a66f45' }, brown: { name: 'Brown', color: '#82522f' }, deep: { name: 'Deep', color: '#553321' },
  porcelain: { name: 'Porcelain', color: '#f5d7c6' }, olive: { name: 'Olive', color: '#b98e63' },
  umber: { name: 'Umber', color: '#704234' }, espresso: { name: 'Espresso', color: '#3e2620' },
} as const;
export const HAIRS = { short: { name: 'Short' }, shaved: { name: 'Shaved' } } as const;
export const HAIR_COLORS = {
  black: { name: 'Black', color: '#14110f' }, brown: { name: 'Brown', color: '#38241a' }, chestnut: { name: 'Chestnut', color: '#64391f' },
  copper: { name: 'Copper', color: '#8f4320' }, blond: { name: 'Blond', color: '#b38f5c' }, silver: { name: 'Silver', color: '#8f8d8a' },
  auburn: { name: 'Auburn', color: '#642d26' }, ash: { name: 'Ash brown', color: '#66564c' },
  honey: { name: 'Honey', color: '#d4a66b' }, platinum: { name: 'Platinum', color: '#ddd1bd' },
} as const;

const one = <T extends object>(o: T, d: keyof T & string) => z.enum(Object.keys(o) as [keyof T & string, ...(keyof T & string)[]]).catch(d as never);
const Shape = z.object({
  body: one(BODIES, 'machine'), jersey: one(JERSEYS, 'graphite'), skin: one(SKINS, 'medium'), hair: one(HAIRS, 'short'), hairColor: one(HAIR_COLORS, 'black'),
  shell: one(SHELLS, 'titanium'), base: one(BASES, 'black'), light: one(LIGHTS, 'white'), accent: one(ACCENTS, 'orange'),
  build: one(BUILDS, 'even'), visor: one(VISORS, 'oval'), head: one(HEADS, 'none'), shoes: one(SHOES, 'slip'),
  /** On the chest and the back. Null is no number. */
  number: z.number().int().min(0).max(99).nullable().catch(null),
});
export type Avatar = z.infer<typeof Shape>;

type MachineKit = Pick<Avatar, 'shell' | 'base' | 'accent' | 'visor' | 'light' | 'head' | 'shoes'>;
type HumanKit = Pick<Avatar, 'jersey' | 'base' | 'accent'>;
export type Outfit = {
  readonly id: string;
  readonly name: string;
  /** Shell or jersey, base, then accent. */
  readonly colors: readonly [string, string, string];
} & (
  | { readonly body: 'machine'; readonly parts: Readonly<MachineKit> }
  | { readonly body: 'human'; readonly parts: Readonly<HumanKit> }
);

function machine(id: string, name: string, parts: MachineKit): Outfit {
  return { id, name, body: 'machine', parts, colors: [SHELLS[parts.shell].color, BASES[parts.base].color, ACCENTS[parts.accent].color] };
}
function human(id: string, name: string, parts: HumanKit): Outfit {
  return { id, name, body: 'human', parts, colors: [JERSEYS[parts.jersey].color, BASES[parts.base].color, ACCENTS[parts.accent].color] };
}

export const OUTFITS: Record<Avatar['body'], readonly Outfit[]> = {
  machine: [
    machine('night', 'Night shift', { shell: 'onyx', base: 'black', accent: 'orange', visor: 'wide', light: 'white', head: 'phones', shoes: 'high' }),
    machine('alpine', 'Alpine', { shell: 'glacier', base: 'navy', accent: 'white', visor: 'full', light: 'blue', head: 'none', shoes: 'slip' }),
    machine('lagoon', 'Lagoon', { shell: 'jade', base: 'forest', accent: 'seafoam', visor: 'oval', light: 'aqua', head: 'band', shoes: 'runner' }),
    machine('velvet', 'Red velvet', { shell: 'garnet', base: 'wine', accent: 'gold', visor: 'wide', light: 'rose', head: 'none', shoes: 'high' }),
    machine('dune', 'Dune', { shell: 'titanium', base: 'sand', accent: 'ink', visor: 'full', light: 'ice', head: 'cap', shoes: 'runner' }),
  ],
  human: [
    human('harbor', 'Harbor', { jersey: 'midnight', base: 'steel', accent: 'seafoam' }),
    human('terrace', 'Terrace', { jersey: 'clay', base: 'bone', accent: 'ink' }),
    human('grove', 'Grove', { jersey: 'tide', base: 'forest', accent: 'gold' }),
    human('cloud', 'Cloud cover', { jersey: 'mist', base: 'navy', accent: 'ink' }),
    human('afterhours', 'After hours', { jersey: 'graphite', base: 'wine', accent: 'blush' }),
  ],
};

/** Clothing changes leave the number, build and appearance of the person alone. */
export function applyOutfit(avatar: Avatar, outfit: Outfit): Avatar {
  return avatar.body === outfit.body ? { ...avatar, ...outfit.parts } : avatar;
}

export function wearingOutfit(avatar: Avatar, outfit: Outfit): boolean {
  return avatar.body === outfit.body && Object.entries(outfit.parts).every(([key, value]) => avatar[key as keyof Avatar] === value);
}

const KEY = 'somatic.avatar';
/** What was saved, with anything missing or unknown put back to the first choice. */
export const readAvatar = (raw: unknown): Avatar => Shape.parse(raw && typeof raw === 'object' ? raw : {});
export function loadAvatar(): Avatar { try { return readAvatar(JSON.parse(localStorage.getItem(KEY) ?? '{}')); } catch { return readAvatar({}); } }
export function saveAvatar(a: Avatar): boolean { try { localStorage.setItem(KEY, JSON.stringify(a)); return true; } catch { return false; } }

const pick = (o: object) => { const k = Object.keys(o); return k[Math.floor(Math.random() * k.length)]; };
/** A whole new look at once, on the same body. */
export const surprise = (body: Avatar['body'] = 'machine'): Avatar => readAvatar({ body, jersey: pick(JERSEYS), skin: pick(SKINS), hair: pick(HAIRS), hairColor: pick(HAIR_COLORS), shell: pick(SHELLS), base: pick(BASES), light: pick(LIGHTS), accent: pick(ACCENTS), build: pick(BUILDS), visor: pick(VISORS), head: pick(HEADS), shoes: pick(SHOES), number: Math.floor(Math.random() * 100) });
