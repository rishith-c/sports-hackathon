import { describe, expect, it } from 'vitest';
import { DEMOS, DRILL_IDS } from '../src/arena/demos';
import { J } from '../src/types';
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
