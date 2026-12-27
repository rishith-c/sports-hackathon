import { describe, expect, it } from 'vitest';
import { HANDLES } from '../src/form/handles';
import { gradeSet } from '../src/form/grade';
import type { Picture } from '../src/form/types';
import { J, sideJoints, type Side } from '../src/types';

const pound = HANDLES[0];
type Stroke = [at: number, side: Side, depth?: number];

/** An angled camera, hands near the waist, a quarter metre down and back. */
function film(strokes: Stroke[], duration = 1500, hz = 30, noise = 0): Picture[] {
  return Array.from({ length: Math.floor(duration * hz / 1000) + 1 }, (_, i) => {
    const t = 1000 * i / hz;
    const joints = Array(99).fill(0);
    const put = (id: number, x: number, y: number, z: number) => joints.splice(3 * id, 3, x, y, z);
    put(J.leftEar, -0.07, 1.6, 0.1); put(J.rightEar, 0.07, 1.6, 0.1); put(J.nose, 0, 1.6, 0.2);
    for (const side of ['left', 'right'] as const) {
      const ids = sideJoints(side);
      const x = side === 'left' ? -0.15 : 0.15;
      const drop = strokes.reduce((y, [at, hand, depth = 0.25]) => {
        if (hand !== side || Math.abs(at - t) > 220) return y;
        return y + depth * (1 + Math.cos(Math.PI * (at - t) / 220)) / 2;
      }, 0);
      put(ids.shoulder, x, 1.4, 0.1);
      put(ids.hip, x, 0.9, 0);
      put(ids.knee, x, 0.5, 0.2);
      put(ids.ankle, x, 0.1, 0);
      put(ids.wrist, x * 2, 0.95 - drop + noise * Math.sin(i * 2.75), 0.2);
    }
    return { t, joints, footHeight: 0 };
  });
}

const three: Stroke[] = [[250, 'right'], [750, 'right'], [1250, 'right']];

describe('dribble drills from hand movement', () => {
  it('supplies five drills, with coaching for every graded stat and no invented pro stats', () => {
    expect(HANDLES.map((s) => s.id)).toEqual(['pound', 'crossover', 'betweenlegs', 'behindback', 'inandout']);
    for (const s of HANDLES) {
      expect(s.group).toBe('Handles');
      expect(s.stats.reduce((n, stat) => n + stat.points, 0)).toBe(100);
      for (const stat of s.stats) {
        expect(stat.low ?? stat.high).toBeDefined();
        expect(stat.pros).toBeUndefined();
      }
      const pushes = s.find(film(three));
      expect(pushes.map((p) => p.skill)).toEqual([s.id, s.id, s.id]);
      expect(Object.keys(pushes[0].values)).toEqual(s.stats.map((m) => m.id));
      expect(gradeSet(pushes, s.stats, s.stats).score).toBe(100);
    }
  });

  it.each([15, 20, 24, 30, 60])('counts noisy hand pushes at %i frames per second on the original film clock', (hz) => {
    const frames = film(three, 1500, hz, 0.012);
    frames.forEach((f) => { f.t += 3500; });
    const found = pound.find(frames);
    expect(found).toHaveLength(3);
    for (const [i, p] of found.entries()) {
      expect(p.side).toBe('right');
      expect(p.moments.map((m) => m.label)).toEqual(['Top', 'Push', 'Return']);
      expect(p.frames[0].t).toBe(p.moments[0].t);
      expect(Math.abs(p.moments[1].t - 3500 - three[i][0])).toBeLessThanOrEqual(1000 / hz);
      expect(p.frames.at(-1)?.t).toBe(p.moments[2].t);
      expect(p.moments[0].t).toBeLessThan(p.moments[1].t);
      expect(p.moments[1].t).toBeLessThan(p.moments[2].t);
    }
  });

  it('follows alternating hands and counts a shadow movement of the other hand only once', () => {
    const frames = film([[250, 'left'], [255, 'right', 0.16], [750, 'right'], [1250, 'left']]);
    for (const s of HANDLES.slice(1, 4)) {
      const attempts = s.find(frames);
      expect(attempts.map((a) => a.side)).toEqual(['left', 'right', 'left']);
      expect(attempts[1].values.rhythm).toBeCloseTo(120, -1);
    }
  });

  it.each([15, 30, 60])('keeps up with 180 pushes a minute at %i frames per second', (hz) => {
    const frames = film([], 2000, hz);
    for (const f of frames) f.joints[J.leftWrist * 3 + 1] = 0.82 + 0.13 * Math.cos(6 * Math.PI * f.t / 1000);
    const pushes = pound.find(frames);
    expect(pushes).toHaveLength(6);
    expect(pushes[2].values.rhythm).toBeCloseTo(180, -1);
  });

  it('measures the wrist relative to the hips, the knee and torso angles and downward face tilt', () => {
    const frames = film(three, 1500, 60);
    frames.forEach((f) => { f.joints[3 * J.nose + 1] = 1.5; });
    const v = pound.find(frames)[1].values;
    expect(v.handTop).toBeCloseTo(5, 0);
    expect(v.kneeBend).toBeCloseTo(126.87, 1);
    expect(v.lean).toBeCloseTo(11.31, 1);
    expect(v.faceDown).toBeCloseTo(45, 1);
    expect(v.rhythm).toBeCloseTo(120);
    expect(v.variation).toBeCloseTo(0);
  });

  it('measures uneven intervals and leaves the rhythm unknown until there is a second push', () => {
    const pushes = pound.find(film([[250, 'left'], [750, 'left'], [1550, 'left']], 1800, 60));
    expect(pushes.map((p) => p.values.rhythm)).toEqual([120, 120, 75]);
    expect(pushes.map((p) => p.values.variation)).toEqual([0.3, 0.3, 0.3]);
    expect(pound.find(film([[250, 'left']]))[0].values).toMatchObject({ rhythm: null, variation: null });
    expect(pound.find(film(three.slice(0, 2)))[1].values.variation).toBeNull();
  });

  it('never counts incomplete movements, a missing wrist or a gap in the push', () => {
    const frames = film([[750, 'right']]);
    expect(pound.find([])).toEqual([]);
    expect(pound.find(frames.filter((f) => f.t <= 750))).toEqual([]);
    expect(pound.find(frames.filter((f) => f.t >= 750))).toEqual([]);
    expect(pound.find(frames.filter((f) => Math.abs(f.t - 750) > 100))).toEqual([]);
    for (const f of frames) if (Math.abs(f.t - 750) < 45) f.hidden = [J.rightWrist];
    expect(pound.find(frames)).toEqual([]);
  });

  it('does not infer a beat across rests, lost frames or a hidden hand', () => {
    const two = film(three.slice(0, 2), 1200, 60);
    for (const frames of [
      film([[250, 'left'], [2000, 'left']], 2300),
      two.filter((f) => Math.abs(f.t - 500) > 90),
      two.map((f) => f.t === 500 ? { ...f, hidden: [J.rightWrist] } : f),
      two.map((f) => f.t === 500 ? { ...f, joints: Array(99).fill(0) } : f),
      two.map((f) => f.t === 500 ? { ...f, joints: [] } : f),
    ]) {
      expect(pound.find(frames).map((p) => p.values.rhythm)).toEqual([null, null]);
    }
  });

  it.each([NaN, Infinity, 475, 1000 * 29 / 60])('does not bridge a broken frame time of %s', (badTime) => {
    const frames = film(three, 1500, 60);
    frames[30].t = badTime;
    const attempts = pound.find(frames);
    expect(attempts.map((p) => p.values.rhythm)).toEqual([null, 120, 120]);
    expect(attempts.map((p) => p.values.variation)).toEqual([null, null, null]);
  });

  it('keeps pushes on both sides of a camera clock reset', () => {
    const attempts = pound.find([...film([[250, 'left']], 500, 60), ...film([[250, 'left']], 500, 60)]);
    expect(attempts.map((p) => p.values.rhythm)).toEqual([null, null]);
  });

  it('needs both hands visible for timing across a change of hand', () => {
    for (const joint of [J.leftWrist, J.rightWrist, J.leftHip]) {
      const frames = film([[250, 'left'], [750, 'right'], [1250, 'left']], 1500, 60);
      frames[30].joints[3 * joint + 2] = NaN;
      const attempts = pound.find(frames);
      expect(attempts.map((p) => p.values.rhythm)).toEqual([null, 120, 120]);
      expect(attempts.map((p) => p.values.variation)).toEqual([null, null, null]);
    }
  });

  it('starts a new beat after the camera returns and never invents a change in rhythm', () => {
    const frames = film([...three, [1750, 'right']], 2000, 60).filter((f) => Math.abs(f.t - 1000) > 85);
    const attempts = pound.find(frames);
    expect(attempts.map((p) => p.values.rhythm)).toEqual([120, 120, 120, 120]);
    expect(attempts.map((p) => p.values.variation)).toEqual([null, null, null, null]);
  });

  it.each([NaN, Infinity, -Infinity])('leaves non-finite coordinates (%s) ungraded', (invalid) => {
    const frames = film(three);
    for (const f of frames) {
      for (const id of [J.leftAnkle, J.rightKnee, J.rightEar, J.leftShoulder]) f.joints[3 * id] = invalid;
    }
    const values = pound.find(frames).map((p) => p.values);
    expect(values).toHaveLength(3);
    for (const v of values) expect(v).toMatchObject({ kneeBend: null, lean: null, faceDown: null });
    // JSON turns non-finite numbers into null. Arithmetic would coerce null to 0.
    const restored = pound.find(JSON.parse(JSON.stringify(frames)));
    expect(restored.map((p) => p.values)).toEqual(values);
  });

  it('rejects wrist jitter, a lone tracker spike, an overhead wave and a whole-body dip', () => {
    const noise = film([], 2000, 30, 0.02);
    expect(pound.find(noise)).toEqual([]);
    noise[16].joints[J.rightWrist * 3 + 1] -= 0.55;
    expect(pound.find(noise)).toEqual([]);
    const overhead = film(three);
    for (const f of overhead) f.joints[J.rightWrist * 3 + 1] += 0.6;
    expect(pound.find(overhead)).toEqual([]);
    const bob = film([]);
    for (const f of bob) for (let y = 1; y < f.joints.length; y += 3) f.joints[y] += 0.2 * Math.cos(f.t / 80);
    expect(pound.find(bob)).toEqual([]);
    for (const f of bob) f.joints[J.rightWrist * 3 + 1] = 0.85;
    expect(pound.find(bob)).toEqual([]);
  });

  it('leaves out angles the picture could not show, even with plausible guessed joints', () => {
    const frames = film(three);
    for (const f of frames) f.hidden = [J.leftKnee, J.rightAnkle, J.leftEar, J.rightShoulder];
    expect(pound.find(frames)[0].values).toMatchObject({ kneeBend: null, lean: null, faceDown: null });
    for (const f of frames) { f.hidden = [J.leftKnee]; f.joints[J.nose * 3 + 2] = 0; }
    const v = pound.find(frames)[0].values;
    expect(v.faceDown).toBeNull();
    expect(v.kneeBend).toBeCloseTo(126.87, 1);
    for (const f of frames) f.joints[J.rightHip * 3 + 1] = NaN;
    expect(pound.find(frames)).toEqual([]);
  });
});
