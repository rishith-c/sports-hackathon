import { describe, expect, it } from 'vitest';
import { BALL, END, landing, measure, RIM, SHOOTERS, shotFrame, START, through, type ShooterId } from '../src/game/shot';
import { J } from '../src/types';

const ids: ShooterId[] = ['klay', 'ray'];
const y = (id: ShooterId, t: number, j: number) => shotFrame(id, t).pose.joints[j * 3 + 1];
const all = (step = 0.005) => Array.from({ length: Math.floor((END - START) / step) }, (_, i) => START + i * step);
const lift = (id: ShooterId, t: number) => shotFrame(id, t).pose.footHeight;

describe.each(ids)('%s', (id) => {
  const s = SHOOTERS[id], { at } = s, H = s.height;

  it('bends and reaches like the professionals in PMC9590067', () => {
    const low = measure(shotFrame(id, at.low).pose), out = measure(shotFrame(id, at.release).pose);
    expect(Math.abs(low.knee - 112.5)).toBeLessThan(7.4);
    expect(Math.abs(out.armUp - 56.9)).toBeLessThan(8.5);
    expect(Math.abs(y(id, at.release, J.rightIndex) / H - 1.377)).toBeLessThan(0.093);
  });

  it('leaves the floor and lets go at the times read off the video', () => {
    expect(lift(id, at.takeoff - 0.01)).toBeLessThan(0.01);
    expect(lift(id, at.takeoff + 0.05)).toBeGreaterThan(0.02);
    const hand = shotFrame(id, at.clear), i = J.rightIndex * 3, p = hand.pose.joints;
    expect(Math.hypot(p[i] - hand.ball[0], p[i + 1] - hand.ball[1], p[i + 2] - hand.ball[2])).toBeGreaterThan(BALL);
  });

  it('goes through the middle of the rim', () => {
    const b = shotFrame(id, through(id)).ball;
    b.forEach((v, k) => expect(v).toBeCloseTo(RIM[k], 3));
  });

  it('keeps every bone its own length, and nothing jumps between frames', () => {
    const bones = [[J.rightHip, J.rightKnee, 0.4499], [J.leftHip, J.leftKnee, 0.4499], [J.rightKnee, J.rightAnkle, 0.3819], [J.leftKnee, J.leftAnkle, 0.3819], [J.rightShoulder, J.rightElbow, 0.2845], [J.leftShoulder, J.leftElbow, 0.2845], [J.leftElbow, J.leftWrist, 0.2333]];
    let last: number[] | null = null;
    for (const t of all()) {
      const p = shotFrame(id, t).pose.joints;
      expect(p.every(Number.isFinite)).toBe(true);
      for (const [a, b, len] of bones) expect(Math.hypot(...[0, 1, 2].map((k) => p[a * 3 + k] - p[b * 3 + k]))).toBeCloseTo((len * H) / 1.684, 2);
      if (last) for (let k = 0; k < 99; k++) expect(Math.abs(p[k] - last[k]), `joint ${Math.floor(k / 3)} at ${t.toFixed(3)}`).toBeLessThan(0.085);
      last = p;
    }
  });

  it('never puts a foot or the ball through the floor', () => {
    for (const t of all(0.01)) {
      const f = shotFrame(id, t);
      for (const j of [J.leftHeel, J.rightHeel, J.leftFoot, J.rightFoot]) expect(f.pose.joints[j * 3 + 1], `foot at ${t.toFixed(2)}`).toBeGreaterThan(-0.005);
      expect(f.ball[1]).toBeGreaterThan(BALL - 0.001);
    }
  });
});

describe('what makes the two shots different', () => {
  const top = (id: ShooterId, t: number) => { // top of the head
    const p = shotFrame(id, t).pose.joints, S = SHOOTERS[id].height / 1.684;
    return { y: (p[J.leftEar * 3 + 1] + p[J.rightEar * 3 + 1]) / 2 + 0.112 * S, z: (p[J.leftEar * 3 + 2] + p[J.rightEar * 3 + 2]) / 2, x: (p[J.leftEar * 3] + p[J.rightEar * 3]) / 2 };
  };
  it('Ray sets the ball above his head, Klay in front of it and to the right', () => {
    const r = shotFrame('ray', 0.54).ball, rh = top('ray', 0.54), k = shotFrame('klay', 0.25).ball, kh = top('klay', 0.25);
    expect(r[1] - BALL).toBeGreaterThan(rh.y);
    expect(k[2] - BALL).toBeGreaterThan(kh.z + 0.02);
    expect(r[2] - rh.z).toBeLessThan(k[2] - kh.z);
    expect(k[0] - kh.x).toBeLessThan(-0.05);
    expect(Math.abs(r[0] - rh.x)).toBeLessThan(0.09);
  });
  it('Ray dips close to his knees, Klay only to his waist', () => {
    const lowest = (id: ShooterId) => Math.min(...all().filter((t) => t > 0 && t < 0.4).map((t) => shotFrame(id, t).ball[1] - BALL - y(id, t, J.rightKnee)));
    expect(lowest('ray')).toBeLessThan(0.16);
    expect(lowest('klay')).toBeGreaterThan(lowest('ray') + 0.12);
  });
  it('Ray lets go at the top of his jump, Klay while still rising', () => {
    const top = (id: ShooterId) => (SHOOTERS[id].at.takeoff + landing(id)) / 2;
    expect(Math.abs(SHOOTERS.ray.at.release - top('ray'))).toBeLessThan(0.04);
    expect(top('klay') - SHOOTERS.klay.at.release).toBeGreaterThan(0.08);
  });
});
