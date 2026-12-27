import { describe, expect, it } from 'vitest';
import { Athlete, frameOf, pushup, squat, type Pose } from '../../mobile/src/flow/athlete';
import { HeadReader } from '../src/head';
import { joint } from '../src/analysis';
import { J } from '../src/types';

const DEG = 180 / Math.PI;
function angle(p: Pose, a: number, b: number, c: number, side = false) {
  // The shoulders are wider than the hips. From the side that does not show.
  const f = frameOf(p, 0), [x, y, z] = [a, b, c].map((i) => (side ? joint(f, i).slice(0, 2) : joint(f, i)));
  const u = x.map((v, i) => v - y[i]), w = z.map((v, i) => v - y[i]);
  return Math.acos(u.reduce((s, v, i) => s + v * w[i], 0) / Math.hypot(...u) / Math.hypot(...w)) * DEG;
}

describe('made-up athlete', () => {
  it('has exactly the joint angles it was asked for', () => {
    for (const a of [60, 90, 120, 168]) {
      expect(angle(pushup(a), J.rightShoulder, J.rightElbow, J.rightWrist)).toSatisfy((v: number) => Math.abs(v - a) < 1);
      expect(angle(squat(a), J.rightHip, J.rightKnee, J.rightAnkle)).toSatisfy((v: number) => Math.abs(v - a) < 1);
    }
    for (const l of [5, 20, 30]) expect(180 - angle(pushup(90, l), J.rightShoulder, J.rightHip, J.rightAnkle, true)).toSatisfy((v: number) => Math.abs(v - l) < 1);
  });

  it('keeps every joint above the floor and the body in one piece', () => {
    const a = new Athlete('pushup', 0).to(null, 500).intoPosition().rep({ low: 60, line: 25 }).adjustHands();
    for (let t = 0; t < a.end; t += 40) {
      const f = a.body(t).frame;
      for (let i = 0; i < 33; i++) { expect(f.joints[i * 3 + 1]).toBeGreaterThan(-0.05); expect(f.joints[i * 3 + 1]).toBeLessThan(2); }
    }
  });

  it('gives AirPods readings that add up to the same head movement', () => {
    const a = new Athlete('pushup', 0, pushup(168)).to(null, 1000).rep({ shake: 0, tilt: 0 });
    const r = new HeadReader();
    let v = 0, x = 0, low = 0;
    for (let t = 0; t < a.end; t += 20) { const s = r.read(a.airpods(t).json, t)!; v += s.up * 9.81 * 0.02; x += v * 0.02; low = Math.min(low, x); }
    const drop = a.body(1000).frame.joints[J.rightEar * 3 + 1] - a.body(a.truths[0].bottom + 40).frame.joints[J.rightEar * 3 + 1];
    expect(drop).toBeGreaterThan(0.15);
    expect(Math.abs(-low - drop)).toBeLessThan(0.02);
    expect(Math.abs(x)).toBeLessThan(0.03);
  });
});
