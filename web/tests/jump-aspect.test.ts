import { expect, it } from 'vitest';
import { Athlete } from '../../mobile/src/flow/athlete';
import { pictureJump, viewOf, wholeSeen } from '../src/jump';
import { J, type PoseFrame } from '../src/types';
import { dice } from './flow-noise';
import { randomPlan } from './jump.study';
import { webFilm } from './web-camera';

function reframe(f: PoseFrame, aspect: number) {
  return { ...f, pictureAspect: aspect, picture: f.picture!.map((v,i) => i % 3 ? v : v + (aspect - 16 / 9) / 2) };
}

it.each([16 / 9, 4 / 3, 9 / 16])('reads the real right edge and line of sight at aspect %f', aspect => {
  const joints = Array(99).fill(0), picture = Array(99).fill(.5);
  for (const i of [J.leftHip, J.leftShoulder]) joints[3*i+2] = .17;
  for (let i = 0; i < 33; i++) { picture[3*i] = aspect/2; picture[3*i+2] = .94; }
  const f = { t: 10, joints, picture, pictureAspect: aspect, footHeight: 0 };
  expect(viewOf([f]).turned).toBeCloseTo(0);
  expect(wholeSeen(f)).toBe(true);
  for (const i of [J.leftAnkle,J.rightAnkle]) picture[3*i] = aspect + .01;
  expect(wholeSeen(f)).toBe(false);
});

it('keeps a jump estimate stable when the same footage is cropped to a different aspect', () => {
  const d = dice(100);
  const body = new Athlete('broadjump', 0).to(null, 2200).jump(randomPlan('broadjump', d)).to(null, 1200);
  const frames = webFilm(body, body.end, { fps: 30, jitter: 0.01, drop: 0, strict: true }, d);
  const air = frames.filter(f => f.footHeight > .07);
  const estimate = (frames: PoseFrame[]) => pictureJump(frames, air[0].t, air.at(-1)!.t)!;
  const base = estimate(frames);
  expect(base.length).toBeGreaterThan(0);
  const cropped = frames.map(f => reframe(f, 4 / 3));
  expect(estimate(cropped).length).toBeCloseTo(base.length, 6);
  expect(viewOf(cropped).turned).toBeCloseTo(viewOf(frames).turned, 6);
});
