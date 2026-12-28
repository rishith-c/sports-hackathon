import { describe, expect, it } from 'vitest';
import { standing } from '../src/cloud/trail-body';
import { Hitter } from '../src/madeup-hits';
import { J, sideJoints } from '../src/types';

const length = (j: number[], a: number, b: number) => Math.hypot(...[0, 1, 2].map(k => j[3 * a + k] - j[3 * b + k]));
const base = standing();

describe('boxing lesson movement', () => {
  it.each(['jab', 'cross', 'hook'] as const)('%s drives out of guard, turns the shoulder and returns without sliding', punch => {
    const arm = new Hitter('punch').hit(500, { punch });
    const body = (t: number) => arm.on({ t, joints: base, footHeight: 0 }).joints;
    const before = body(0), at = body(700), after = body(1200);
    const hand = sideJoints(punch === 'cross' ? 'right' : 'left');
    expect(at[hand.shoulder * 3] - before[hand.shoulder * 3]).toBeGreaterThan(0.07);
    expect(length(after, hand.wrist, J.nose)).toBeLessThan(0.31);
    expect(length(at, hand.wrist, J.nose)).toBeGreaterThan(length(before, hand.wrist, J.nose) + 0.1);
    for (let t = 350; t <= 1150; t += 25) {
      const j = body(t);
      for (const side of ['left', 'right'] as const) {
        const s = sideJoints(side);
        expect(j.slice(s.ankle * 3, s.ankle * 3 + 3)).toEqual(before.slice(s.ankle * 3, s.ankle * 3 + 3));
        for (const [a, b] of [[s.knee, s.ankle], [s.hip, s.knee]]) expect(length(j, a, b)).toBeCloseTo(length(base, a, b), 4);
        expect(length(j, s.wrist, s.elbow)).toBeCloseTo(0.26, 4);
      }
    }
    expect(base).toEqual(standing());
  });
});
