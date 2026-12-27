import { describe, expect, it } from 'vitest';
import { DEMOS, filmOf } from '../src/arena/demos';
import { distanceStat, distanceValue } from '../src/form/distance';
import { SKILLS } from '../src/form/skills';
import type { Attempt, Picture } from '../src/form/types';
import { END, START, shotFrame } from '../src/game/shot';
import { J } from '../src/types';

function sample(skill = 'shot'): Attempt {
  const frames: Picture[] = [0, 0, 0, .2, .4, .4, .4, .2, 0, 0].map((dy, i) => {
    const joints = new Array<number>(99).fill(0);
    joints[3 * J.rightShoulder + 1] = 1.3;
    joints[3 * J.rightWrist + 1] = 1.3 + dy;
    joints[3 * J.rightHip + 1] = 0.85;
    return { joints, t: i * 40, footHeight: 0 };
  });
  return { skill, side: 'right', frames, moments: [], values: {} };
}

describe('estimated landmark ranges', () => {
  it.each(SKILLS.map(s => [s.id, s] as const))('gives %s a descriptive, ungraded distance on demo frames', (id, skill) => {
    const demo = id === 'shot' ? { long: END - START, pose: (t: number) => shotFrame('klay', START + t).pose } : DEMOS[id];
    const frames = filmOf(demo, 2, !/^(Face|Stand at an angle)/.test(skill.setup));
    const [attempt] = skill.find(frames, { height: 178 });
    expect(attempt).toBeDefined();
    const stat = distanceStat(id);
    expect(stat).toMatchObject({ id: 'bodyRange', unit: 'cm', points: 0 });
    expect(stat.label).toMatch(/est\./);
    expect(stat.label).not.toMatch(/ball|distance|body movement/i);
    const before = { ...attempt.values }, cm = distanceValue(attempt);
    expect(cm).not.toBeNull();
    expect(cm!).toBeGreaterThanOrEqual(skill.noun[0] === 'hold' ? 0 : 1);
    expect(cm!).toBeLessThan(220);
    expect(attempt.values).toEqual(before);
  });

  it('uses the working arm and ignores a jump, one bad frame and hidden unrelated joints', () => {
    const a = sample();
    expect(distanceValue(a)).toBe(40);
    a.frames.forEach((f: Picture, i) => {
      f.joints[3 * J.rightShoulder + 1] += i * .06;
      f.joints[3 * J.rightWrist + 1] += i * .06;
      f.hidden = [J.leftWrist, J.leftAnkle];
    });
    a.frames[5].joints[3 * J.rightWrist + 1] += 1.6;
    expect(distanceValue(a)).toBe(40);
  });

  it('distinguishes a still hold from missing data', () => {
    const a = sample('plank');
    expect(distanceValue(a)).toBe(0);
    for (const f of a.frames) f.joints.fill(0);
    expect(distanceValue(a)).toBeNull();
  });

  it('rejects hidden, low confidence, incomplete, stale and malformed measurements', () => {
    const a = sample(), frame: Picture = a.frames[4];
    frame.hidden = [J.rightShoulder];
    expect(distanceValue(a)).toBeNull();
    frame.hidden = [];
    frame.picture = new Array(99).fill(.2);
    expect(distanceValue(a)).toBeNull();
    delete frame.picture;
    frame.t += 240;
    expect(distanceValue(a)).toBeNull();
    frame.t = a.frames[3].t;
    expect(distanceValue(a)).toBeNull();
    frame.t = 160;
    frame.joints[3 * J.rightWrist + 1] = NaN;
    expect(distanceValue(a)).toBeNull();
    expect(distanceValue({ ...sample(), frames: [] })).toBeNull();
    expect(distanceValue({ ...sample(), frames: sample().frames.slice(0, 4) })).toBeNull();
    expect(distanceValue(sample('unknown'))).toBeNull();
    expect(distanceValue(sample('toString'))).toBeNull();
  });

  it('only measures the dip before launch and leaves flight values alone', () => {
    const a = sample('broadjump');
    a.values = { height: 34, distance: 180 };
    expect(distanceValue(a)).toBeNull();
    a.moments = [{ label: 'Dip', t: 200 }];
    a.frames.forEach((f, i) => { f.joints[3 * J.rightHip + 1] = i < 3 ? .85 : i < 7 ? .6 : 1.5; });
    expect(distanceValue(a)).toBe(25);
    expect(a.values).toEqual({ height: 34, distance: 180 });
  });
});
