import { describe, expect, it } from 'vitest';
import {
  ACCENTS, BASES, HAIR_COLORS, JERSEYS, LIGHTS, OUTFITS, SHELLS, SKINS,
  applyOutfit, readAvatar, wearingOutfit,
} from '../src/cloud/avatar';
import { dress } from '../src/cloud/finish';

describe('athlete wardrobe', () => {
  it('keeps the original default and reads previous saves', () => {
    expect(readAvatar(null)).toEqual({
      body: 'machine', jersey: 'graphite', skin: 'medium', hair: 'short', hairColor: 'black',
      shell: 'titanium', base: 'black', light: 'white', accent: 'orange', build: 'even',
      visor: 'oval', head: 'none', shoes: 'slip', number: null,
    });
    expect(readAvatar({ jersey: 'moss', shell: 'copper', light: 'orange', number: 0 }))
      .toMatchObject({ jersey: 'moss', shell: 'copper', light: 'white', number: 0 });
  });

  it('accepts every swatch in a saved avatar and reserves the orange visor for feedback', () => {
    const palettes = { shell: SHELLS, base: BASES, accent: ACCENTS, light: LIGHTS, jersey: JERSEYS, skin: SKINS, hairColor: HAIR_COLORS };
    for (const [key, palette] of Object.entries(palettes)) {
      for (const [id, option] of Object.entries(palette)) {
        expect(option.color).toMatch(/^#[a-f0-9]{6}$/i);
        expect(readAvatar({ [key]: id })).toHaveProperty(key, id);
      }
    }
    expect(Object.values(LIGHTS).map(x => x.color)).not.toContain(ACCENTS.orange.color);
  });

  it('renders every machine material and base with the existing shader', () => {
    // No number keeps this test free of the browser canvas used to draw digits.
    for (const shell of Object.keys(SHELLS)) for (const base of Object.keys(BASES)) {
      dress(readAvatar({ shell, base }));
    }
    dress(readAvatar({}));
  });

  it.each(['machine', 'human'] as const)('applies %s outfits without changing identity or the other body’s equipment', body => {
    const original = Object.freeze(readAvatar({
      body, build: 'strong', number: 23, hair: 'shaved', hairColor: 'auburn', skin: 'umber',
      jersey: 'rust', shell: 'copper', visor: 'wide', head: 'cap', shoes: 'high', light: 'mint',
    }));
    let avatar = original;
    const outfits = OUTFITS[body];
    expect(new Set(outfits.map(o => o.id)).size).toBe(outfits.length);
    for (const outfit of outfits) {
      avatar = applyOutfit(avatar, outfit);
      expect(avatar).toEqual({ ...original, ...outfit.parts });
      expect(avatar).toMatchObject({ body, build: 'strong', number: 23, hair: 'shaved', hairColor: 'auburn', skin: 'umber' });
      expect(readAvatar(avatar)).toEqual(avatar);
      expect(outfits.filter(o => wearingOutfit(avatar, o))).toEqual([outfit]);
      expect(outfit.colors).toEqual([
        body === 'machine' ? SHELLS[avatar.shell].color : JERSEYS[avatar.jersey].color,
        BASES[avatar.base].color, ACCENTS[avatar.accent].color,
      ]);
      expect(wearingOutfit({ ...avatar, number: null }, outfit)).toBe(true);
      expect(wearingOutfit({ ...avatar, accent: 'volt' }, outfit)).toBe(false);
    }
    const wrong = OUTFITS[body === 'machine' ? 'human' : 'machine'][0];
    expect(applyOutfit(avatar, wrong)).toEqual(avatar);
    expect(wearingOutfit(avatar, wrong)).toBe(false);
  });
});
