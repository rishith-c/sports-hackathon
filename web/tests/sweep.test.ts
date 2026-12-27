import { expect, it } from 'vitest';
import { FAKE_JUMPS } from '../src/fixtures';
import { madeUpJump } from '../src/cloud/moves';
import { clock, LONG, looks, SHORT, Sweep, words } from '../src/cloud/sweep';
import { fitEye, moment, onto, project, type Eye } from '../src/cloud/sweep-camera';
import type { PoseFrame } from '../src/types';

const ASPECT = 16 / 9, jump = madeUpJump('broadjump', FAKE_JUMPS[0]);
/** The made-up jump as a phone at this place would film it. The noise is in picture heights. */
function filmed(eye: Eye, noise = 0): PoseFrame[] {
  let seed = 5; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2 * noise;
  return jump.frames.map((f) => ({ ...f, picture: Array.from({ length: 33 }, (_, i) => { const [x, y] = project(eye, [f.joints[i * 3], f.joints[i * 3 + 1], f.joints[i * 3 + 2]]); return [x + rnd(), y + rnd(), 1]; }).flat() }));
}
const eye: Eye = { at: [1, 1.15, 4.4], yaw: 0.12, pitch: -0.05, roll: 0.01, lens: 1.5, aspect: ASPECT };
const miss = (e: Eye, f: PoseFrame) => Math.max(...Array.from({ length: 33 }, (_, i) => { const [x, y] = project(e, [f.joints[i * 3], f.joints[i * 3 + 1], f.joints[i * 3 + 2]]); return Math.hypot(x - f.picture![i * 3], y - f.picture![i * 3 + 1]); }));

it('finds where the phone stood, also with a trembling tracker', () => {
  const clean = fitEye(filmed(eye), ASPECT)!, rough = fitEye(filmed(eye, 0.008), ASPECT)!;
  expect(clean.miss).toBeLessThan(0.002);
  expect(rough.miss).toBeLessThan(0.009);
  expect(Math.hypot(...rough.eye.at.map((v, i) => v - eye.at[i]))).toBeLessThan(0.6);
});

it('lays every joint over its point in the film', () => {
  const frames = filmed(eye, 0.01), { eye: found } = fitEye(frames, ASPECT)!;
  for (const f of frames) expect(miss(found, onto(found, f))).toBeLessThan(1e-9);
});

it('says nothing without tracked points', () => { expect(fitEye(jump.frames, ASPECT)).toBeNull(); });

it('goes through the frames in a curve and stops at both ends', () => {
  const [a, b] = [jump.frames[10], jump.frames.at(-1)!], m = moment(jump.frames, a.t);
  expect(Math.max(...m.joints.map((v, i) => Math.abs(v - a.joints[i])))).toBeLessThan(0.01);
  expect(moment(jump.frames, b.t + 5000).t).toBe(b.t);
});

it('never stands still or goes back, and lands when it should', () => {
  for (const long of [false, true]) {
    const t = clock(jump, long), end = (long ? LONG : SHORT).end;
    for (let s = 0.02; s < end; s += 0.02) expect(t(s)).toBeGreaterThan(t(s - 0.02));
    const down = (long ? LONG : SHORT).lines.find((l) => l.to === (long ? 'gym' : 'mark'))!.at;
    expect(t(down)).toBeLessThanOrEqual(jump.land + 1); expect(t(down + 0.8)).toBeGreaterThan(jump.land);
  }
});

it('runs one line at a time, from left to right, with a clean picture between two', () => {
  for (const p of [SHORT, LONG]) {
    p.lines.forEach((l, i) => { expect(looks(p, l.at)).toMatchObject({ now: l.to, line: 0 }); expect(looks(p, l.at + p.line + 0.01).line).toBeNull(); if (i) expect(l.at - p.lines[i - 1].at - p.line).toBeGreaterThan(0.75); });
    expect(looks(p, 0)).toMatchObject({ now: 'film', line: null });
  }
});

it('shows only a distance that was measured', () => { expect(words('mark', null)).toBe('Your jump'); expect(words('mark', 211.6)).toBe('212 cm'); });

it('can be made from a jump in either direction', () => {
  const frames = filmed(eye), o = { exercise: 'broadjump' as const, takeoff: jump.takeoff, top: jump.top, land: jump.land, aspect: ASPECT, cm: 200, pictures: [] };
  const back = frames.map((f) => ({ ...f, joints: f.joints.map((v, i) => (i % 3 ? v : -v)), picture: f.picture!.map((v, i) => (i % 3 ? v : ASPECT - v)) }));
  for (const f of [frames, back]) expect(new Sweep({ ...o, frames: f }).fit!.miss).toBeLessThan(0.004);
});
