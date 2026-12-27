import { describe, expect, it } from 'vitest';
import { joint, jointAngle } from '../src/analysis';
import { PUSHUP, SQUAT, pushupFrame, pushupHead, repLength, squatFrame } from '../src/practice';
import { J, type PoseFrame } from '../src/types';

const far = (f: PoseFrame, a: number, b: number) => Math.hypot(...joint(f, a).map((v, k) => v - joint(f, b)[k]));
const top = (r: typeof PUSHUP) => r.restMs / 2;
const bottom = (r: typeof PUSHUP) => r.restMs + r.downMs + r.holdMs / 2;

describe('made-up reps', () => {
  it('bend exactly as far as they say', () => {
    const elbow = (t: number) => jointAngle(pushupFrame(t), J.rightShoulder, J.rightElbow, J.rightWrist);
    const knee = (t: number) => jointAngle(squatFrame(t), J.rightHip, J.rightKnee, J.rightAnkle);
    expect(elbow(top(PUSHUP))).toBeCloseTo(PUSHUP.top, 0);
    expect(elbow(bottom(PUSHUP))).toBeCloseTo(PUSHUP.low, 0);
    expect(knee(top(SQUAT))).toBeCloseTo(SQUAT.top, -0.5);
    expect(Math.abs(knee(bottom(SQUAT)) - SQUAT.low)).toBeLessThan(1);
  });

  it('keep every bone the same length and the hands and feet on the floor', () => {
    const bones = [[J.rightShoulder, J.rightElbow], [J.rightElbow, J.rightWrist], [J.leftHip, J.leftKnee], [J.leftKnee, J.leftAnkle]];
    for (const [frame, r] of [[pushupFrame, PUSHUP], [squatFrame, SQUAT]] as const) {
      const first = frame(0);
      for (let t = 0; t < repLength(r); t += 50) {
        const f = frame(t);
        for (const [a, b] of bones) expect(Math.abs(far(f, a, b) - far(first, a, b))).toBeLessThan(0.02);
        expect(far(first, J.rightFoot, J.rightFoot) + Math.hypot(...joint(f, J.rightFoot).map((v, k) => v - joint(first, J.rightFoot)[k]))).toBeLessThan(0.01);
        expect(Math.min(...Object.values(J).map((i) => joint(f, i)[1]))).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('push the head down first and then up', () => {
    expect(pushupHead(PUSHUP.restMs + 200).up).toBeLessThan(-0.02);
    expect(pushupHead(PUSHUP.restMs + PUSHUP.downMs - 100).up).toBeGreaterThan(0.02);
  });
});
