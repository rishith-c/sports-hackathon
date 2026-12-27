import { describe, expect, it } from 'vitest';
import type { Rep, Rule } from '../src/contract';
import { FrontPushup } from '../src/moves/front-pushup';
import { frontUnseen, frontWords } from '../src/moves/front-words';
import { filmed, type One, type Scene, set } from './front-body';

/** From made-up pictures through the real counter to the words, at three places, the second one with a calm picture. */
const words = (reps: One[], scene: Scene = {}) => ([[0.6, 24, 1, 1], [0.8, 14, 2, 0.05], [1.2, 12, 3, 1]] as const).map(([far, tilt, seed, noise]) => {
  const { at, ms } = set(reps), c = new FrontPushup(), got: Rep[] = [];
  for (const { f } of filmed(at, ms, { far, tilt, seed, noise, ...scene })) { const r = f && c.push(f); if (r) got.push(r); }
  expect(got).toHaveLength(reps.length);
  return frontWords(got);
});
const five = (one: One = {}) => Array.from({ length: 5 }, () => one);
const same = (line: string | null) => Array.from({ length: 3 }, () => line);

describe('one line about a set from the front', { timeout: 30000 }, () => {
  it('says that they stayed the same', () => expect(words(five())).toEqual(same('All 5 went equally deep.')));
  it('says how much shallower the last ones were', () => {
    expect(words([{}, {}, { depth: 0.8 }, { depth: 0.55 }, { depth: 0.5 }])).toEqual(same('Your last two went only half as deep as your first two.'));
  });
  it('says to which side somebody leaned, from their own view', () => {
    expect(words(five({ left: 1, right: 0.65 }))).toEqual(same('You leaned to your left in 5 of 5.'));
    expect(words(five({ left: 0.65, right: 1 }))).toEqual(same('You leaned to your right in 5 of 5.'));
  });
  it('names elbows that point straight out, and not good ones', () => {
    // From 0.6 m the elbows are under the picture at the bottom, so nothing is said about them.
    const [near, ...far] = words(five(), { flare: 88 });
    expect(near).toBe('All 5 went equally deep.');
    expect(far).toEqual(same('Your elbows point almost straight out to the side. Bring them in a little.').slice(1));
    for (const flare of [30, 45]) expect(words(five(), { flare }).filter((w) => /elbow/.test(w ?? ''))).toEqual([]);
  });
  it('says that somebody got faster', () => {
    for (const w of words([{ down: 1800 }, { down: 1700 }, { down: 1200 }, { down: 700 }, { down: 650 }])) expect(w).toMatch(/^You took 1\.[5-9] s to go down at first and 0\.[5-8] s at the end\.$/);
  });
  it('says nothing after two, or about a set from the side', () => {
    expect(words([{}, {}])).toEqual(same(null));
    expect(frontWords(five().map((_, n) => ({ n, start: n, bottom: n, end: n, seenBy: 'camera', lowAngle: 80, lineOff: 5, downMs: 1000, upMs: 900, shake: null, headTilt: null }) as Rep))).toBeNull();
  });
  it('admits what it cannot see, only where the lesson asks for it', () => {
    const line: Rule = { metric: 'lineOff', is: 'atMost', value: 15, points: 100, cue: 'Hips in line' }, rep = { front: { depth: 1 } } as unknown as Rep;
    expect(frontUnseen([rep], [line])).toBe("From the front I can't see if your body is straight.");
    expect(frontUnseen([rep], [])).toBeNull();
    expect(frontUnseen([{ lineOff: 4 } as Rep], [line])).toBeNull();
    expect(frontUnseen([], [line])).toBeNull();
  });
});
