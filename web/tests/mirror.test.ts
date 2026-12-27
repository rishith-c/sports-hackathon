import { describe, expect, it } from 'vitest';
import { Mirror } from '../src/mirror';
import { standing } from '../src/cloud/trail-body';
import { J, type PoseFrame } from '../src/types';

const HEAD = [J.nose, J.leftEar, J.rightEar], LEGS = [J.leftHip, J.rightHip, J.leftKnee, J.rightKnee, J.leftAnkle, J.rightAnkle, J.leftHeel, J.rightHeel, J.leftFoot, J.rightFoot];
/** A body in the picture: from the head at `top` to the feet at `low`, with the legs a tracker makes up when they are not in it. */
function person(t: number, top: number, low: number, legs: number): PoseFrame {
  const joints = standing(), tall = 1.75, picture = Array.from({ length: 33 }, (_, i) => [0.8, top + (1 - joints[i * 3 + 1] / tall) * (low - top), LEGS.includes(i as never) ? legs : 0.95]).flat();
  joints[J.rightWrist * 3 + 1] = 1.9; // One hand up, so that the arms can be told from the standing ones.
  for (const i of HEAD) picture[i * 3 + 1] = top;
  return { t, joints, footHeight: 0, picture };
}
const run = (frames: (t: number) => PoseFrame, ms: number, exercise: Parameters<Mirror['copy']>[2] = null, m = new Mirror(standing)) => {
  let last: PoseFrame | null = null;
  for (let t = 0; t <= ms; t += 33) last = m.copy(frames(t), t, exercise);
  return { last, m };
};

describe('What the athlete copies', () => {
  it('follows a whole body, a moment after it is there', () => {
    expect(run((t) => person(t, 0.15, 0.85, 0.9), 200).last).toBeNull();
    expect(run((t) => person(t, 0.15, 0.85, 0.9), 600).last).not.toBeNull();
  });
  it('never copies the made-up legs of someone who sits at the desk', () => {
    expect(run((t) => person(t, 0.1, 2.2, 0.9), 2000).last).toBeNull();
    expect(run((t) => person(t, 0.1, 1.05, 0.2), 2000).last).toBeNull();
  });
  it('lets go when the player comes back and sits down', () => {
    const { m } = run((t) => person(t, 0.15, 0.85, 0.9), 1000);
    let last: PoseFrame | null = null;
    for (let t = 1033; t < 1400; t += 33) last = m.copy(person(t, 0.1, 2.2, 0.9), t, null);
    expect(last).toBeNull();
  });
  it('boxing at a desk: the arms are the player\'s, the legs stand', () => {
    const f = run((t) => person(t, 0.1, 2.2, 0.9), 1000, 'punch').last!;
    expect(f.joints[J.rightWrist * 3 + 1]).toBeCloseTo(1.9, 1);
    for (const i of LEGS) expect(f.joints[i * 3 + 1]).toBeCloseTo(standing()[i * 3 + 1], 5);
  });
});
