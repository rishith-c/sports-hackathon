import { describe, expect, it } from 'vitest';
import { DEMOS, filmOf } from '../src/arena/demos';
import { findJumps, findShots, findThrows } from '../src/form/find';
import { gradeSet } from '../src/form/grade';
import type { Attempt, Stat } from '../src/form/types';
import { END, START, shotFrame } from '../src/game/shot';
import { J, type PoseFrame } from '../src/types';

const feet = [J.leftAnkle, J.rightAnkle, J.leftHeel, J.rightHeel, J.leftFoot, J.rightFoot];
const cropped = (f: PoseFrame) => ({ ...f, hidden: feet });
const shots = () => filmOf({ long: END - START, pose: t => shotFrame('klay', START + t).pose }, 1, true);

describe('measurements in cropped clips', () => {
  it('keeps the throwing arm but removes a stride and step the camera missed', () => {
    const frames = filmOf(DEMOS.throw, 2, true);
    const [full] = findThrows(frames), [cut] = findThrows(frames.map(cropped));
    expect(full.values.stride).toBeGreaterThan(0);
    expect(cut.values.stride).toBeNull();
    expect(cut.moments.map(m => m.label)).not.toContain('Step');
    expect(cut.values.reach).toBeGreaterThan(120);
    expect(cut.values.handSpeed).toBe(full.values.handSpeed);
  });

  it('does not invent the ground when the feet only appear mid-shot', () => {
    const frames = shots(), [full] = findShots(frames);
    const release = full.moments.find(m => m.label === 'Release')!.t;
    const [cut] = findShots(frames.map(f => f.t < release - 300 ? cropped(f) : f));
    expect(full.values.jump).toBeGreaterThan(0);
    expect(cut.values.jump).toBeNull();
    expect(cut.values.releaseElbow).toBe(full.values.releaseElbow);
    expect(cut.moments.map(m => m.label)).not.toContain('Landing');
  });

  it.each(['broadjump', 'highjump'] as const)('separates visible take-off from an unseen landing for %s', kind => {
    const frames = filmOf(DEMOS[kind], 2, true);
    const [full] = findJumps(frames, kind, { height: 178 });
    const land = full.moments.find(m => m.label === 'Landing')!.t;
    const [cut, later] = findJumps(frames.map(f => f.t > land - 70 && f.t < land + 310 ? cropped(f) : f), kind, { height: 178 });
    expect(full.values.height).toBeGreaterThan(3);
    expect(full.values.landing).toBeGreaterThan(30);
    expect(cut.values).toMatchObject({ height: null, landing: null, distance: null, legs: full.values.legs, dip: full.values.dip });
    expect(cut.moments.map(m => m.label)).not.toContain('Landing');
    expect(later.values.height).toBeGreaterThan(3);
  });

  it('leaves only visible arm work when the legs are off screen', () => {
    const [cut] = findJumps(filmOf(DEMOS.broadjump, 1, true).map(cropped), 'broadjump', { height: 178 });
    expect(cut.values).toMatchObject({ dip: null, legs: null, height: null, distance: null, landing: null });
    expect(cut.values.arms).toBeGreaterThan(0);
  });
});

describe('the fix describes one direction of error', () => {
  const stat: Stat = {
    id: 'angle', label: 'Angle', good: [90, 130], unit: '°', points: 100,
    low: { cue: 'Open', title: 'Open', how: [] }, high: { cue: 'Bend', title: 'Bend', how: [] },
  };
  const attempt = (angle: number | null): Attempt => ({ skill: 'test', side: 'left', frames: [], moments: [], values: { angle } });
  const assess = (...angles: (number | null)[]) => gradeSet(angles.map(attempt), [stat], [stat]);
  it('chooses the side that lost most even when the median is good', () => {
    expect(assess(60, 135, null).fix).toMatchObject({ cue: 'Open', fact: 'Angle: 60° in 1 of 2. Good is 90° to 130°.' });
    expect(assess(88, 87, 110, 160).fix).toMatchObject({ cue: 'Bend', fact: 'Angle: 160° in 1 of 4. Good is 90° to 130°.' });
  });
  it('counts only readings supporting the selected fix, excluding missing values', () => {
    expect(assess(65, 70, null, 111, 135).fix?.fact).toBe('Angle: 68° in 2 of 4. Good is 90° to 130°.');
    expect(assess(90, 130, null).fix).toBeNull();
    expect(assess(89.9).fix?.fact).toContain('under 90°');
  });
});
