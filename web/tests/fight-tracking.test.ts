import { expect, it, vi } from 'vitest';
import { Athlete, KEY } from '../../mobile/src/flow/athlete';
import { FightInput } from '../src/fight/input';
import { Hitter } from '../src/madeup-hits';
import { J, type PoseFrame } from '../src/types';

const stand = new Athlete('squat', 0, KEY.stand);
function player(position = 0.4, scale = 1) {
  const swing = vi.fn(() => true), dodge = vi.fn(() => true), guard = vi.fn();
  const input = new FightInput(), h = new Hitter('punch');
  input.begin({ swing, dodge, guard, sure: () => true, walk() {} });
  input.counts = true;
  const frame = (t: number, lean = 0): PoseFrame => {
    const raw = h.on({ ...stand.body(t).frame, t });
    const picture = Array.from({ length: 33 }, (_, i) => [
      position + scale * (i === J.leftShoulder ? 0.1 : i === J.rightShoulder ? -0.1 : i === J.nose ? lean : 0),
      0.4, i < J.leftHip ? 0.98 : 0.1,
    ]).flat();
    return { ...raw, picture, joints: raw.joints.map((v) => v * scale) };
  };
  return { input, swing, guard, dodge, frame, h };
}

it.each([10, 12, 15, 18, 24, 30, 60])('reads two real-time arm paths at %i frames a second', (fps) => {
  const { input, swing, h, frame } = player();
  h.hit(1000, { punch: 'jab', speed: 850 }).hit(2000, { punch: 'cross', speed: 850 });
  for (let t = 0; t < 3200; t += 1000 / fps) input.body(frame(t));
  expect(swing.mock.calls.map((args: unknown[]) => args[0])).toEqual(['left', 'right']);
  expect(input.measured).toMatchObject({ by: 'camera', punches: 2 });
});

it('keeps two scales, guards and stances independent and resets after losing either body', () => {
  const a = player(0.4, 0.72), b = player(1.4, 1.15);
  for (let t = 0; t < 1000; t += 50) {
    a.input.body(a.frame(t, t > 650 ? 0.13 : 0));
    b.input.body(b.frame(t, t === 750 ? 0.16 : 0));
  }
  expect(a.input.tracking).toMatchObject({ ready: true, guarding: true });
  expect(b.input.tracking).toMatchObject({ ready: true, guarding: true });
  expect(a.dodge).toHaveBeenCalledExactlyOnceWith(-1);
  expect(b.dodge).not.toHaveBeenCalled();
  a.input.body(null);
  expect(a.input.tracking).toMatchObject({ ready: false, guarding: false, seen: false });
  expect(b.input.tracking.guarding).toBe(true);
  for (let t = 1300; t < 2000; t += 50) a.input.body(a.frame(t, -0.15));
  expect(a.dodge).toHaveBeenCalledTimes(1);
  b.input.tick(2100);
  expect(b.input.tracking.seen).toBe(false);
});

it('ignores an unobserved player, a lost wrist and a one-frame arm jump', () => {
  const { input, frame, swing, h } = player();
  h.hit(1300, { punch: 'jab' });
  for (let t = 0; t < 2500; t += 33) {
    const f = frame(t);
    if (t > 1200) f.picture![J.leftWrist * 3 + 2] = 0;
    if (t === 660) f.joints[J.leftWrist * 3] += 0.62;
    input.body(f);
  }
  expect(input.tracking.ready).toBe(false);
  expect(input.measured.punches).toBe(0);
  expect(swing).not.toHaveBeenCalled();
});

it('handles uneven sampling and isolated lost frames without duplicating the return stroke', () => {
  const { input, frame, swing, h } = player();
  h.hit(1050, { speed: 750 }).hit(2060, { punch: 'cross', speed: 800 });
  const gaps = [33, 42, 69, 75, 44, 35, 52, 55];
  for (let i = 0, t = 0; t < 3300; t += gaps[i++ % gaps.length]) {
    input.body(t > 1550 && t < 1640 ? null : frame(t));
    input.tick(t);
  }
  expect(swing).toHaveBeenCalledTimes(2);
  expect(input.measured.punches).toBe(2);
});
