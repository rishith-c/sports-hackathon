import { describe, expect, it } from 'vitest';
import type { Points } from 'three';
import { ParticleBody } from '../src/particles';
import { practiceFrame } from '../src/practice';
import type { Heat } from '../src/stage';
import { J, type PoseFrame } from '../src/types';

const COLD: Heat = { knee: 0, hip: 0, elbow: 0, hand: 0 };

const BONES: [number, number][] = [
  [J.leftHip, J.leftKnee], [J.leftKnee, J.leftAnkle], [J.leftAnkle, J.leftHeel], [J.leftHeel, J.leftFoot], [J.leftShoulder, J.leftElbow], [J.leftElbow, J.leftWrist], [J.leftWrist, J.leftIndex],
  [J.rightHip, J.rightKnee], [J.rightKnee, J.rightAnkle], [J.rightAnkle, J.rightHeel], [J.rightHeel, J.rightFoot], [J.rightShoulder, J.rightElbow], [J.rightElbow, J.rightWrist], [J.rightWrist, J.rightIndex],
  [J.leftShoulder, J.leftHip], [J.rightShoulder, J.rightHip], [J.leftShoulder, J.rightShoulder], [J.leftHip, J.rightHip], [J.leftShoulder, J.rightHip], [J.nose, J.leftEar], [J.nose, J.rightEar], [J.leftEar, J.rightShoulder],
];

/** A body and a clock the test controls. */
function setup(count = 4000) {
  let now = 1000;
  const body = new ParticleBody('right', '#eef2ff', count, () => now);
  const run = (seconds: number, frame: (t: number) => PoseFrame, heat = COLD) => {
    for (const end = now + seconds * 1000; now < end;) { now += 1000 / 60; body.pose(frame(now), heat); }
  };
  const points = () => (body.group.children[0] as Points).geometry;
  return { body, run, skip: (ms: number) => { now += ms; }, at: () => points().getAttribute('position').array as Float32Array, tint: () => points().getAttribute('tint').array as Float32Array };
}

/** Distance from every point to the nearest bone, sorted from near to far. */
function gaps(at: Float32Array, f: PoseFrame): number[] {
  const j = (i: number) => f.joints.slice(i * 3, i * 3 + 3);
  const bones = BONES.map(([a, b]) => [j(a), j(b)]);
  const out: number[] = [];
  for (let k = 0; k < at.length; k += 3) {
    out.push(Math.min(...bones.map(([a, b]) => {
      const d = b.map((v, i) => v - a[i]), q = a.map((v, i) => at[k + i] - v);
      const u = Math.min(1, Math.max(0, d.reduce((s, v, i) => s + v * q[i], 0) / (d.reduce((s, v) => s + v * v, 0) || 1)));
      return Math.hypot(...q.map((v, i) => v - d[i] * u));
    })));
  }
  return out.sort((a, b) => a - b);
}
const part = (v: number[], share: number) => v[Math.floor((v.length - 1) * share)];

/** The standing player tipped forward to lie flat above the floor, like the top of a push-up. */
function lying(height = 0.35): PoseFrame {
  const f = practiceFrame(0), joints = [...f.joints];
  for (let i = 0; i < 33; i++) { joints[i * 3 + 1] = height - f.joints[i * 3 + 2]; joints[i * 3 + 2] = f.joints[i * 3 + 1]; }
  return { ...f, joints };
}
const still = () => practiceFrame(0);

describe('ParticleBody', () => {
  it('draws everything in one call', () => {
    expect(setup().body.group.children).toHaveLength(1);
  });

  it.each([['standing', still], ['lying flat', () => lying()]])('stays on the body when form is good, %s', (_, frame) => {
    const { body, run, at } = setup();
    body.setForm(1);
    run(0.5, frame);
    const g = gaps(at(), frame());
    expect(part(g, 0.5)).toBeLessThan(0.08);
    expect(part(g, 1)).toBeLessThan(0.22);
  });

  it('keeps up exactly with a moving player when form is good', () => {
    const { run, at } = setup();
    let last = still();
    run(2.2, (t) => (last = practiceFrame(t)));
    expect(part(gaps(at(), last), 1)).toBeLessThan(0.22);
  });

  it('comes apart as form drops, and more so the worse it is', () => {
    const spread = [1, 0.5, 0].map((form) => {
      const { body, run, at } = setup();
      body.setForm(form);
      run(4, still);
      return part(gaps(at(), still()), 0.9);
    });
    expect(spread[1]).toBeGreaterThan(spread[0] * 1.3);
    expect(spread[2]).toBeGreaterThan(spread[1] * 1.3);
  });

  it('still reads as a person when form is at its worst', () => {
    const { body, run, at } = setup();
    body.setForm(0);
    run(4, still);
    expect(part(gaps(at(), still()), 0.4)).toBeLessThan(0.16);
  });

  it('changes smoothly and comes back together', () => {
    const { body, run, at } = setup();
    run(0.5, still);
    const before = Float32Array.from(at());
    body.setForm(0);
    run(1 / 60, still);
    let jump = 0;
    at().forEach((v, i) => { jump = Math.max(jump, Math.abs(v - before[i])); });
    expect(jump).toBeLessThan(0.08);
    run(3, still);
    expect(body.form).toBeLessThan(0.01);
    body.setForm(1);
    run(4, still);
    expect(part(gaps(at(), still()), 1)).toBeLessThan(0.22);
  });

  it('keeps form between 0 and 1 and ignores nonsense', () => {
    const { body, run } = setup(200);
    body.setForm(7); run(3, still);
    expect(body.form).toBeCloseTo(1, 3);
    body.setForm(-3); run(3, still);
    expect(body.form).toBeCloseTo(0, 3);
    body.setForm(NaN); run(1, still);
    expect(body.form).toBeCloseTo(0, 3);
  });

  it('survives joints that are missing, broken or on top of each other', () => {
    const f = still(), broken = [...f.joints];
    broken[J.rightKnee * 3] = NaN; broken[J.leftWrist * 3 + 1] = Infinity;
    for (const joints of [broken, [], new Array(99).fill(0), f.joints.slice(0, 40)]) {
      const { body, run, at, tint } = setup();
      body.setForm(0.3);
      run(0.3, () => ({ ...f, joints }));
      run(0.3, still);
      run(0.3, () => ({ ...f, joints }));
      expect(at().every(Number.isFinite)).toBe(true);
      expect(tint().every(Number.isFinite)).toBe(true);
    }
  });

  it('never goes through the floor', () => {
    const { body, run, at } = setup();
    body.setForm(0);
    run(3, () => lying(0.12));
    for (let k = 1; k < at().length; k += 3) expect(at()[k]).toBeGreaterThan(0);
  });

  it('starts on the body again after a pause', () => {
    const { run, skip, at } = setup();
    run(0.5, still);
    skip(5000);
    run(1 / 60, () => lying());
    expect(part(gaps(at(), lying()), 1)).toBeLessThan(0.22);
  });

  it('glows only on the parts that are hot', () => {
    const { run, tint } = setup();
    run(0.1, still);
    expect(Math.max(...tint())).toBeLessThanOrEqual(1);
    run(0.1, still, { ...COLD, elbow: 1 });
    expect(Math.max(...tint())).toBeGreaterThan(1);
  });
});
