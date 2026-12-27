import { describe, expect, it } from 'vitest';
import { LiveBody } from '../src/arena/live';
import { attemptTrack } from '../src/arena/tracks';
import type { Attempt } from '../src/form/types';
import { J, type PoseFrame } from '../src/types';

function pose(t: number, lift: number, hand = lift): PoseFrame {
  const joints = new Array<number>(99).fill(0);
  for (let j = 0; j < 33; j++) joints[3 * j + 1] = lift + (j === J.nose ? 1.75 : 0);
  joints[J.rightWrist * 3] = hand;
  return { t, joints, footHeight: lift };
}

const shot = (frames: PoseFrame[]): Attempt => ({
  skill: 'shot', side: 'right', frames, moments: [{ label: 'Release', t: frames[1].t }], values: { angle: 123 },
});

describe('filmed motion', () => {
  it('hits every original picture and time mark in either seek direction', () => {
    const a = shot([pose(800, 0), pose(850, 0.2), pose(930, 0.3), pose(970, 0)]);
    const copy = structuredClone(a), track = attemptTrack(a);
    expect(track.moments).toEqual(a.moments);
    for (const f of [...a.frames].reverse()) expect(track.at(f.t).pose).toEqual(f);
    expect(track.at(0).pose).toEqual(a.frames[0]);
    expect(track.at(1200).pose).toEqual(a.frames[3]);
    expect(a).toEqual(copy);
  });

  it('keeps velocity continuous at unevenly timed pictures and stops at the peak', () => {
    const track = attemptTrack(shot([pose(100, 0), pose(155, 0.15), pose(220, 0.25), pose(255, 0)]));
    const y = (t: number) => track.at(t).pose.footHeight;
    const d = 0.001, v = (t: number) => (y(t + d) - y(t)) / d;
    expect(v(155 - d)).toBeCloseTo(v(155), 6);
    expect(v(155)).toBeGreaterThan(0.001);
    expect(v(220 - d)).toBeCloseTo(0, 6);
    expect(v(220)).toBeCloseTo(0, 6);
  });

  it('keeps wrist and foot within the actual recorded interval even for abrupt reversals', () => {
    const frames = [pose(0, 0, 1), pose(18, 0, -1), pose(70, 0.1, -0.99), pose(160, 0.102, 1.5), pose(190, 0, 1)];
    const track = attemptTrack(shot(frames));
    for (let i = 1; i < frames.length; i++) {
      const l = frames[i - 1], r = frames[i], wrist = J.rightWrist * 3;
      for (let t = l.t; t < r.t; t++) {
        const f = track.at(t).pose;
        expect(f.footHeight).toBeGreaterThanOrEqual(Math.min(l.footHeight, r.footHeight));
        expect(f.footHeight).toBeLessThanOrEqual(Math.max(l.footHeight, r.footHeight));
        expect(f.joints[wrist]).toBeGreaterThanOrEqual(Math.min(l.joints[wrist], r.joints[wrist]));
        expect(f.joints[wrist]).toBeLessThanOrEqual(Math.max(l.joints[wrist], r.joints[wrist]));
      }
    }
  });

  it('holds through missing pictures and isolates motion on both sides', () => {
    const track = attemptTrack(shot([pose(100, 0), pose(150, 0.2), pose(600, 0.4), pose(640, 0.2)]));
    expect(track.at(125).pose.footHeight).toBeCloseTo(0.1);
    expect(track.at(599).pose).toEqual(pose(599, 0.2));
    expect(track.at(600).pose.footHeight).toBe(0.4);
    expect(track.at(620).pose.footHeight).toBeCloseTo(0.3);
  });
});

function settled() {
  const live = new LiveBody();
  for (let t = 0; t <= 1000; t += 50) { live.push(pose(t, 0), t); live.at(t); }
  return live;
}

describe('live motion', () => {
  it('moves the head and feet with one continuous lift on each display frame', () => {
    const live = settled();
    live.push(pose(1050, 0.4), 1050);
    expect(live.at(1050).footHeight).toBe(0);
    const mid = live.at(1075), end = live.at(1100);
    expect(mid.footHeight).toBeGreaterThan(0);
    expect(mid.footHeight).toBeCloseTo(end.footHeight / 2);
    for (const f of [mid, end]) {
      expect(f.joints[J.leftFoot * 3 + 1]).toBeCloseTo(f.footHeight);
      expect(f.joints[J.nose * 3 + 1]).toBeCloseTo(1.75 + f.footHeight);
    }
  });

  it('rejects stale pictures, but reacquires a camera whose own clock restarted', () => {
    const live = settled();
    live.push(pose(990, 0.5), 1020);
    expect(live.at(1040).footHeight).toBe(0);
    live.push(null, 1050);
    live.push(pose(0, 0.25), 1100);
    expect(live.at(1100).footHeight).toBeCloseTo(0.25);
    live.push(pose(0, 0.15), 1900);
    expect(live.at(1900).footHeight).toBeCloseTo(0.15);
  });

  it('keeps the filter through one missing picture and clamps negative display offsets', () => {
    const live = settled();
    live.push(null, 1025);
    live.push(pose(1050, 0.4), 1050);
    expect(live.at(1048).footHeight).toBe(0);
    const f = live.at(1100);
    expect(f.footHeight).toBeGreaterThan(0);
    expect(f.footHeight).toBeLessThan(0.4);
  });
});
