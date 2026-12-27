import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { Exercise, HeadSample, Rep } from '../src/contract';
import { PRACTICE_HEAD, PUSHUP, SQUAT, practiceFrame, pushupFrame, pushupHead, repLength, squatFrame, squatHead, type PracticeRep } from '../src/practice';
import { RepCounter } from '../src/reps';
import { J, type PoseFrame } from '../src/types';

vi.mock('@mediapipe/tasks-vision', () => ({}));

/** Repeatable noise, about normal, with a standard deviation of 0.7. */
function noise(seed: number) {
  let s = seed;
  const next = () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
  return () => next() + next() + next() + next() + next() + next() - 3 + (next() - 0.5) * 0.1;
}
const shaky = (f: PoseFrame, metres: number, n: () => number): PoseFrame => ({ ...f, joints: f.joints.map((v) => v + metres * n()) });

interface Run { frames?: (t: number) => PoseFrame | null; head?: (t: number) => HeadSample | null; until: number; fps?: number }
/** Plays camera frames and AirPods readings in time order, the way the app gets them. */
function play(exercise: Exercise, { frames, head, until, fps = 30 }: Run): Rep[] {
  const c = new RepCounter(exercise), reps: Rep[] = [];
  let nextFrame = 0, nextHead = 0;
  for (let t = 0; t <= until; t++) {
    if (head && t >= nextHead) { const s = head(t); if (s) c.pushHead(s); nextHead += 40; }
    if (t >= nextFrame) {
      const f = frames?.(t) ?? null;
      const r = f ? c.push(f) : c.poll(t);
      if (r) reps.push(r);
      nextFrame += 1000 / fps;
    }
  }
  return reps;
}
/** The part of a cosine move that is faster than a tenth of its top speed. */
const MOVING = 1 - (2 * Math.asin(0.1)) / Math.PI;

describe('reps from the camera', () => {
  for (const [exercise, frame, r] of [['pushup', pushupFrame, PUSHUP], ['squat', squatFrame, SQUAT]] as const) {
    it(`counts ten ${exercise}s and measures depth and speed, with shaky joints`, () => {
      const n = noise(7);
      const reps = play(exercise, { frames: (t) => shaky(frame(t), 0.006, n), until: 10 * repLength(r) + 500 });
      expect(reps.map((x) => x.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
      reps.forEach((x, i) => {
        const start = i * repLength(r) + r.restMs;
        expect(Math.abs(x.lowAngle! - r.low)).toBeLessThan(4);
        expect(Math.abs(x.downMs! - r.downMs * MOVING)).toBeLessThan(120);
        expect(Math.abs(x.upMs! - r.upMs * MOVING)).toBeLessThan(120);
        expect(Math.abs(x.start - start)).toBeLessThan(150);
        expect(Math.abs(x.bottom - (start + r.downMs + r.holdMs / 2))).toBeLessThan(200);
        expect(x.seenBy).toBe('camera');
        expect([x.shake, x.headTilt]).toEqual([null, null]);
      });
    });

    it(`tells you about a ${exercise} soon after it ends`, () => {
      const c = new RepCounter(exercise);
      for (let t = 0; t < repLength(r) * 2; t += 33) {
        const rep = c.push(frame(t));
        if (rep) { expect(t - (r.restMs + r.downMs + r.holdMs + r.upMs)).toBeLessThan(150); return; }
      }
      throw new Error('no rep');
    });
  }

  it('counts shallow reps and shows that they are shallow', () => {
    const change = { low: 120 };
    const reps = play('pushup', { frames: (t) => pushupFrame(t, change), until: 5 * repLength(PUSHUP) + 300 });
    expect(reps).toHaveLength(5);
    for (const x of reps) expect(Math.abs(x.lowAngle! - 120)).toBeLessThan(2);
  });

  it('does not count tiny bounces', () => {
    expect(play('pushup', { frames: (t) => pushupFrame(t, { low: 145 }), until: 15000 })).toHaveLength(0);
    expect(play('squat', { frames: (t) => squatFrame(t, { low: 152 }), until: 15000 })).toHaveLength(0);
  });

  it('measures sagging hips', () => {
    for (const sag of [2, 12, 25]) {
      const reps = play('pushup', { frames: (t) => pushupFrame(t, { sag }), until: 3 * repLength(PUSHUP) + 300 });
      expect(reps).toHaveLength(3);
      for (const x of reps) expect(Math.abs(x.lineOff! - sag)).toBeLessThan(1.5);
    }
  });

  it('counts push-ups on the knees and judges the line to the knee', () => {
    const kneeling = (t: number) => {
      const f = pushupFrame(t);
      for (const [knee, ankle, foot] of [[J.leftKnee, J.leftAnkle, J.leftFoot], [J.rightKnee, J.rightAnkle, J.rightFoot]]) {
        for (const i of [ankle, foot]) { f.joints[i * 3] = f.joints[knee * 3] - 0.1; f.joints[i * 3 + 1] = f.joints[knee * 3 + 1] + 0.4; }
      }
      return f;
    };
    const reps = play('pushup', { frames: kneeling, until: 3 * repLength(PUSHUP) + 300 });
    expect(reps).toHaveLength(3);
    for (const x of reps) expect(x.lineOff!).toBeLessThan(8);
  });

  it('leaves long pauses out of the times', () => {
    const slow: Partial<PracticeRep> = { holdMs: 3000, restMs: 5000 };
    const n = noise(3);
    const reps = play('pushup', { frames: (t) => shaky(pushupFrame(t, slow), 0.006, n), until: 3 * repLength({ ...PUSHUP, ...slow }) + 300 });
    expect(reps).toHaveLength(3);
    for (const x of reps) {
      expect(Math.abs(x.downMs! - PUSHUP.downMs * MOVING)).toBeLessThan(150);
      expect(Math.abs(x.upMs! - PUSHUP.upMs * MOVING)).toBeLessThan(150);
    }
  });

  it('keeps up with fast reps and slow ones', () => {
    const fast = { downMs: 350, holdMs: 0, upMs: 300, restMs: 100 };
    expect(play('pushup', { frames: (t) => pushupFrame(t, fast), until: 10 * 750 + 100 })).toHaveLength(10);
    const slow = { downMs: 5000, holdMs: 500, upMs: 3000 };
    const reps = play('squat', { frames: (t) => squatFrame(t, slow), until: 2 * repLength({ ...SQUAT, ...slow }) + 300 });
    expect(reps).toHaveLength(2);
    for (const x of reps) {
      expect(Math.abs(x.downMs! - slow.downMs * MOVING)).toBeLessThan(300);
      expect(Math.abs(x.upMs! - slow.upMs * MOVING)).toBeLessThan(300);
    }
  });

  it('uses only the side it can see', () => {
    const n = noise(5);
    const far = [J.leftElbow, J.leftWrist, J.leftIndex, J.leftKnee, J.leftAnkle];
    const frames = (t: number) => {
      const f = pushupFrame(t);
      for (const i of far) for (let k = 0; k < 3; k++) f.joints[i * 3 + k] += 0.15 * n();
      return f;
    };
    const reps = play('pushup', { frames, until: 5 * repLength(PUSHUP) + 300 });
    expect(reps).toHaveLength(5);
    for (const x of reps) expect(Math.abs(x.lowAngle! - PUSHUP.low)).toBeLessThan(2);
  });

  it('works facing the camera, and at 15 frames a second', () => {
    const turn = (f: PoseFrame): PoseFrame => ({ ...f, joints: f.joints.map((_, i) => (i % 3 === 0 ? -f.joints[i + 2] : i % 3 === 2 ? f.joints[i - 2] : f.joints[i])) });
    expect(play('squat', { frames: (t) => turn(squatFrame(t)), until: 5 * repLength(SQUAT) + 300 })).toHaveLength(5);
    expect(play('pushup', { frames: pushupFrame, until: 5 * repLength(PUSHUP) + 300, fps: 15 })).toHaveLength(5);
  });

  it('does not take one movement for another, or a lifted knee for a squat', () => {
    expect(play('squat', { frames: pushupFrame, until: 15000 })).toHaveLength(0);
    expect(play('pushup', { frames: squatFrame, until: 15000 })).toHaveLength(0);
    const lift = (t: number) => {
      const f = squatFrame(0), up = (1 - Math.cos(t / 250)) / 2;
      f.joints[J.rightKnee * 3] += 0.35 * up; f.joints[J.rightKnee * 3 + 1] += 0.2 * up; f.joints[J.rightAnkle * 3 + 1] += 0.35 * up;
      return f;
    };
    expect(play('squat', { frames: lift, until: 15000 })).toHaveLength(0);
  });

  it('starts again after nobody was in view', () => {
    // Gone from early in the third rep until the bottom of the fifth. Neither can be measured, so neither counts.
    const gap = (t: number) => (t > 2 * repLength(PUSHUP) + 900 && t < 4 * repLength(PUSHUP) + 1750 ? null : pushupFrame(t));
    const reps = play('pushup', { frames: gap, until: 6 * repLength(PUSHUP) + 300 });
    expect(reps.map((x) => Math.floor(x.bottom / repLength(PUSHUP)))).toEqual([0, 1, 5]);
  });
});

describe('reps from the AirPods', () => {
  for (const [exercise, head, r] of [['pushup', pushupHead, PUSHUP], ['squat', squatHead, SQUAT]] as const) {
    it(`counts ${exercise}s with no camera, and says the camera saw nothing`, () => {
      const n = noise(11);
      const reps = play(exercise, { head: (t) => { const s = head(t); return { ...s, up: s.up + 0.01 + 0.01 * n() }; }, until: 10 * repLength(r) + 500 });
      expect(reps).toHaveLength(10);
      for (const x of reps) {
        expect(x).toMatchObject({ seenBy: 'airpods', lowAngle: null, lineOff: null });
        expect(x.shake!).toBeCloseTo(PRACTICE_HEAD.shake, 3);
        expect(Math.abs(x.headTilt! - PRACTICE_HEAD.tilt)).toBeLessThan(1);
        expect(Math.abs(x.downMs! - r.downMs)).toBeLessThan(300);
        expect(Math.abs(x.upMs! - r.upMs)).toBeLessThan(300);
      }
    });
  }

  it('counts quick reps with no rest between them', () => {
    const quick = { downMs: 600, holdMs: 0, upMs: 500, restMs: 0 };
    // The first rep starts the moment the readings do, so it may be lost.
    const reps = play('pushup', { head: (t) => pushupHead(t, quick), until: 12 * 1100 + 500 });
    expect(reps.length).toBeGreaterThanOrEqual(11);
    expect(reps.length).toBeLessThanOrEqual(12);
  });

  it('counts a rep once when both see it', () => {
    const reps = play('pushup', { frames: pushupFrame, head: pushupHead, until: 8 * repLength(PUSHUP) + 500 });
    expect(reps).toHaveLength(8);
    for (const x of reps) {
      expect(x.seenBy).toBe('both');
      expect(Math.abs(x.lowAngle! - PUSHUP.low)).toBeLessThan(2);
      expect(Math.abs(x.headTilt! - PRACTICE_HEAD.tilt)).toBeLessThan(1);
    }
  });

  it('fills in for the camera when it loses the player', () => {
    const lost = (t: number) => (t > 3 * repLength(PUSHUP) + 300 && t < 5 * repLength(PUSHUP) + 300 ? null : pushupFrame(t));
    const reps = play('pushup', { frames: lost, head: pushupHead, until: 8 * repLength(PUSHUP) + 500 });
    expect(reps.map((x) => x.seenBy)).toEqual(['both', 'both', 'both', 'airpods', 'airpods', 'both', 'both', 'both']);
    expect(reps.map((x) => x.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('does not count a head that nods while the camera sees no rep', () => {
    const still = () => { const f = pushupFrame(0); return f; };
    const reps = play('pushup', { frames: (t) => ({ ...still(), t }), head: pushupHead, until: 15000 });
    expect(reps).toHaveLength(0);
  });

  it('does not count someone who is still', () => {
    const n = noise(2);
    expect(play('pushup', { head: (t) => ({ t, up: 0.015 + 0.015 * n(), side: 0.02, pitch: 0, roll: 0, turn: 0 }), until: 60000 })).toHaveLength(0);
  });
});

describe('the simple jump', () => {
  it('works out height from the time in the air and leaves the rest empty', () => {
    const reps = play('highjump', { frames: practiceFrame, until: 4200 });
    expect(reps).toHaveLength(1);
    // The practice player is in the air for 480 ms.
    expect(Math.abs(reps[0].flightMs! - 480)).toBeLessThan(34);
    expect(Math.abs(reps[0].heightCm! - 28.3)).toBeLessThan(4);
    expect(Math.abs(reps[0].lowAngle! - 100)).toBeLessThan(3);
    expect(reps[0]).toMatchObject({ distanceCm: null, armSwing: null, takeoffAngle: null, impact: null });
  });

  it('does not count standing still', () => {
    expect(play('broadjump', { frames: (t) => ({ ...practiceFrame(0), t }), until: 5000 })).toHaveLength(0);
  });
});

/** Joints tracked in real videos, no pictures. Where they come from is written in the file. */
describe('real people', () => {
  const data = JSON.parse(readFileSync(new URL('./recorded.json', import.meta.url), 'utf8')) as {
    joints: number[]; clips: Record<string, { exercise: Exercise; frames: number[][] }>;
  };
  function count(name: string, as?: Exercise) {
    const { exercise, frames } = data.clips[name], c = new RepCounter(as ?? exercise), reps: Rep[] = [];
    for (const [t, ...mm] of frames) {
      const joints = new Array(99).fill(0);
      data.joints.forEach((j, i) => { for (let k = 0; k < 3; k++) joints[j * 3 + k] = mm[i * 3 + k] / 1000; });
      const r = c.push({ t, joints, footHeight: 0 });
      if (r) reps.push(r);
    }
    const last = c.finish();
    return last ? [...reps, last] : reps;
  }
  /** Bottoms read off the picture, in seconds. */
  const bottoms = (reps: Rep[], want: number[]) => {
    expect(reps).toHaveLength(want.length);
    reps.forEach((r, i) => expect(Math.abs(r.bottom / 1000 - want[i])).toBeLessThan(0.6));
  };

  it('counts 3 push-ups with long rests, and not the getting down', () => {
    const reps = count('interval');
    bottoms(reps, [7.0, 15.0, 23.0]);
    for (const r of reps) expect(r.lowAngle!).toBeLessThan(80);
  });
  it('counts 5 quick push-ups', () => bottoms(count('crush'), [2.0, 3.2, 4.8, 6.4, 8.0]));
  it('counts nothing while someone lies on the floor and gets up once', () => expect(count('hrp')).toHaveLength(0));
  it('counts 3 squats, and not the bend to pick up the weight', () => bottoms(count('racked'), [5.7, 13.0, 21.3]));
  it('does not see push-ups in squats, or squats in push-ups', () => {
    for (const name of ['interval', 'crush', 'hrp']) expect(count(name, 'squat')).toHaveLength(0);
    for (const name of ['racked', 'squatdemo']) expect(count(name, 'pushup')).toHaveLength(0);
  });
  it('counts 2 squats', () => bottoms(count('squatdemo'), [2.4, 5.4]));
});
