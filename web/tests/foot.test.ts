import { describe, expect, it } from 'vitest';
import { FootJumps, footCue, type FootJump } from '../src/air/foot';
import { footTimes, GOOD_FOOT, madeUpFoot, type FootPlan, type FootSet } from '../src/air/madeup-foot';
import type { AirSample } from '../src/head';
import { dice } from './flow-noise';

/** Made-up jumps at the 25 readings a second that real AirPods send. They show that the code holds together, not how good it is on a foot. */
const play = (s: AirSample[], f = new FootJumps()) => s.map((x) => f.push(x)).filter((j): j is FootJump => j !== null);
const plan = (seed: number): FootPlan => { const d = dice(seed), D = d.between(100, 260); return { ...GOOD_FOOT, distanceCm: D, airMs: 260 + D * 0.95 + d.between(-40, 40), pushMs: d.between(140, 280), tucked: d.between(62, 105), toesUp: d.between(-10, 35), wobble: d.between(4, 40) }; };
const near = (v: number[], share: number) => [...v.map(Math.abs)].sort((a, b) => a - b)[Math.floor(v.length * share)];

describe('a broad jump felt by one foot', () => {
  it.each([['under the laces', {}, 0], ['in a loose sock', { loose: 4 }, 0], ['with hits over 4 g cut off', { most: 4 }, 0], ['at the ankle, leaning with the shin', {}, 20]] as [string, FootSet, number][])('%s: found once, and each number inside its error nine times in ten', (_, set, shin) => {
    const off: Record<string, number[]> = { push: [], air: [], toes: [], tucked: [], wobble: [], distance: [] }; let found = 0;
    for (let i = 0; i < 80; i++) {
      const p = { ...plan(500 + i), shin }, t = footTimes(p), j = play(madeUpFoot(p, { ...set, seed: i + 1 }));
      expect(j.length).toBeLessThan(2);
      if (!j.length) continue;
      found++;
      expect(j[0].clean).toBe(true);
      expect(j[0].distanceBy).toBe('foot');
      off.distance.push((j[0].distanceCm!.value - p.distanceCm) / j[0].distanceCm!.off);
      if (j[0].pushMs) off.push.push((j[0].pushMs.value - p.pushMs) / j[0].pushMs.off);
      if (j[0].wobble) off.wobble.push((j[0].wobble.value - p.wobble) / j[0].wobble.off);
      off.air.push((j[0].airMs!.value - (t.land - t.takeoff)) / j[0].airMs!.off);
      off.tucked.push((j[0].tucked!.value - p.tucked) / j[0].tucked!.off);
      if (j[0].toesUp) off.toes.push((j[0].toesUp.value - p.toesUp) / j[0].toesUp.off);
    }
    expect(found).toBeGreaterThanOrEqual(72);
    for (const [k, v] of Object.entries(off)) if (v.length) expect(near(v, 0.9), k).toBeLessThanOrEqual(1);
  }, 20000);

  it('takes a tape measure as a correction, half of the way with the first one', () => {
    const f = new FootJumps(), jump = (cm: number, n: number) => play(madeUpFoot({ distanceCm: cm, airMs: 260 + cm * 0.95 }, { seed: 7 + n, from: n * 6000 }), f)[0];
    expect(f.tape(180)).toBeNull();
    const seen = jump(180, 0).distanceCm!.value;
    expect(f.tape(900)).toBeNull();
    expect(f.tape(180 + (180 - seen) + 40)).toBeGreaterThan(1.05);
    const j = jump(180, 1);
    expect(j).toMatchObject({ n: 2, distanceBy: 'tape' });
    expect(j.distanceCm!.value).toBeGreaterThan(185);
  });

  it('feels a step after the landing, and no step where there was none', () => {
    let right = 0;
    for (let i = 0; i < 40; i++) { const step = i % 2 === 0, j = play(madeUpFoot({ step }, { seed: i + 1 }))[0]; if (j && j.clean === !step) right++; if (j && step) expect(j.wobble).toBeNull(); }
    expect(right).toBeGreaterThanOrEqual(36);
  }, 20000);

  it('does not take a step, a stamp or a kick for a jump, or half a jump for a whole one', () => {
    for (let i = 1; i <= 15; i++) {
      for (const [what, p] of Object.entries<Partial<FootPlan>>({
        step: { distanceCm: 40, airMs: 380, tucked: 65, toesUp: 18 }, stamp: { distanceCm: -28, airMs: 260, tucked: 60, toesUp: 0 }, kick: { distanceCm: -20, airMs: 500, tucked: 100, toesUp: 5 },
      })) expect(play(madeUpFoot(p, { seed: i })), what).toEqual([]);
      const s = madeUpFoot({}, { seed: i }), t = footTimes(GOOD_FOOT);
      // Six strides one after the other, then standing.
      const stride = madeUpFoot({ distanceCm: 105, airMs: 420, tucked: 62, toesUp: 18 }, { seed: i }), part = stride.filter((x) => x.t >= 1000 && x.t < 1900);
      const walk = [...stride.filter((x) => x.t < 1000), ...[0, 1, 2, 3, 4, 5].flatMap((n) => part.map((x) => ({ ...x, t: x.t + n * 900 }))), ...stride.filter((x) => x.t >= 1900).map((x) => ({ ...x, t: x.t + 4500 }))];
      expect(play(walk), 'walk').toEqual([]);
      expect(play(s.map((x) => ({ ...x, q: undefined }))), 'no direction').toEqual([]);
      expect(play(s.filter((x) => x.t < t.takeoff + 100 || x.t > t.land + 300))).toEqual([]);
      expect(play(s.map((x) => ({ ...x, bud: x.t < t.takeoff + 150 ? 'left' as const : 'right' as const })))).toEqual([]);
    }
  }, 20000);
});

describe('the one thing to fix', () => {
  const jump = (v: Partial<Record<'toesUp' | 'tucked' | 'wobble', number>>, clean: boolean | null = true): FootJump => {
    const r = (x: number | undefined, off: number) => (x === undefined ? null : { value: x, off });
    return { n: 1, heelUp: 0, takeoff: 200, land: 640, still: 900, pushMs: null, airMs: r(440, 70), toesUp: r(v.toesUp, 10), tucked: r(v.tucked, 15), wobble: r(v.wobble, 40), clean, distanceCm: null, distanceBy: null, madeUp: false };
  };
  const good = { toesUp: 20, tucked: 85, wobble: 12 };

  it('takes what is furthest from its target, with the number that was seen', () => {
    expect(footCue([jump({ ...good, toesUp: -12 })])).toMatchObject({ key: 'toesUp', seen: 'Toes 12° down at the landing', study: null });
    expect(footCue([jump({ ...good, tucked: 40 })])).toMatchObject({ key: 'tucked' });
    expect(footCue([jump({ ...good, wobble: 90 })])).toMatchObject({ key: 'wobble' });
    expect(footCue([jump(good, false)])).toMatchObject({ key: 'clean' });
  });
  it('leaves alone what could be an error of the measurement', () => {
    expect(footCue([jump({ ...good, toesUp: 4 })])).toMatchObject({ key: 'distance', study: 'far-target' });
  });
  it('never uses what was not measured', () => {
    expect(footCue([])).toBeNull();
    expect(footCue([jump({}, null)])).toMatchObject({ key: 'distance', seen: 'A good jump' });
  });
});
