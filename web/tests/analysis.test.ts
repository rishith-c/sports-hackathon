import { describe, expect, it } from 'vitest';
import { analyse, findLag, findShot, slopeAt } from '../src/analysis';
import { ELBOW, practiceFrame, practiceHand, SNAP, swingFrame, swingHand } from '../src/practice';
import { J, type HandSample, type PoseFrame } from '../src/types';

/** Repeatable noise. */
function noise(seed: number) {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return (s / 2147483647 - 0.5) * 2; };
}

function camera(from: number, to: number, fps = 30, jitter = 0, motion: (t: number) => PoseFrame = practiceFrame): PoseFrame[] {
  const n = noise(7), out: PoseFrame[] = [];
  for (let t = from; t < to; t += 1000 / fps) {
    const f = motion(t + n() * 3);
    f.t = t;
    f.joints = f.joints.map((v) => v + n() * jitter);
    out.push(f);
  }
  return out;
}

function airPod(from: number, to: number, hz = 50, late = 0, motion: (t: number) => HandSample = practiceHand): HandSample[] {
  const out: HandSample[] = [];
  for (let t = from; t < to; t += 1000 / hz) out.push({ t: t + late, speed: motion(t).speed });
  return out;
}

describe('slopeAt', () => {
  it('recovers a straight line from uneven samples', () => {
    const ts = [0, 20, 55, 90, 118, 160];
    expect(slopeAt(ts, ts.map((t) => 3 * t + 1), 80, 30)).toBeCloseTo(3, 6);
  });
});

describe('findShot', () => {
  it('finds one shot, near the elbow extension, with noisy joints', () => {
    const at = findShot(camera(0, 3000, 30, 0.006), 'right', -Infinity);
    expect(at).not.toBeNull();
    expect(at!).toBeGreaterThan(ELBOW.from);
    expect(at!).toBeLessThan(ELBOW.to);
  });
  it('waits until the follow-through is over', () => {
    expect(findShot(camera(0, 2300), 'right', -Infinity)).toBeNull();
  });
  it('ignores someone standing still', () => {
    expect(findShot(camera(0, 850, 30, 0.006), 'right', -Infinity)).toBeNull();
  });
  it('does not report the same shot twice', () => {
    const frames = camera(0, 3000);
    const at = findShot(frames, 'right', -Infinity)!;
    expect(findShot(frames, 'right', at + 500)).toBeNull();
  });
});

describe('analyse', () => {
  const frames = camera(0, 3200, 30, 0.003);
  const shot = analyse(frames, airPod(0, 3200), 'right', findShot(frames.filter((f) => f.t < 3000), 'right', -Infinity)!, true)!;

  it('puts the joints in order: knee, hip, elbow, hand', () => {
    const order = [shot.knee, shot.hip, shot.elbow, shot.handAirPod!].map((l) => l.peakAt);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });
  it('times the wrist snap within 20 ms and its size within 10 percent', () => {
    expect(Math.abs(shot.anchor + shot.handAirPod!.peakAt - SNAP.at)).toBeLessThan(20);
    expect(shot.handAirPod!.peak).toBeGreaterThan(SNAP.peak * 0.9);
  });
  it('reports no AirPod reading when there is none, or when samples drop out at release', () => {
    expect(analyse(frames, [], 'right', shot.anchor, true)!.handAirPod).toBeNull();
    const gap = airPod(0, 3200).filter((s) => Math.abs(s.t - shot.anchor) > 100);
    expect(analyse(frames, gap, 'right', shot.anchor, true)!.handAirPod).toBeNull();
  });
  it('estimates jump height', () => {
    expect(shot.jumpCm).toBeGreaterThan(28);
    expect(shot.jumpCm).toBeLessThan(35);
  });
  it('does not mistake a moving camera for a jump', () => {
    const drift = frames.map((f, i) => ({ ...f, footHeight: 0.18 + 0.03 * Math.sin(i / 9) }));
    expect(analyse(drift, [], 'right', shot.anchor, true)!.jumpCm).toBeLessThan(8);
  });
  it('works for a left-handed shooter', () => {
    const left = Array.from({ length: 96 }, (_, i) => practiceFrame(i * 33.3, 'left'));
    expect(findShot(left.filter((f) => f.t < 3000), 'left', -Infinity)).not.toBeNull();
  });
});

describe('findLag', () => {
  it.each([-140, 0, 90, 260])('recovers an AirPod delay of %i ms', (late) => {
    const sync = findLag(camera(0, 7000, 30, 0.004, (t) => swingFrame(t)), airPod(-800, 7800, 50, late, (t) => swingHand(t)), 'right')!;
    expect(sync.match).toBeGreaterThan(0.8);
    expect(Math.abs(sync.lag + late)).toBeLessThanOrEqual(15);
  });
  it.each([-140, 0, 90])('is not fooled by perfectly even swings with a %i ms delay', (late) => {
    const sync = findLag(camera(0, 7000, 30, 0.004, (t) => swingFrame(t, true)), airPod(-800, 7800, 50, late, (t) => swingHand(t, true)), 'right')!;
    expect(Math.abs(sync.lag + late)).toBeLessThanOrEqual(15);
  });
  it('gives a poor match when the AirPod is not moving with the arm', () => {
    const n = noise(3);
    const still = airPod(-800, 7800).map((s) => ({ t: s.t, speed: 5 + 5 * n() }));
    expect(findLag(camera(0, 7000, 30, 0, (t) => swingFrame(t)), still, 'right')!.match).toBeLessThan(0.5);
  });
});

it('practice body keeps constant limb lengths', () => {
  for (let t = 0; t < 4200; t += 100) {
    const f = practiceFrame(t).joints;
    const d = (a: number, b: number) => Math.hypot(f[a * 3] - f[b * 3], f[a * 3 + 1] - f[b * 3 + 1], f[a * 3 + 2] - f[b * 3 + 2]);
    expect(d(J.rightHip, J.rightKnee)).toBeCloseTo(0.43, 1);
    expect(d(J.rightKnee, J.rightAnkle)).toBeCloseTo(0.42, 1);
  }
});
