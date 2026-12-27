import { describe, expect, it } from 'vitest';
import { standing } from '../src/cloud/trail-body';
import { J, type PoseFrame } from '../src/types';
import { Upright } from '../src/upright';

const body = (lean: number, t = 0): PoseFrame => {
  const joints = standing().slice();
  for (let i = 2; i < joints.length; i += 3) { joints[i - 2] = 0; joints[i] += joints[i - 1] * lean; }
  return { t, joints, footHeight: 0 };
};
const leanOf = (f: PoseFrame) => { const at = (i: number, k: number) => f.joints[i * 3 + k]; return (at(J.leftShoulder, 2) + at(J.rightShoulder, 2) - at(J.leftAnkle, 2) - at(J.rightAnkle, 2)) / (at(J.leftShoulder, 1) + at(J.rightShoulder, 1) - at(J.leftAnkle, 1) - at(J.rightAnkle, 1)); };

describe('the athlete stands upright', () => {
  it('takes out the lean of the two films at once, and leaves the picture as it was', () => {
    const f = body(0.3), g = new Upright().fix(f);
    expect(Math.abs(leanOf(g) - leanOf(body(0)))).toBeLessThan(0.01);
    f.joints.forEach((v, i) => { if (i % 3 !== 2) expect(g.joints[i]).toBe(v); });
  });
  it('learns the lean of another camera in a few seconds', () => {
    const u = new Upright();
    for (let i = 0; i < 150; i++) u.see(body(0.1, i * 33));
    expect(Math.abs(leanOf(u.fix(body(0.1))) - leanOf(body(0)))).toBeLessThan(0.03);
  });
});
