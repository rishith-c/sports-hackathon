import { describe, expect, it } from 'vitest';
import { readAvatar } from '../src/cloud/avatar';
import { wear } from '../src/cloud/look-words';

const plain = readAvatar({}), human = readAvatar({ body: 'human' });
describe('a look in words', () => {
  it('changes what was said and nothing else', () => {
    expect(wear('Make me copper with the wide visor and number 23', plain)).toEqual({ ...plain, shell: 'copper', visor: 'wide', number: 23 });
    expect(wear('blue light, please', plain)).toEqual({ ...plain, light: 'ice' });
    expect(wear('the joints in white and a green shell', plain)).toEqual({ ...plain, base: 'bone', shell: 'moss' });
  });
  it('gives each colour its own part', () => {
    expect(wear('black shell, red accents, pink glow', plain)).toEqual({ ...plain, shell: 'graphite', accent: 'red', light: 'rose' });
    expect(wear('white and orange', { ...plain, accent: 'sky' })).toEqual({ ...plain, shell: 'pearl', accent: 'orange' });
  });
  it('knows the human', () => {
    expect(wear('a human in a white shirt with brown hair and high tops', plain)).toMatchObject({ body: 'human', jersey: 'pearl', hairColor: 'brown', shoes: 'high' });
    expect(wear('blue', human)).toMatchObject({ jersey: 'dusk' });
  });
  it('reads numbers as they are spoken', () => {
    expect(wear('number twenty-three', plain)?.number).toBe(23);
    expect(wear('number seven', plain)?.number).toBe(7);
    expect(wear('number 0', plain)?.number).toBe(0);
    expect(wear('no number', { ...plain, number: 9 })?.number).toBeNull();
  });
  it('says so when it understood nothing', () => {
    for (const t of ['', 'how far did I jump?', 'constructor __proto__ toString', '🙂🙂']) expect(wear(t, plain)).toBeNull();
  });
  it('always gives a look the athlete can wear', () => {
    for (const t of ['x'.repeat(5000), 'number 123456', 'surprise me', 'red red red red', 'visor visor']) { const a = wear(t, plain); if (a) expect(readAvatar(a)).toEqual(a); }
  });
});
