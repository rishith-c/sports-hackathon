import { z } from 'zod';

/** Everything a player can change on their athlete. The names are what the player reads. */
export const BODIES = { machine: { name: 'Machine' }, human: { name: 'Human' } } as const;
export const SHELLS = {
  titanium: { name: 'Titanium', color: '#cebfad' }, graphite: { name: 'Graphite', color: '#4b4e55' }, pearl: { name: 'Pearl', color: '#efece6' },
  cobalt: { name: 'Cobalt', color: '#2f5fd0' }, copper: { name: 'Copper', color: '#c9744a' }, moss: { name: 'Moss', color: '#6f8a62' },
} as const;
export const BASES = { black: { name: 'Black', color: '#16171a' }, slate: { name: 'Slate', color: '#4a505a' }, bone: { name: 'Bone', color: '#d9d4ca' }, navy: { name: 'Navy', color: '#1b2547' } } as const;
/** The line of light on the visor. Orange is not here: it means a mistake. */
export const LIGHTS = { white: { name: 'White', color: '#ffffff' }, ice: { name: 'Ice', color: '#8fdcff' }, mint: { name: 'Mint', color: '#8dffc4' }, rose: { name: 'Rose', color: '#ff9fc0' } } as const;
export const ACCENTS = { orange: { name: 'Orange', color: '#ff7a1f' }, volt: { name: 'Volt', color: '#d6ff3d' }, sky: { name: 'Sky', color: '#3db4ff' }, red: { name: 'Red', color: '#ff3b41' }, white: { name: 'White', color: '#f4f4f2' } } as const;
export const BUILDS = { lean: { name: 'Lean' }, even: { name: 'Even' }, strong: { name: 'Strong' } } as const;
export const VISORS = { oval: { name: 'Oval' }, wide: { name: 'Wide' }, full: { name: 'Full' } } as const;
export const HEADS = { none: { name: 'Nothing' }, band: { name: 'Headband' }, phones: { name: 'Headphones' }, cap: { name: 'Cap' } } as const;
export const SHOES = { slip: { name: 'Slim' }, runner: { name: 'Runner' }, high: { name: 'High-top' } } as const;
/** Only for the human. The accent is the trim of the jersey, the base the shoes. No colours of a real team. */
export const JERSEYS = {
  graphite: { name: 'Graphite', color: '#4b4e55' }, sand: { name: 'Sand', color: '#b8a488' }, pearl: { name: 'Pearl', color: '#efece6' },
  rust: { name: 'Rust', color: '#9c5438' }, moss: { name: 'Moss', color: '#6f8a62' }, dusk: { name: 'Dusk', color: '#5f5b78' },
} as const;
export const SKINS = {
  light: { name: 'Light', color: '#efc9ae' }, fair: { name: 'Fair', color: '#dfae87' }, medium: { name: 'Medium', color: '#c9925f' },
  tan: { name: 'Tan', color: '#a66f45' }, brown: { name: 'Brown', color: '#82522f' }, deep: { name: 'Deep', color: '#553321' },
} as const;
export const HAIRS = { short: { name: 'Short' }, shaved: { name: 'Shaved' } } as const;
export const HAIR_COLORS = { black: { name: 'Black', color: '#14110f' }, brown: { name: 'Brown', color: '#38241a' }, chestnut: { name: 'Chestnut', color: '#64391f' }, copper: { name: 'Copper', color: '#8f4320' }, blond: { name: 'Blond', color: '#b38f5c' }, silver: { name: 'Silver', color: '#8f8d8a' } } as const;

const one = <T extends object>(o: T, d: keyof T & string) => z.enum(Object.keys(o) as [keyof T & string, ...(keyof T & string)[]]).catch(d as never);
const Shape = z.object({
  body: one(BODIES, 'machine'), jersey: one(JERSEYS, 'graphite'), skin: one(SKINS, 'medium'), hair: one(HAIRS, 'short'), hairColor: one(HAIR_COLORS, 'black'),
  shell: one(SHELLS, 'titanium'), base: one(BASES, 'black'), light: one(LIGHTS, 'white'), accent: one(ACCENTS, 'orange'),
  build: one(BUILDS, 'even'), visor: one(VISORS, 'oval'), head: one(HEADS, 'none'), shoes: one(SHOES, 'slip'),
  /** On the chest and the back. Null is no number. */
  number: z.number().int().min(0).max(99).nullable().catch(null),
});
export type Avatar = z.infer<typeof Shape>;

const KEY = 'somatic.avatar';
/** What was saved, with anything missing or unknown put back to the first choice. */
export const readAvatar = (raw: unknown): Avatar => Shape.parse(raw && typeof raw === 'object' ? raw : {});
export function loadAvatar(): Avatar { try { return readAvatar(JSON.parse(localStorage.getItem(KEY) ?? '{}')); } catch { return readAvatar({}); } }
export function saveAvatar(a: Avatar): boolean { try { localStorage.setItem(KEY, JSON.stringify(a)); return true; } catch { return false; } }

const pick = (o: object) => { const k = Object.keys(o); return k[Math.floor(Math.random() * k.length)]; };
/** A whole new look at once, on the same body. */
export const surprise = (body: Avatar['body'] = 'machine'): Avatar => readAvatar({ body, jersey: pick(JERSEYS), skin: pick(SKINS), hair: pick(HAIRS), hairColor: pick(HAIR_COLORS), shell: pick(SHELLS), base: pick(BASES), light: pick(LIGHTS), accent: pick(ACCENTS), build: pick(BUILDS), visor: pick(VISORS), head: pick(HEADS), shoes: pick(SHOES), number: Math.floor(Math.random() * 100) });
