import { describe, expect, it } from 'vitest';
import { FAKE_JUMPS } from '../src/fixtures';
import type { JumpClip } from '../src/contract';
import { better, centre, instant, joint, kneeAngle, sample, says, steady } from '../src/cloud/marks-body';
import { eyes, glide, score, type Times } from '../src/cloud/marks-time';
import { madeUpJump } from '../src/cloud/moves';
import { J } from '../src/types';

const broad = madeUpJump('broadjump', FAKE_JUMPS[0]), high = madeUpJump('highjump', FAKE_JUMPS[0]);
const times = (c: JumpClip, fix: number | null): Times => ({ first: c.frames[0].t, last: c.frames[c.frames.length - 1].t, takeoff: c.takeoff, top: c.top, land: c.land, high: c.exercise === 'highjump', fix });
/** A short film that starts just before take-off and stops just after landing, on a page clock that has run for hours. */
const short: Times = { first: 9e6, last: 9e6 + 276 + 396 + 90, takeoff: 9e6 + 276, top: 9e6 + 470, land: 9e6 + 672, high: false, fix: 9e6 + 40 };
const CASES: [string, Times][] = [['broad with a fix', times(broad, 1000)], ['broad', times(broad, null)], ['high with a fix', times(high, 800)], ['high', times(high, null)], ['short', short]];

describe('the clock of the analysis', () => {
  for (const [name, t] of CASES) it(`${name}: never skips, stays in the clip, and is short`, () => {
    const p = score(t);
    let speed = 0;
    for (let s = 0; s < p.long; s += 1 / 60) {
      const step = p.clip(s + 1 / 60) - p.clip(s);
      expect(p.clip(s)).toBeGreaterThanOrEqual(t.first - 0.001); expect(p.clip(s)).toBeLessThanOrEqual(t.last + 0.001);
      if (s > 0) expect(Math.abs(step - speed)).toBeLessThan(6);
      expect(Math.abs(step)).toBeLessThan(75);
      speed = step;
    }
    expect(p.long).toBeGreaterThan(4.5); expect(p.long).toBeLessThan(11);
  });

  it('plays once at real speed, then slower round take-off and landing', () => {
    const p = score(times(broad, 1000)), at = (s: number) => (p.clip(s + 0.01) - p.clip(s)) / 10;
    expect(at(0.5)).toBeCloseTo(1, 2);
    expect(at(p.beat.takeoff!)).toBeLessThan(0.25); expect(at(p.beat.landing!)).toBeLessThan(0.25);
    expect(p.clip(p.beat.takeoff!)).toBeCloseTo(broad.takeoff, -1); expect(p.clip(p.beat.landing!)).toBeCloseTo(broad.land, -1);
  });

  it('keeps the moments in order', () => {
    for (const [, t] of CASES) { const b = score(t).beat, list = (['real', 'takeoff', 'top', 'landing', 'number', 'fix', 'done'] as const).filter((k) => b[k] !== undefined && !(t.high && k === 'landing')).map((k) => b[k]!); expect([...list].sort((a, b) => a - b)).toEqual(list); }
  });

  it('a fix that comes late starts from the picture that is there now, film and camera', () => {
    for (const c of [broad, high]) for (const now of [c === broad ? 6.8 : 5, 8, 20]) {
      const old = score(times(c, null)), p = score(times(c, c === broad ? 1000 : 800), now), v = { high: c === high, far: c === high ? 0.44 : 2.06, reach: 2.4 };
      expect(p.clip(now)).toBeCloseTo(old.clip(now), 0);
      expect(p.beat.close).toBeGreaterThan(now - 0.02);
      const a = glide(eyes(old.beat, { ...v, fix: null }), now), b = glide(eyes(p.beat, { ...v, fix: { tall: 1.8, from: -1.2, to: 2.4 } }), now);
      for (const k of ['x', 'y', 'z', 'yaw', 'rise', 'tall', 'wide'] as const) expect(b[k], `${c.exercise} ${now} ${k}`).toBeCloseTo(a[k], 1);
    }
  });
});

it('the camera stays in the gym and above the floor', () => {
  for (const [name, t] of CASES) for (const far of t.high ? [0.12, 0.44, 0.8] : [0.6, 1.4, 2.1, 3.1]) {
    const p = score(t), keys = eyes(p.beat, { high: t.high, far, reach: 2.4, fix: t.fix === null ? null : { tall: 1.8, from: -0.8, to: far + 0.3 } });
    for (let i = 1; i < keys.length; i++) expect(keys[i].s, name).toBeGreaterThan(keys[i - 1].s);
    for (let s = 0; s <= p.long; s += 0.05) {
      const e = glide(keys, s), full = Math.max(e.tall, e.wide / 1.6) / 2 / Math.tan(Math.PI / 12), d = Math.min(full, (7.8 - e.x) / Math.max(0.01, Math.sin(e.yaw)), 7 / Math.max(0.01, Math.cos(e.yaw))), flat = Math.cos(e.rise) * d;
      const x = e.x + Math.sin(e.yaw) * flat, z = e.z + Math.cos(e.yaw) * flat;
      expect(x).toBeGreaterThan(-4.8); expect(x).toBeLessThan(7.81); expect(z).toBeLessThan(7.01); expect(z).toBeGreaterThan(0.8);
    }
  }
});

describe('the body', () => {
  it('starts at the line and lands where the number says, whichever way it ran', () => {
    const turned: JumpClip = { ...broad, frames: broad.frames.map((f) => ({ ...f, joints: f.joints.map((v, i) => (i % 3 === 0 ? 4 - v : i % 3 === 2 ? 0.7 - v : v)) })) };
    for (const c of [broad, turned]) {
      const { frames } = steady(c, 2.0), off = sample(frames, c.takeoff - 120), down = sample(frames, c.land + 60);
      expect(Math.max(joint(off, J.leftFoot)[0], joint(off, J.rightFoot)[0])).toBeCloseTo(0, 2);
      expect(Math.min(joint(down, J.leftHeel)[0], joint(down, J.rightHeel)[0])).toBeCloseTo(2.0, 1);
    }
  });

  it('leaves out broken tracking before the jump, and keeps every frame of a good one', () => {
    let seed = 7; const any = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (const c of [broad, high]) {
      expect(steady(c, null).frames.length).toBe(c.frames.length);
      // He lies on the floor and shakes until 550 ms before take-off, as in a real film of ours.
      const bad: JumpClip = { ...c, frames: c.frames.map((f) => (f.t < c.takeoff - 550 ? { ...f, joints: f.joints.map((v, i) => (i % 3 === 1 ? 0.1 * v : v) + 0.3 * (any() - 0.5)) } : f)) };
      const { frames } = steady(bad, null), dip = sample(frames, instant(bad, frames, 'lowAngle'));
      expect(frames[0].t).toBeGreaterThan(c.takeoff - 600); expect(frames[0].t).toBeLessThan(c.takeoff - 240);
      expect(joint(dip, J.nose)[1]).toBeGreaterThan(0.7);
    }
  });

  it('the words say which way the angle has to go, as the glass body moves', () => {
    const f = sample(steady(broad, 2.0).frames, instant(broad, steady(broad, 2.0).frames, 'lowAngle')), hips = (q: typeof f) => joint(q, J.leftHip)[1], down = { metric: 'lowAngle', is: 118, want: 92 } as const, up = { metric: 'lowAngle', is: 80, want: 95 } as const;
    expect(says(down, 26)).toBe('26° deeper'); expect(hips(better(f, down, 1))).toBeLessThan(hips(f));
    expect(says(up, 15)).toBe('15° less deep'); expect(hips(better(f, up, 1))).toBeGreaterThan(hips(f));
    expect(says({ metric: 'armSwing', is: 31, want: 45 }, 14)).toBe('14° further back'); expect(says({ metric: 'extendAngle', is: 151, want: 160 }, 9)).toBe('9° straighter'); expect(says({ metric: 'landAngle', is: 128, want: 115 }, 13)).toBe('13° deeper');
  });

  it('a high jump filmed from any side faces the same way, and left stays left', () => {
    for (const a of [0, 1, Math.PI / 2, 2.5, Math.PI, -1.8]) {
      const c = Math.cos(a), s = Math.sin(a), frames = steady({ ...high, frames: high.frames.map((f) => { const j = [...f.joints]; for (let i = 0; i < 99; i += 3) { j[i] = f.joints[i] * c - f.joints[i + 2] * s; j[i + 2] = f.joints[i] * s + f.joints[i + 2] * c; } return { ...f, joints: j }; }) }, null).frames, straight = steady(high, null).frames;
      const f = sample(frames, high.takeoff), g = sample(straight, high.takeoff);
      for (const i of [J.leftFoot, J.rightWrist, J.nose]) joint(f, i).forEach((v, k) => expect(v).toBeCloseTo(joint(g, i)[k], 3));
    }
  });

  it('a high jump never hangs under its bar', () => { const s = steady(high, 0.5); expect(Math.min(...[J.leftFoot, J.rightFoot, J.leftHeel, J.rightHeel].map((i) => sample(s.frames, high.top).joints[i * 3 + 1]))).toBeGreaterThan(0.49); });

  it('the better version changes the angle by what it says, keeps its bones and leaves its feet', () => {
    const { frames } = steady(broad, null), bones = [[J.leftHip, J.leftKnee], [J.leftKnee, J.leftAnkle], [J.leftShoulder, J.leftElbow], [J.leftHip, J.leftShoulder], [J.rightElbow, J.rightWrist]];
    const long = (f: Parameters<typeof joint>[0], a: number, b: number) => Math.hypot(...joint(f, a).map((v, i) => v - joint(f, b)[i]));
    for (const metric of ['lowAngle', 'landAngle', 'extendAngle', 'armSwing'] as const) {
      const f = sample(frames, instant(broad, frames, metric)), g = better(f, { metric, is: 100, want: metric === 'extendAngle' ? 112 : metric === 'armSwing' ? 125 : 84 }, 1);
      for (const [a, b] of bones) expect(long(g, a, b), `${metric} ${a}-${b}`).toBeCloseTo(long(f, a, b), 2);
      for (const i of [J.leftAnkle, J.rightAnkle, J.leftHeel, J.rightHeel, J.leftFoot, J.rightFoot]) expect(joint(g, i)).toEqual(joint(f, i));
      if (metric !== 'armSwing') expect(kneeAngle(g, true) - kneeAngle(f, true)).toBeCloseTo(metric === 'extendAngle' ? 12 : -16, 0);
      if (metric === 'lowAngle') expect(centre(g)[0]).toBeCloseTo(centre(f)[0], 1);
    }
  });
});
