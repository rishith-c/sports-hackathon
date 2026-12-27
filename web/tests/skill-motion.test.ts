import { describe, expect, it } from 'vitest';
import { DEMOS, DRILL_IDS } from '../src/arena/demos';
import { J, type PoseFrame } from '../src/types';
import { jointAngle } from '../src/analysis';
import { move } from '../src/cloud/moves';
import { BALL } from '../src/game/shot';

describe('contact and flight in skill demonstrations', () => {
  it.each(DRILL_IDS)('%s uses gravity in flight and stays above the floor', id => {
    const demo = DEMOS[id], dt = 0.001;
    const y = (t: number) => demo.ball!(t)!.at[1];
    const period = demo.long / (['pound','inandout'].includes(id) ? 2 : 4);
    for (const t of [0.55 * period, 0.85 * period]) {
      expect((y(t-dt) - 2 * y(t) + y(t+dt)) / (dt*dt)).toBeCloseTo(-9.81, 3);
    }
    const heights = Array.from({length: 500},(_,i) => y(i * period / 500));
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(BALL);
    expect(Math.min(...heights)).toBeLessThan(BALL + 0.01);
    expect(demo.ball!(0)!.at).toEqual(demo.ball!(demo.long)!.at);
  });
  it('releases the throw continuously and never draws it below the floor', () => {
    const at = (t:number) => DEMOS.throw.ball!(t)?.at;
    const a = at(1.03)!, b = at(1.03001)!;
    expect(Math.hypot(...a.map((p,i) => b[i] - p))).toBeLessThan(0.001);
    for (let t=1.03; t < 2.5; t+=0.01) {
      const p = at(t);
      if (p) expect(p[1]).toBeGreaterThanOrEqual(BALL * 0.33);
    }
  });
  it('keeps both feet planted during jumping jack landings', () => {
    const d = DEMOS.jumpingjack;
    for (const t of [0.28, 0.83]) {
      const a = d.pose(t), b = d.pose(t + 0.18);
      for (const i of [J.leftFoot, J.rightFoot]) {
        expect(a.joints[3*i]).toBeCloseTo(b.joints[3*i], 4);
        expect(a.joints[3*i+1]).toBeCloseTo(b.joints[3*i+1], 4);
      }
    }
  });
});

// The lesson cues a right angle. Both simulations must teach the same
// range without sliding the hands or changing the athlete's proportions.
describe('movement cues in the home and studio demos', () => {
  const xyz = (f: PoseFrame, j: number) => f.joints.slice(j * 3, j * 3 + 3);
  const distance = (a: number[], b: number[]) => Math.hypot(...a.map((v, i) => v - b[i]));

  it.each(['pushup', 'squat'] as const)('%s demonstrates the lesson depth with fixed contacts', id => {
    const press = id === 'pushup', duration = press ? 2300 : 2700;
    const bend = (f: PoseFrame) => press ? jointAngle(f, J.leftShoulder, J.leftElbow, J.leftWrist)
      : jointAngle(f, J.leftHip, J.leftKnee, J.leftAnkle);
    const home = move(id, 0), studio = DEMOS[id];
    let a = 180, b = 180;
    for (let i = 0; i <= 100; i++) {
      const ms = duration * i / 100, frame = move(id, ms);
      expect(frame.t).toBeCloseTo(ms, 5);
      a = Math.min(a, bend(frame));
      b = Math.min(b, bend(studio.pose(studio.long * i / 100)));
      for (const j of [J.leftFoot, J.rightFoot, ...(press ? [J.leftWrist, J.rightWrist] : [])]) {
        expect(distance(xyz(home, j), xyz(frame, j))).toBeLessThan(0.001);
      }
      if (press) {
        expect(distance(xyz(frame,J.leftShoulder), xyz(frame,J.leftElbow))).toBeCloseTo(0.2506, 4);
        expect(distance(xyz(frame,J.leftElbow), xyz(frame,J.leftWrist))).toBeCloseTo(0.2515, 4);
      }
    }
    expect(a).toBeGreaterThan(75);
    expect(a).toBeLessThan(100);
    expect(Math.abs(a - b)).toBeLessThan(8);
  });

  it.each(['broadjump', 'highjump'])('%s lands continuously and stays above the floor', id => {
    const d = DEMOS[id], land = d.long - 1.35;
    const before = d.pose(land - 0.0001), after = d.pose(land + 0.0001);
    for (const j of [J.leftHip, J.rightHip, J.leftHeel, J.rightHeel, J.leftFoot, J.rightFoot]) {
      expect(distance(xyz(before, j), xyz(after, j))).toBeLessThan(0.002);
    }
    for (let i = 0; i <= 36; i++) {
      const f = d.pose(land + i / 120);
      const bottom = Math.min(...[J.leftHeel, J.rightHeel, J.leftFoot, J.rightFoot].map(j => xyz(f, j)[1]));
      expect(bottom).toBeGreaterThanOrEqual(0);
      expect(bottom).toBeLessThan(0.02);
    }
  });
});
