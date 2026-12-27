import { expect, it } from 'vitest';
import { teacherPose } from '../src/cloud/teacher';
import { move } from '../src/cloud/moves';
import { jointAngle } from '../src/analysis';
import { J } from '../src/types';

it.each(['pushup','squat'] as const)('matches the %s phase without changing the tracked picture', id => {
  const top = move(id, 0), low = move(id, id === 'pushup' ? 1100 : 1300);
  const copy = [...low.joints];
  const coachTop = teacherPose(id, top)!, coachLow = teacherPose(id, low)!;
  const [start, bend, end] = id === 'pushup'
    ? [J.leftShoulder, J.leftElbow, J.leftWrist] : [J.leftHip, J.leftKnee, J.leftAnkle];
  expect(jointAngle(coachTop,start,bend,end)).toBeGreaterThan(155);
  expect(jointAngle(coachLow,start,bend,end)).toBeLessThan(100);
  expect(teacherPose(id, low)).toBe(coachLow);
  expect(low.joints).toEqual(copy);
  expect(coachLow).not.toBe(low);
});

it('does not turn lost joints into a full bend', () => {
  const blank = { t: 0, footHeight: 0, joints: Array(99).fill(0) };
  expect(teacherPose('pushup', blank)).toBeNull();
  expect(teacherPose('squat', { ...blank, joints: Array(99).fill(NaN) })).toBeNull();
});
